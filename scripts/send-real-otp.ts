// 실제 인증번호 알림톡 1건을 서랍 흐름 그대로 보낸다: 가상 주문 → 링크 → [인증번호 받기]
// 받을 번호는 supabase/functions/.env 의 SEORAP_REAL_SEND_PHONES 첫 번째. 번호·인증번호·링크는 출력하지 않는다 (로컬 전용)
// 사용: source scripts/local-env.sh && deno run -A scripts/send-real-otp.ts
import { createClient } from '@supabase/supabase-js'
import { signIntake } from '../supabase/functions/_shared/intakeAuth.ts'
import { normalizePhone } from '../supabase/functions/_shared/core/phone.ts'

const API = 'http://127.0.0.1:55321/functions/v1/api'
const env = await Deno.readTextFile('supabase/functions/.env')
const get = (k: string) => env.match(new RegExp(`^${k}=(.*)$`, 'm'))?.[1].trim().replace(/^"|"$/g, '') ?? ''
const phone = normalizePhone(get('SEORAP_REAL_SEND_PHONES').split(',')[0])
if (get('SEORAP_OTP_SENDER') !== 'oneshot' || !phone) throw new Error('.env 에 SEORAP_OTP_SENDER=oneshot 과 SEORAP_REAL_SEND_PHONES 가 필요합니다')

const n = String(Date.now())
const body = JSON.stringify({
  orderNo: `${n}01`, paidAt: '2026-12-24 10:32', recipient: { name: '김민지', phone }, ordererName: null,
  items: [{ productOrderNo: `${n}02`, productName: 'STS 성인', optionName: null, manageCode: 'STS', quantity: 1, paymentAmount: 12000,
    codes: [{ code: `${n.slice(0, 4)}-${n.slice(4, 8)}-${n.slice(8)}`, testItemId: 'STS_CO_SG_Adu2', testName: 'STS 6요인 기질검사 - 성인용(확장형)' }] }],
})
const ts = String(Math.floor(Date.now() / 1000))
const order = await fetch(`${API}/intake/order`, { method: 'POST', body, headers: { 'X-Seorap-Timestamp': ts, 'X-Seorap-Signature': await signIntake(get('SEORAP_INTAKE_SECRET'), ts, body) } })
if (!order.ok) throw new Error(`주문 넣기 실패 ${order.status}`)
await order.body?.cancel()

const db = createClient(Deno.env.get('SEED_SUPABASE_URL')!, Deno.env.get('SEED_SECRET_KEY')!, { db: { schema: 'app' } })
const { data } = await db.from('dev_outbox').select('body').eq('kind', 'alimtalk').eq('to_phone_last4', phone.slice(-4)).order('created_at', { ascending: false }).limit(1).single()
const token = data!.body.match(/([A-Za-z0-9]{32})$/)![1]
const call = async (path: string, b: unknown) => {
  const r = await fetch(`${API}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })
  return { status: r.status, body: await r.json() }
}
const entry = await call('entry', { token })
const r = await call('otp/request', { token, ...(entry.body.consentNeeded ? { consentVersion: entry.body.consent.version } : {}) })
console.log('인증번호 요청:', r.status, r.status === 200 ? '원샷 접수' : JSON.stringify(r.body.error))
