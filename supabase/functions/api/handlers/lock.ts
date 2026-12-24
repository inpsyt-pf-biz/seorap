import type { OtpVerifyResponse } from '../../_shared/core/apiTypes.ts'
import { LOCK_CONSENT } from '../../_shared/core/lockConsent.ts'
import { last4, normalizePhone } from '../../_shared/core/phone.ts'
import { decrypt, encrypt, phoneHash } from '../../_shared/crypto.ts'
import { db, must, mustCount } from '../lib/db.ts'
import { logEvent } from '../lib/events.ts'
import { ApiError, json, readJson } from '../lib/http.ts'
import { checkOtp, issueOtp } from '../lib/otp.ts'
import { createForwardSession } from '../lib/session.ts'
import { getSettings } from '../lib/settings.ts'
import { type ForwardPeek, forwardTokenHash, modeOf, peek, refuse } from './receiver.ts'

// 받는 분의 [나만 볼 수 있게 시작하기] (01-plan §0 12-24).
// - 처음: 받는 분이 자기 번호를 적고 동의 → 인증번호 → 그 번호로 잠근다
// - 다시 열 때: 번호를 묻지 않고 잠근 번호로만 보낸다. 적어 보낸 번호는 무시하고, 잠근 번호의 일부도 알려 주지 않는다
//   (링크를 가진 구매자가 이 화면으로 받는 분의 번호를 알아내지 못하게)

type Body = { token: unknown; phone?: unknown; code?: unknown; consentVersion?: unknown }
const OWNER_TRIES_DAY = 5

function phoneOf(v: unknown): string {
  const phone = typeof v === 'string' ? normalizePhone(v) : null
  if (!phone) throw new ApiError('VALIDATION', { field: 'phone' })
  return phone
}

// 서랍 주인의 번호는 거절한다. 되풀이해 적어 보며 주인의 번호를 알아내지 못하게 하루 횟수를 센다
async function refuseOwnerPhone(r: ForwardPeek, hash: string): Promise<void> {
  const tries = mustCount(
    await db().from('events').select('id', { count: 'exact', head: true }).eq('name', 'forward_lock_owner_phone')
      .eq('voucher_id', r.out_voucher_id).gte('at', new Date(Date.now() - 86_400_000).toISOString()),
    'owner phone tries',
  )
  if (tries >= OWNER_TRIES_DAY) throw new ApiError('RATE_LIMITED', { retryAt: new Date(Date.now() + 86_400_000).toISOString() })
  if (hash !== r.out_owner_phone_hash) return
  await logEvent('forward_lock_owner_phone', { voucherId: r.out_voucher_id })
  throw new ApiError('CONFLICT', { reason: 'owner_phone' })
}

export async function lockRequest(req: Request): Promise<Response> {
  const b = await readJson<Body>(req)
  const r = await peek(await forwardTokenHash(b.token))
  const mode = modeOf(r)
  if (mode === 'open') throw new ApiError('CONFLICT', { reason: 'already_started' })
  const perLinkDay = (await getSettings()).lock_otp_per_link_day
  const to = { linkId: r.out_link_id, toKind: 'forward_receiver' as const, recipientId: null, perLinkDay }
  if (mode === 'locked') {
    return json(200, await issueOtp({ ...to, phone: await decrypt('A', r.out_locked_phone_enc!), phoneHash: r.out_locked_phone_hash!, consentVersion: null }))
  }
  const phone = phoneOf(b.phone)
  if (b.consentVersion !== LOCK_CONSENT.version) throw new ApiError('CONSENT_REQUIRED', { ...LOCK_CONSENT })
  const hash = await phoneHash(phone)
  await refuseOwnerPhone(r, hash)
  return json(200, await issueOtp({ ...to, phone, phoneHash: hash, consentVersion: LOCK_CONSENT.version }))
}

export async function lockVerify(req: Request): Promise<Response> {
  const b = await readJson<Body>(req)
  if (typeof b.code !== 'string' || !/^\d{6}$/.test(b.code)) throw new ApiError('VALIDATION', { field: 'code' })
  const tokenHash = await forwardTokenHash(b.token)
  const r = await peek(tokenHash)
  const mode = modeOf(r)
  if (mode === 'open') throw new ApiError('CONFLICT', { reason: 'already_started' })
  if (mode === 'locked') {
    // 잠기기 전에 다른 번호로 받아 둔 인증번호로는 열 수 없다
    await checkOtp(r.out_link_id, b.code, { phoneHash: r.out_locked_phone_hash! })
  } else {
    const phone = phoneOf(b.phone)
    const hash = await phoneHash(phone)
    const ch = await checkOtp(r.out_link_id, b.code, { phoneHash: hash })
    const status = must(await db().rpc('forward_link_lock', {
      p_token_hash: tokenHash, p_phone_hash: hash, p_phone_enc: await encrypt('A', phone), p_phone_last4: last4(phone), p_consent_version: ch.consent_version,
    }), 'forward lock') as string
    // 인증하는 사이 누가 바로 시작했거나 다른 번호로 잠갔다
    if (status === 'already_started' || status === 'owner_phone') throw new ApiError('CONFLICT', { reason: status })
    if (status !== 'ok') refuse(status)
    await logEvent('forward_locked', { voucherId: r.out_voucher_id })
  }
  const body: OtpVerifyResponse = { ok: true }
  return json(200, body, { 'Set-Cookie': await createForwardSession(r.out_link_id, req) })
}
