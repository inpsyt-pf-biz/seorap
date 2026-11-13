import type { OwnerConsentText } from '../../_shared/core/apiTypes.ts'
import { db, must, mustCount } from './db.ts'

// 서랍 약관 읽기 (11-13). 본문과 판은 상담 어드민 "서랍 약관"에서 게시한 것(app.terms_versions)이다.
// 입장·인증마다 읽으므로 30초 동안 기억해 둔다. 게시한 인스턴스는 바로 비우고, 다른 인스턴스는 30초 안에 따라온다.
// 그 사이 더 새 판을 본 화면이 동의를 보내오면(sent > current) 한 번 새로 읽는다

// current: 가장 최근 판(본문 포함), required: "다시 동의받기"로 게시한 가장 최근 판 번호
export type OwnerTerms = { current: OwnerConsentText; required: number }
type Cached = { at: number; owner: OwnerTerms | null; privacy: boolean }

let cached: Cached | null = null
export function clearTermsCache() {
  cached = null
}

async function load(): Promise<Cached> {
  if (cached && Date.now() - cached.at < 30_000) return cached
  const rows = must(
    await db().from('terms_versions').select('version, title, body, reconsent').eq('doc', 'owner_consent').order('version', { ascending: false }),
    'owner terms read',
  ) as { version: number; title: string; body: string; reconsent: boolean }[]
  const privacy = mustCount(
    await db().from('terms_versions').select('id', { count: 'exact', head: true }).eq('doc', 'privacy_policy'),
    'privacy terms count',
  ) > 0
  const latest = rows[0]
  const owner = latest
    ? { current: { version: latest.version, title: latest.title, body: latest.body }, required: rows.find((r) => r.reconsent)?.version ?? 0 }
    : null
  cached = { at: Date.now(), owner, privacy }
  return cached
}

// sent: 화면이 동의하며 보낸 판. 기억해 둔 것보다 새 판이면 방금 게시된 것이므로 새로 읽는다
export async function ownerTerms(sent?: unknown): Promise<OwnerTerms | null> {
  const c = await load()
  if (typeof sent === 'number' && sent > (c.owner?.current.version ?? 0)) {
    clearTermsCache()
    return (await load()).owner
  }
  return c.owner
}

export async function privacyPublished(): Promise<boolean> {
  return (await load()).privacy
}
