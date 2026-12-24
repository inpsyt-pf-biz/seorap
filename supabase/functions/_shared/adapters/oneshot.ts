import type { SupabaseClient } from '@supabase/supabase-js'
import { normalizePhone } from '../core/phone.ts'
import type { SmsAdapter } from './types.ts'

// 원샷(msgagent) 알림톡. 값과 규칙은 Booth 연동(ONESHOT.md)과 업체 매뉴얼 V2.3.3 을 따른다.
// - 반드시 서버에서만 부른다. 브라우저에서 부르면 인증번호가 고객 화면에 먼저 드러난다
// - HTTP 는 언제나 200 이다. result_code 가 0 일 때만 접수된 것이다. 접수는 도착이 아니다(도착은 결과 조회로 안다)
// - 등록된 IP 에서만 된다(아니면 101)
// - 문자 대체발송(FAILED_TYPE)은 업체 연동 전이라 끈다(N). 연동되면 여기서 켠다
const BASE = 'https://api2.msgagent.com/api/webshot'
const TIMEOUT_MS = 10_000

export type OneshotConfig = { id: string; callback: string; senderKey: string; otpTemplateCode: string; otpTemplate: string }

// 승인된 템플릿과 글자 하나까지 같아야 발송된다. 채울 자리는 #{PIN} 하나뿐이어야 한다
export function renderOtp(template: string, code: string): string {
  const slots = template.match(/#\{[^}]*\}/g) ?? []
  if (slots.length !== 1 || slots[0] !== '#{PIN}') throw new Error('otp template must have exactly one #{PIN}')
  return template.replace('#{PIN}', code)
}

async function post(url: string, fields: Record<string, string>, body: FormData | URLSearchParams, fetchFn: typeof fetch): Promise<Record<string, unknown>> {
  for (const [k, v] of Object.entries(fields)) body.append(k, v)
  const res = await fetchFn(url, { method: 'POST', body, signal: AbortSignal.timeout(TIMEOUT_MS) })
  return JSON.parse(await res.text())
}

export function oneshotOtp(db: SupabaseClient, cfg: OneshotConfig, fetchFn: typeof fetch = fetch): SmsAdapter {
  return {
    async sendOtp({ messageId, toPhone, code }) {
      const msg = renderOtp(cfg.otpTemplate, code)
      const record = async (v: Record<string, unknown>) => {
        const { error } = await db.from('messages').update({ requested_channel: 'alimtalk', template_code: cfg.otpTemplateCode, ...v }).eq('id', messageId)
        if (error) console.error('oneshot record failed', error.message)
      }
      let r: Record<string, unknown>
      try {
        r = await post(`${BASE}/send/kakao/AT/${cfg.id}`, {
          id: cfg.id, PHONE: toPhone, CALLBACK: cfg.callback, MSG: msg,
          SENDER_KEY: cfg.senderKey, TEMPLATE_CODE: cfg.otpTemplateCode, FAILED_TYPE: 'N',
        }, new FormData(), fetchFn)
      } catch {
        // 보내졌는지 알 수 없다. 원인 글에는 답 본문이 섞일 수 있어 남기지 않는다
        await record({ final_status: 'unknown' })
        throw new Error('oneshot no answer')
      }
      const resultCode = String(r?.result_code ?? 'none').slice(0, 10)
      const now = new Date().toISOString()
      if (resultCode !== '0') {
        await record({ final_status: 'failed', accept_code: resultCode, final_at: now })
        throw new Error(`oneshot result_code ${resultCode}`)
      }
      await record({ final_status: 'accepted', accept_code: '0', accepted_at: now, vendor_message_key: r.cmid == null ? null : String(r.cmid) })
      return { accepted: true }
    },
  }
}

export async function oneshotReport(cfg: Pick<OneshotConfig, 'id'>, cmid: string, fetchFn: typeof fetch = fetch) {
  const r = await post(`${BASE}/report/kakao/${cfg.id}`, { id: cfg.id, cmid }, new URLSearchParams(), fetchFn)
  return { resultCode: String(r.result_code), status: String(r.statusName ?? ''), result: String(r.result ?? '') }
}

// 어디로 보낼지. 로컬·미리보기는 SEORAP_REAL_SEND_PHONES 에 적은 번호만 실제로 보낸다
// (시험이 아무 번호나 만들어 쓰므로, 켜 둔 채 시험을 돌려도 모르는 사람에게 가지 않게).
// 운영은 가짜로 넘기지 않는다. 켜지 않았으면 멈춘다
export function otpRoute(env: { dev: boolean; sender: string | undefined; allow: string | undefined }, toPhone: string): 'mock' | 'oneshot' {
  const on = env.sender === 'oneshot'
  if (!env.dev) {
    if (!on) throw new Error('SEORAP_OTP_SENDER is required outside local/preview')
    return 'oneshot'
  }
  const allowed = (env.allow ?? '').split(',').map((p) => normalizePhone(p)).filter(Boolean)
  return on && allowed.includes(toPhone) ? 'oneshot' : 'mock'
}

export function oneshotConfig(): OneshotConfig {
  const get = (k: string) => {
    const v = Deno.env.get(k)
    if (!v) throw new Error(`${k} is required`)
    return v
  }
  return {
    id: get('ONESHOT_ID'), callback: get('ONESHOT_CALLBACK').replace(/\D/g, ''), senderKey: get('ONESHOT_SENDER_KEY'),
    // 템플릿 원문은 한 줄로 적고 줄바꿈은 \n 으로 쓴다
    otpTemplateCode: get('ONESHOT_OTP_TEMPLATE_CODE'), otpTemplate: get('ONESHOT_OTP_TEMPLATE').replaceAll('\\n', '\n'),
  }
}
