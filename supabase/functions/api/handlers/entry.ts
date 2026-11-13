import type { EntryResponse } from '../../_shared/core/apiTypes.ts'
import { OWNER_CONSENT_VERSION, consentNeeded } from '../../_shared/core/consent.ts'
import { maskPhone } from '../../_shared/core/phone.ts'
import { decrypt } from '../../_shared/crypto.ts'
import { json, readJson } from '../lib/http.ts'
import { findBoxLink } from '../lib/links.ts'
import { ensureNameKey } from '../lib/owner.ts'
import { getSettings } from '../lib/settings.ts'

export async function entry(req: Request): Promise<Response> {
  const { token } = await readJson<{ token: unknown }>(req)
  const { recipient } = await findBoxLink(token)
  const s = await getSettings()
  await ensureNameKey(recipient)
  const body: EntryResponse = {
    nameMasked: recipient.name_masked ?? '',
    phoneMasked: maskPhone(await decrypt('A', recipient.phone_enc)),
    noticeBanner: s.notice_banner,
    hasPin: recipient.pin_hash !== null,
    pinLocked: recipient.pin_locked_at !== null,
    consentNeeded: consentNeeded(recipient.consent_version),
    consentVersion: OWNER_CONSENT_VERSION,
  }
  return json(200, body)
}
