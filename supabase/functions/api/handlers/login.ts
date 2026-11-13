import type { PinResponse } from '../../_shared/core/apiTypes.ts'
import { LOGIN_IP_MAX, LOGIN_IP_WINDOW_MIN, clientIp, readLoginInput } from '../../_shared/core/login.ts'
import { hashPin, hmac, phoneHash, verifyPin } from '../../_shared/crypto.ts'
import { db, must, mustCount } from '../lib/db.ts'
import { logEvent } from '../lib/events.ts'
import { ApiError, json, readJson } from '../lib/http.ts'
import { findOwner, requireConsent } from '../lib/owner.ts'
import { createSession } from '../lib/session.ts'
import { getSettings } from '../lib/settings.ts'

// 이름 + 휴대전화번호 + 비밀번호 로그인 (11-10, 01-plan §0). 알림톡 링크 없이 메인·로그아웃 화면에서 들어온다.
// 지키는 것:
// - 무엇이 틀렸든(없는 번호·다른 이름·틀린 비밀번호·비밀번호 없음·잠김) 답은 LOGIN_FAILED 하나. 남은 횟수도 말하지 않는다
// - 없는 번호여도 비밀번호 비교를 한 번 해서 걸리는 시간을 맞춘다
// - 서랍은 번호 + 이름으로 찾는다(11-11 서랍 열쇠). 같은 번호에 이름이 다른 서랍이 있을 수 있어, 이름이 틀리면 어느 서랍의 횟수로도 세지 않는다
//   (이름을 틀리게 넣어 남의 서랍을 잠그는 길도 함께 막힌다). 이런 시도는 접속 주소 한도로 막는다
// - 번호·이름이 맞고 비밀번호가 틀리면 그 서랍의 틀린 횟수로 센다(비밀번호 입장과 같은 pin_try, 5번이면 잠김 → 알림톡 링크 + 문자 인증으로만 푼다)
// - 서랍 이용 동의가 필요한 서랍은 셋이 모두 맞은 뒤 CONSENT_REQUIRED 로 답한다(화면이 동의 시트를 띄우고 다시 보낸다)
// - 같은 접속 주소에서 LOGIN_IP_WINDOW_MIN 분 안에 LOGIN_IP_MAX 번 틀리면 RATE_LIMITED

let dummy: Promise<string> | null = null
const dummyHash = () => (dummy ??= hashPin('000000'))

type Recipient = {
  id: string; name_enc: string | null; name_key_hash: string | null; status: string
  pin_hash: string | null; pin_locked_at: string | null; consent_version: number | null
}

export async function login(req: Request): Promise<Response> {
  const raw = await readJson<{ name?: unknown; phone?: unknown; pin?: unknown; consentVersion?: unknown }>(req)
  const input = readLoginInput(raw)
  if (!input) throw new ApiError('VALIDATION', { reason: 'format' })

  const ip = clientIp(req.headers)
  const ipHash = ip ? await hmac(`ip:${ip}`) : null
  if (ipHash) {
    const since = new Date(Date.now() - LOGIN_IP_WINDOW_MIN * 60_000).toISOString()
    const failures = mustCount(
      await db().from('events').select('id', { count: 'exact', head: true }).eq('name', 'login_failed').eq('ip_hash', ipHash).gte('at', since),
      'login ip count',
    )
    if (failures >= LOGIN_IP_MAX) throw new ApiError('RATE_LIMITED', { reason: 'login_ip' })
  }

  const fail = async (recipientId?: string): Promise<never> => {
    await logEvent('login_failed', { recipientId, ipHash })
    throw new ApiError('LOGIN_FAILED')
  }

  const rec = await findOwner<Recipient>(
    await phoneHash(input.phone), input.name, 'id, name_enc, name_key_hash, status, pin_hash, pin_locked_at, consent_version',
  )
  if (!rec || rec.status !== 'active' || !rec.pin_hash || rec.pin_locked_at) {
    await verifyPin(input.pin, await dummyHash())
    return fail(rec?.id)
  }

  // 비교하기 전에 시도를 먼저 센다 (동시에 여러 번 넣어도 한도를 넘지 못하게). 행이 없으면 그사이 잠겼다
  const s = await getSettings()
  const rows = must(await db().rpc('pin_try', { p_recipient_id: rec.id, p_max: s.pin_max_attempts }), 'login pin try') as
    { out_failed_count: number; out_locked: boolean; out_pin_hash: string }[]
  const t = rows?.[0]
  if (!t) {
    await verifyPin(input.pin, await dummyHash())
    return fail(rec.id)
  }
  if (!(await verifyPin(input.pin, t.out_pin_hash))) return fail(rec.id)

  // 세션은 서랍 링크에 묶인다. 살아 있는 서랍 링크 중 가장 최근 것을 쓴다 (모두 막혔으면 들어올 수 없다)
  const link = must(
    await db().from('access_links').select('id').eq('recipient_id', rec.id).eq('link_type', 'box').is('revoked_at', null)
      .order('created_at', { ascending: false }).limit(1).maybeSingle(),
    'login link',
  ) as { id: string } | null
  if (!link) return fail(rec.id)

  must(await db().rpc('pin_success', { p_recipient_id: rec.id }), 'login pin success')
  await requireConsent(rec.id, rec.consent_version, raw.consentVersion, 'login')
  const setCookie = await createSession(rec.id, link.id, req, 'pin')
  await db().from('recipients').update({ last_login_at: new Date().toISOString() }).eq('id', rec.id)
  await logEvent('login_verified', { recipientId: rec.id, ipHash })
  const body: PinResponse = { ok: true }
  return json(200, body, { 'Set-Cookie': setCookie })
}
