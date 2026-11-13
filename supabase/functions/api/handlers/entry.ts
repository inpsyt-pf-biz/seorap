import type { EntryResponse } from '../../_shared/core/apiTypes.ts'
import { consentNeeded } from '../../_shared/core/consent.ts'
import { maskPhone } from '../../_shared/core/phone.ts'
import { decrypt } from '../../_shared/crypto.ts'
import { json, readJson } from '../lib/http.ts'
import { findBoxLink } from '../lib/links.ts'
import { ensureNameKey } from '../lib/owner.ts'
import { ownerTerms, privacyPublished } from '../lib/terms.ts'
import { getSettings } from '../lib/settings.ts'

export async function entry(req: Request): Promise<Response> {
  const { token } = await readJson<{ token: unknown }>(req)
  const { recipient } = await findBoxLink(token)
  const s = await getSettings()
  await ensureNameKey(recipient)
  const terms = await ownerTerms()
  const needsConsent = !!terms && consentNeeded(recipient.consent_version, terms.required)
  const body: EntryResponse = {
    nameMasked: recipient.name_masked ?? '',
    phoneMasked: maskPhone(await decrypt('A', recipient.phone_enc)),
    noticeBanner: s.notice_banner,
    hasPin: recipient.pin_hash !== null,
    pinLocked: recipient.pin_locked_at !== null,
    // 동의가 필요한 서랍에만 본문을 싣는다 (화면이 이 본문으로 동의 줄과 시트를 그린다)
    consentNeeded: needsConsent,
    consent: needsConsent ? terms!.current : null,
    hasPrivacy: await privacyPublished(),
  }
  return json(200, body)
}
