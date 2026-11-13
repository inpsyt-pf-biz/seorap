import { OWNER_CONSENT_VERSION, consentGiven, consentNeeded } from '../../_shared/core/consent.ts'
import { nameKey } from '../../_shared/core/name.ts'
import { decrypt, hmac } from '../../_shared/crypto.ts'
import { db, must } from './db.ts'
import { logEvent } from './events.ts'
import { ApiError } from './http.ts'

// 서랍 열쇠 = 받는 분 번호 + 이름 (11-11, 01-plan §0). 이름 쪽 열쇠는 비교용 이름(name.ts nameKey)의 HMAC 이다
export async function nameKeyHash(name: string): Promise<string | null> {
  const k = nameKey(name)
  return k ? await hmac(`name:${k}`) : null
}

type OwnerKeyRow = { id: string; name_enc: string | null; name_key_hash: string | null }

// 이 열쇠가 생기기 전에 만든 서랍은 name_key_hash 가 비어 있다. 이름을 풀어 열쇠를 만들고 채워 둔다
export async function ensureNameKey(r: OwnerKeyRow): Promise<string | null> {
  if (r.name_key_hash || !r.name_enc) return r.name_key_hash
  const h = await nameKeyHash(await decrypt('A', r.name_enc))
  if (h) must(await db().from('recipients').update({ name_key_hash: h }).eq('id', r.id).is('name_key_hash', null), 'name key fill')
  return h
}

// 번호 + 이름으로 서랍 하나를 찾는다. 같은 번호에 이름이 다른 서랍이 여럿일 수 있다
export async function findOwner<T extends OwnerKeyRow>(phoneHash: string, name: string, cols: string): Promise<T | null> {
  const want = await nameKeyHash(name)
  if (!want) return null
  const rows = must(await db().from('recipients').select(cols).eq('phone_hash', phoneHash), 'owner read') as unknown as T[]
  for (const r of rows) if ((await ensureNameKey(r)) === want) return r
  return null
}

// 서랍 이용 동의 (최초 인증 화면의 필수 동의 1건)
// via: 어느 길에서 동의했는지 (문자 인증 · 비밀번호 입장 · 이름+번호+비밀번호 로그인)
export async function recordConsent(recipientId: string, via: 'otp' | 'pin' | 'login'): Promise<void> {
  const now = new Date().toISOString()
  must(await db().from('recipient_consents').insert({ recipient_id: recipientId, version: OWNER_CONSENT_VERSION, agreed_at: now, via }), 'consent insert')
  must(await db().from('recipients').update({ consent_version: OWNER_CONSENT_VERSION, consent_at: now }).eq('id', recipientId), 'consent mark')
  await logEvent('consent_agreed', { recipientId, props: { version: OWNER_CONSENT_VERSION, via } })
}

// 비밀번호로 들어오는 두 길(입장·로그인)에서, 본인 확인이 끝난 뒤 세션을 만들기 전에 부른다.
// 동의가 필요한데 요청에 동의가 없으면 CONSENT_REQUIRED → 화면이 동의 시트를 띄우고 같은 요청을 다시 보낸다
export async function requireConsent(recipientId: string, agreedVersion: string | null, sent: unknown, via: 'pin' | 'login'): Promise<void> {
  if (!consentNeeded(agreedVersion)) return
  if (!consentGiven(sent)) throw new ApiError('CONSENT_REQUIRED', { version: OWNER_CONSENT_VERSION })
  await recordConsent(recipientId, via)
}
