import { hmac, randomToken } from '../../_shared/crypto.ts'
import { cookieSecureDisabled } from '../../_shared/env.ts'
import { db, must } from './db.ts'
import { ApiError, getCookie, isMobile } from './http.ts'
import { getSettings } from './settings.ts'

export const COOKIE = 'seorap_sid'
// authAt: 이 세션을 만든 인증(OTP 또는 비밀번호) 시각. 상담 신청서처럼 "방금 인증"이 필요한 일에 쓴다
export type Session = { idHash: string; recipientId: string; accessLinkId: string; lastOtpAt: string | null; authAt: string }

// maxAgeSec 가 null 이면 세션 쿠키(창을 닫으면 소멸, PC용)
// Secure 는 로컬(SEORAP_ENV=local)에서 SEORAP_COOKIE_SECURE=false 일 때만 뺀다. 다른 환경에서는 설정이 있어도 붙인다.
function cookie(value: string, maxAgeSec: number | null, name = COOKIE): string {
  const secure = cookieSecureDisabled(Deno.env.get('SEORAP_ENV'), Deno.env.get('SEORAP_COOKIE_SECURE')) ? '' : '; Secure'
  const age = maxAgeSec === null ? '' : `; Max-Age=${maxAgeSec}`
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax${age}${secure}`
}

// via 'pin' 이면 last_otp_at 을 비운다. 비밀번호(PIN) 바꾸기처럼 "방금 OTP" 가 필요한 일은 다시 OTP 를 거친다.
// 상담 신청서는 OTP 든 비밀번호든 "방금 인증"(세션 생성 시각 authAt)이면 된다 (handlers/counsel.ts requireFresh)
export function createSession(recipientId: string, linkId: string, req: Request, via: 'otp' | 'pin' = 'otp'): Promise<string> {
  return insertSession({ scope: 'box', recipient_id: recipientId, access_link_id: linkId }, COOKIE, req, via === 'otp')
}

// 받는 분이 잠근 링크 하나를 여는 세션 (12-24). 서랍 세션과 쿠키 이름도 쓰임도 나눈다: 서랍을 열 수 없고, 다른 링크에도 통하지 않는다
export const FORWARD_COOKIE = 'seorap_fid'
export function createForwardSession(linkId: string, req: Request): Promise<string> {
  return insertSession({ scope: 'forward', recipient_id: null, access_link_id: linkId }, FORWARD_COOKIE, req, true)
}

async function insertSession(
  who: { scope: 'box' | 'forward'; recipient_id: string | null; access_link_id: string }, cookieName: string, req: Request, byOtp: boolean,
): Promise<string> {
  const s = await getSettings()
  const mobile = isMobile(req)
  const now = Date.now()
  const idleMin = mobile ? s.session_mobile_idle_min : s.session_desktop_idle_min
  const absMs = mobile ? s.session_mobile_max_hours * 3_600_000 : idleMin * 60_000 * 4
  const id = randomToken(32)
  must(await db().from('customer_sessions').insert({
    id_hash: await hmac(`sid:${id}`),
    ...who,
    device_class: mobile ? 'mobile' : 'desktop',
    idle_expires_at: new Date(now + idleMin * 60_000).toISOString(),
    absolute_expires_at: new Date(now + absMs).toISOString(),
    last_otp_at: byOtp ? new Date(now).toISOString() : null,
  }), 'session insert')
  return cookie(id, mobile ? s.session_mobile_max_hours * 3600 : null, cookieName)
}

export function clearCookie(): string {
  return `${cookie('', 0)}; Expires=Thu, 01 Jan 1970 00:00:00 GMT`
}

type SessionRow = {
  id_hash: string; recipient_id: string | null; access_link_id: string; device_class: 'mobile' | 'desktop'
  absolute_expires_at: string; last_otp_at: string | null; created_at: string
}

// 살아 있는 세션을 찾아 쉬는 시간을 다시 잰다. 없거나 끝났으면 null. 조회 오류는 502(must)로 올린다
async function touchSession(req: Request, cookieName: string, scope: 'box' | 'forward'): Promise<SessionRow | null> {
  const raw = getCookie(req, cookieName)
  if (!raw) return null
  const idHash = await hmac(`sid:${raw}`)
  const row = must(
    await db().from('customer_sessions')
      .select('id_hash, recipient_id, access_link_id, device_class, idle_expires_at, absolute_expires_at, last_otp_at, revoked_at, created_at')
      .eq('id_hash', idHash).eq('scope', scope).maybeSingle(),
    'session read',
  ) as SessionRow & { idle_expires_at: string; revoked_at: string | null } | null
  const now = Date.now()
  if (!row || row.revoked_at || Date.parse(row.idle_expires_at) < now || Date.parse(row.absolute_expires_at) < now) return null
  const s = await getSettings()
  const idleMin = row.device_class === 'mobile' ? s.session_mobile_idle_min : s.session_desktop_idle_min
  must(
    await db().from('customer_sessions').update({
      last_seen_at: new Date(now).toISOString(),
      idle_expires_at: new Date(Math.min(now + idleMin * 60_000, Date.parse(row.absolute_expires_at))).toISOString(),
    }).eq('id_hash', idHash),
    'session touch',
  )
  return row
}

export async function requireSession(req: Request): Promise<Session> {
  const row = await touchSession(req, COOKIE, 'box')
  if (!row?.recipient_id) throw new ApiError('SESSION_EXPIRED')
  return { idHash: row.id_hash, recipientId: row.recipient_id, accessLinkId: row.access_link_id, lastOtpAt: row.last_otp_at, authAt: row.created_at }
}

// 이 기기가 휴대전화 인증을 마친 받는 분 링크. 없으면 null
export async function verifiedForwardLink(req: Request): Promise<string | null> {
  return (await touchSession(req, FORWARD_COOKIE, 'forward'))?.access_link_id ?? null
}
