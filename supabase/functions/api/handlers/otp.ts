import type { OtpRequestResponse, OtpVerifyResponse } from '../../_shared/core/apiTypes.ts'
import { consentGiven, consentNeeded } from '../../_shared/core/consent.ts'
import { decrypt } from '../../_shared/crypto.ts'
import { db } from '../lib/db.ts'
import { logEvent } from '../lib/events.ts'
import { ApiError, json, readJson } from '../lib/http.ts'
import { findBoxLink } from '../lib/links.ts'
import { checkOtp, issueOtp } from '../lib/otp.ts'
import { consentRequired, recordConsent } from '../lib/owner.ts'
import { ownerTerms } from '../lib/terms.ts'
import { createSession } from '../lib/session.ts'

export async function otpRequest(req: Request): Promise<Response> {
  const { token, consentVersion } = await readJson<{ token: unknown; consentVersion?: unknown }>(req)
  const { link, recipient } = await findBoxLink(token)
  // 서랍 이용 동의 (11-11): 동의가 필요한 서랍은 "동의하고 인증번호 받기"로만 문자를 받는다
  const terms = await ownerTerms(consentVersion)
  const needsConsent = !!terms && consentNeeded(recipient.consent_version, terms.required)
  if (needsConsent && !consentGiven(consentVersion, terms!.current.version)) throw await consentRequired(terms!)
  const body: OtpRequestResponse = await issueOtp({
    linkId: link.id, phone: await decrypt('A', recipient.phone_enc), phoneHash: recipient.phone_hash, toKind: 'recipient', recipientId: recipient.id,
    // 인증에 성공해야 동의로 남긴다 (링크만 가진 사람이 대신 동의하지 못하게)
    consentVersion: needsConsent ? terms!.current.version : null,
  })
  await logEvent('otp_requested', { recipientId: recipient.id })
  return json(200, body)
}

export async function otpVerify(req: Request): Promise<Response> {
  const { token, code } = await readJson<{ token: unknown; code: unknown }>(req)
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) throw new ApiError('VALIDATION', { field: 'code' })
  const { link, recipient } = await findBoxLink(token)
  const ch = await checkOtp(link.id, code, { recipientId: recipient.id })
  const terms = await ownerTerms(ch.consent_version)
  if (terms && consentNeeded(recipient.consent_version, terms.required)) {
    // 동의 없이 받았거나, 그사이 다시 동의받는 새 판이 게시된 인증번호로는 들어올 수 없다
    if (ch.consent_version == null || ch.consent_version < terms.required) throw await consentRequired(terms)
    // 인증번호를 받을 때 본 판을 동의한 판으로 남긴다
    await recordConsent(recipient.id, 'otp', ch.consent_version)
  }
  const setCookie = await createSession(recipient.id, link.id, req)
  await db().from('recipients').update({ last_login_at: new Date().toISOString() }).eq('id', recipient.id)
  await logEvent('otp_verified', { recipientId: recipient.id })
  const body: OtpVerifyResponse = { ok: true }
  return json(200, body, { 'Set-Cookie': setCookie })
}
