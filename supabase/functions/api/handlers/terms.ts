import type {
  OpsTermsDocResponse, OpsTermsDraft, OpsTermsListResponse, OpsTermsVersion, PrivacyResponse, PrivacyVersionRef,
} from '../../_shared/core/apiTypes.ts'
import { TERMS_DOCS, type TermsDoc, isTermsDoc, publishProblems, termsTextProblems } from '../../_shared/core/consent.ts'
import { db, must } from '../lib/db.ts'
import { logEvent } from '../lib/events.ts'
import { ApiError, json, readJson } from '../lib/http.ts'
import { clearTermsCache } from '../lib/terms.ts'
import { requireStaff } from './ops.ts'

// 서랍 약관 (11-13, 01-plan §0). 문서는 서랍 이용 동의 · 개인정보 처리방침 두 가지.
// - 고객 화면: 처리방침 전문과 지난 판 (게시했는지는 입장·도움말 응답의 hasPrivacy 로 알려 준다)
// - 상담 어드민 "서랍 약관"(본사 관리자, 능력 seorap.terms): 초안 저장, 게시(새 판). 게시한 판은 고치거나 지울 수 없다

type Row = {
  version: number; title: string; body: string; reconsent: boolean; change_note: string
  effective_on: string | null; published_at: string; published_by: string
}
const COLS = 'version, title, body, reconsent, change_note, effective_on, published_at, published_by'

// ---- 고객 화면 ----

// ?v=2 처럼 판을 주면 그 판을, 없으면 가장 최근 판을 준다. 지난 판 목록은 언제나 함께 준다
export async function termsPrivacy(req: Request): Promise<Response> {
  const v = new URL(req.url).searchParams.get('v')
  if (v !== null && !/^[1-9]\d{0,5}$/.test(v)) throw new ApiError('VALIDATION', { field: 'v' })
  const rows = must(
    await db().from('terms_versions').select('version, effective_on, published_at').eq('doc', 'privacy_policy').order('version', { ascending: false }),
    'privacy history read',
  ) as { version: number; effective_on: string; published_at: string }[]
  const history: PrivacyVersionRef[] = rows.map((r) => ({ version: r.version, effectiveOn: r.effective_on, publishedAt: r.published_at }))
  const latest = history[0]?.version ?? null
  const want = v === null ? latest : Number(v)
  const ref = history.find((h) => h.version === want)
  let doc: PrivacyResponse['doc'] = null
  if (ref) {
    const row = must(
      await db().from('terms_versions').select('title, body').eq('doc', 'privacy_policy').eq('version', ref.version).single(),
      'privacy read',
    ) as { title: string; body: string }
    doc = { ...ref, title: row.title, bodyMd: row.body }
  }
  const body: PrivacyResponse = { doc, latest, history }
  return json(200, body)
}

// ---- 상담 어드민 ----

function docOf(x: unknown): TermsDoc {
  if (!isTermsDoc(x)) throw new ApiError('VALIDATION', { field: 'doc' })
  return x
}
const text = (x: unknown) => (typeof x === 'string' ? x.trim() : '')

async function versionsOf(doc: TermsDoc): Promise<OpsTermsVersion[]> {
  const rows = must(await db().from('terms_versions').select(COLS).eq('doc', doc).order('version', { ascending: false }), 'terms versions read') as Row[]
  return rows.map((r) => ({
    version: r.version, title: r.title, body: r.body, reconsent: r.reconsent, changeNote: r.change_note,
    effectiveOn: r.effective_on, publishedAt: r.published_at, publishedBy: r.published_by,
  }))
}

async function docState(doc: TermsDoc): Promise<OpsTermsDocResponse> {
  const d = must(
    await db().from('terms_drafts').select('title, body, updated_at, updated_by').eq('doc', doc).maybeSingle(),
    'terms draft read',
  ) as { title: string; body: string; updated_at: string; updated_by: string } | null
  const draft: OpsTermsDraft | null = d ? { title: d.title, body: d.body, updatedAt: d.updated_at, updatedBy: d.updated_by } : null
  return { doc, draft, versions: await versionsOf(doc) }
}

export async function opsTermsList(req: Request): Promise<Response> {
  await requireStaff(req, 'canTerms')
  const [versions, drafts] = await Promise.all([
    db().from('terms_versions').select('doc, version, published_at, published_by').order('version', { ascending: false }),
    db().from('terms_drafts').select('doc'),
  ])
  const vs = must(versions, 'terms list read') as { doc: TermsDoc; version: number; published_at: string; published_by: string }[]
  const ds = new Set((must(drafts, 'terms drafts read') as { doc: TermsDoc }[]).map((d) => d.doc))
  const body: OpsTermsListResponse = {
    docs: TERMS_DOCS.map((doc) => {
      const top = vs.find((v) => v.doc === doc)
      return { doc, published: top ? { version: top.version, publishedAt: top.published_at, publishedBy: top.published_by } : null, hasDraft: ds.has(doc) }
    }),
  }
  return json(200, body)
}

export async function opsTermsGet(req: Request): Promise<Response> {
  await requireStaff(req, 'canTerms')
  const { doc } = await readJson<{ doc: unknown }>(req)
  return json(200, await docState(docOf(doc)))
}

// 초안 저장. 고객에게는 보이지 않는다
export async function opsTermsDraft(req: Request): Promise<Response> {
  const who = await requireStaff(req, 'canTerms')
  const b = await readJson<{ doc: unknown; title: unknown; body: unknown }>(req)
  const doc = docOf(b.doc)
  const v = { title: text(b.title), body: text(b.body) }
  const problems = termsTextProblems(doc, v)
  if (problems.length) throw new ApiError('VALIDATION', { problems })
  must(
    await db().from('terms_drafts').upsert({ doc, ...v, updated_at: new Date().toISOString(), updated_by: who.name || who.userId }),
    'terms draft write',
  )
  return json(200, await docState(doc))
}

// 게시 = 새 판. 누르는 즉시 고객 화면에 적용된다
export async function opsTermsPublish(req: Request): Promise<Response> {
  const who = await requireStaff(req, 'canTerms')
  const b = await readJson<{ doc: unknown; title: unknown; body: unknown; changeNote: unknown; reconsent?: unknown; effectiveOn?: unknown }>(req)
  const doc = docOf(b.doc)
  const v = { title: text(b.title), body: text(b.body), changeNote: text(b.changeNote), reconsent: b.reconsent, effectiveOn: b.effectiveOn }
  const latest = (await versionsOf(doc))[0] ?? null
  const problems = publishProblems(doc, v, latest)
  if (problems.length) throw new ApiError('VALIDATION', { problems })
  const version = must(await db().rpc('terms_publish', {
    p_doc: doc, p_title: v.title, p_body: v.body,
    p_reconsent: doc === 'owner_consent' ? v.reconsent === true : false,
    p_change_note: v.changeNote,
    p_effective_on: doc === 'privacy_policy' ? v.effectiveOn : null,
    p_by: who.name || who.userId,
  }), 'terms publish') as number
  clearTermsCache()
  await logEvent('terms_published', { props: { doc, version, reconsent: doc === 'owner_consent' ? v.reconsent === true : null, by: who.userId } })
  return json(200, await docState(doc))
}
