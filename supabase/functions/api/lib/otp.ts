import { mockAdapters } from '../../_shared/adapters/mock.ts'
import { oneshotConfig, oneshotOtp, otpRoute } from '../../_shared/adapters/oneshot.ts'
import type { OtpRequestResponse } from '../../_shared/core/apiTypes.ts'
import { otpRetryAt } from '../../_shared/core/limits.ts'
import { last4 } from '../../_shared/core/phone.ts'
import { hmac, sixDigits } from '../../_shared/crypto.ts'
import { isDevEnv } from '../../_shared/env.ts'
import { db, must } from './db.ts'
import { logEvent } from './events.ts'
import { ApiError } from './http.ts'
import { getSettings } from './settings.ts'

// 인증번호 보내기 · 확인하기. 서랍 입장(handlers/otp.ts)과 받는 분 잠금(handlers/lock.ts)이 함께 쓴다

export type OtpTarget = {
  linkId: string; phone: string; phoneHash: string; toKind: 'recipient' | 'forward_receiver'
  recipientId: string | null; consentVersion: number | null
  // 링크 하나로 하루에 보낼 수 있는 수. 받는 사람이 번호를 적는 곳에서만 쓴다
  perLinkDay?: number
}

export async function issueOtp(o: OtpTarget): Promise<OtpRequestResponse> {
  const s = await getSettings()
  const now = Date.now()
  const dayAgo = new Date(now - 86_400_000).toISOString()

  const recent = must(
    await db().from('otp_challenges').select('created_at, locked_until')
      .eq('access_link_id', o.linkId).order('created_at', { ascending: false }).limit(1),
    'otp recent read',
  )
  const last = recent?.[0]
  if (last?.locked_until && Date.parse(last.locked_until) > now) throw new ApiError('OTP_LOCKED', { until: last.locked_until })
  if (last && Date.parse(last.created_at) + s.otp_resend_seconds * 1000 > now) {
    throw new ApiError('RATE_LIMITED', { retryAt: new Date(Date.parse(last.created_at) + s.otp_resend_seconds * 1000).toISOString() })
  }
  if (o.perLinkDay) {
    const sent = must(
      await db().from('otp_challenges').select('created_at').eq('access_link_id', o.linkId).gte('created_at', dayAgo).order('created_at', { ascending: true }),
      'otp link window read',
    ) as { created_at: string }[]
    if (sent.length >= o.perLinkDay) {
      throw new ApiError('RATE_LIMITED', { retryAt: new Date(Date.parse(sent[sent.length - o.perLinkDay].created_at) + 86_400_000).toISOString() })
    }
  }
  // 번호당 1시간·24시간 한도. 다시 받을 수 있는 시각은 걸린 창에서 가장 오래된 요청이 창을 벗어나는 때다
  // (조회 오류를 0건으로 바꾸면 한도를 그냥 통과하므로 must 로 502 를 올린다)
  const recentTimes = must(
    await db().from('otp_challenges').select('created_at').eq('target_phone_hash', o.phoneHash).gte('created_at', dayAgo),
    'otp phone window read',
  ) as { created_at: string }[]
  const retryAt = otpRetryAt({
    now: new Date(now), createdAt: recentTimes.map((r) => new Date(r.created_at)),
    perHour: s.otp_per_phone_hour, perDay: s.otp_per_phone_day,
  })
  if (retryAt) throw new ApiError('RATE_LIMITED', { retryAt: retryAt.toISOString() })

  const code = sixDigits()
  const challengeId = crypto.randomUUID()
  const messageId = crypto.randomUUID()
  const expiresAt = new Date(now + s.otp_ttl_seconds * 1000).toISOString()
  // 요청마다 별도 트랜잭션이므로, 서로 가리키는 행은 "먼저 만든 쪽을 나중에 가리키게" 순서로 저장한다
  must(await db().from('otp_challenges').insert({
    id: challengeId,
    access_link_id: o.linkId,
    target_phone_hash: o.phoneHash,
    code_hash: await hmac(`otp:${challengeId}:${code}`),
    expires_at: expiresAt,
    max_attempts: s.otp_max_attempts,
    consent_version: o.consentVersion,
  }), 'otp insert')
  must(await db().from('messages').insert({
    id: messageId, purpose: 'otp', requested_channel: 'sms', to_kind: o.toKind,
    to_phone_hash: o.phoneHash, to_phone_last4: last4(o.phone), recipient_id: o.recipientId, otp_id: challengeId,
  }), 'otp message insert')
  must(await db().from('otp_challenges').update({ message_id: messageId }).eq('id', challengeId), 'otp message link')

  try {
    const route = otpRoute({ dev: isDevEnv(), sender: Deno.env.get('SEORAP_OTP_SENDER'), allow: Deno.env.get('SEORAP_REAL_SEND_PHONES') }, o.phone)
    const sender = route === 'oneshot' ? oneshotOtp(db(), oneshotConfig()) : mockAdapters(db(), s.mock_message_mode).sms
    await sender.sendOtp({ messageId, toPhone: o.phone, code })
  } catch (e) {
    console.error('otp send failed', e instanceof Error ? e.message : 'unknown')
    throw new ApiError('UPSTREAM_FAILED', { reason: 'otp_send' })
  }
  return { expiresAt, resendAt: new Date(now + s.otp_resend_seconds * 1000).toISOString() }
}

// 맞으면 그 인증번호를 다 쓴 것으로 바꾸고 돌려준다. phoneHash 를 주면 그 번호로 보낸 인증번호인지도 본다
export async function checkOtp(linkId: string, code: string, o: { recipientId?: string; phoneHash?: string } = {}): Promise<{ consent_version: number | null }> {
  const s = await getSettings()
  // 가장 최근 번호만 받는다 (Review Focus 1)
  const rows = must(
    await db().from('otp_challenges')
      .select('id, code_hash, target_phone_hash, expires_at, attempt_count, max_attempts, locked_until, consumed_at, consent_version')
      .eq('access_link_id', linkId).order('created_at', { ascending: false }).limit(1),
    'otp latest read',
  )
  const ch = rows?.[0]
  if (!ch || ch.consumed_at) throw new ApiError('OTP_EXPIRED')
  if (o.phoneHash && ch.target_phone_hash !== o.phoneHash) throw new ApiError('VALIDATION', { field: 'phone' })
  if (ch.locked_until && Date.parse(ch.locked_until) > Date.now()) throw new ApiError('OTP_LOCKED', { until: ch.locked_until })
  if (Date.parse(ch.expires_at) < Date.now()) throw new ApiError('OTP_EXPIRED')

  if ((await hmac(`otp:${ch.id}:${code}`)) !== ch.code_hash) {
    const res = must(await db().rpc('otp_register_failure', { p_id: ch.id, p_lock_minutes: s.otp_lock_minutes }), 'otp failure')
    const r = (res as { out_attempt_count: number; out_max_attempts: number; out_locked_until: string | null }[])[0]
    await logEvent('otp_failed', { recipientId: o.recipientId })
    if (r?.out_locked_until) throw new ApiError('OTP_LOCKED', { until: r.out_locked_until })
    throw new ApiError('OTP_WRONG', { remaining: Math.max(0, (r?.out_max_attempts ?? 5) - (r?.out_attempt_count ?? 0)) })
  }
  const consumed = must(await db().rpc('otp_consume', { p_id: ch.id }), 'otp consume')
  if (!consumed) throw new ApiError('OTP_EXPIRED')
  return { consent_version: ch.consent_version }
}
