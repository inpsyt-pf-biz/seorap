// 서랍 이용 동의 (11-11 건우님 결정, 01-plan §0). 최초 인증 화면에서 필수 동의 1건을 받는다.
// 11-13: 본문과 판은 코드가 아니라 상담 어드민 "서랍 약관"에서 게시한다(app.terms_versions, doc = owner_consent).
// - current: 지금 고객에게 보이는 가장 최근 판. 동의하면 이 판 번호가 기록된다
// - required: "내용이 바뀌었어요(다시 동의받기)"로 게시한 가장 최근 판. 이보다 낮은 판에 동의한 서랍은 한 번 다시 묻는다
//   ("표기만 고쳤어요"로 게시한 판은 current 만 올리고 required 는 그대로 둔다)
export type OwnerConsentVersions = { current: number; required: number }

// 동의한 적이 없거나, 다시 동의받기로 게시한 판보다 낮은 판에 동의했으면 다시 묻는다. 게시한 판이 없으면(0) 묻지 않는다
export function consentNeeded(agreed: number | null | undefined, required: number): boolean {
  return required > 0 && (agreed == null || agreed < required)
}

// 요청에 실린 판이 지금 보이는 판과 같아야 동의로 본다 (옛 판을 띄워 둔 화면에서 보낸 동의는 받지 않는다)
export function consentGiven(sent: unknown, current: number): boolean {
  return current > 0 && typeof sent === 'number' && sent === current
}

// 서랍 약관 문서 두 가지: 서랍 이용 동의(필수 동의, 줄글) · 개인정보 처리방침(전문, 제목·표가 있는 마크다운)
export const TERMS_DOCS = ['owner_consent', 'privacy_policy'] as const
export type TermsDoc = typeof TERMS_DOCS[number]
export const isTermsDoc = (x: unknown): x is TermsDoc => typeof x === 'string' && (TERMS_DOCS as readonly string[]).includes(x)

export const TERMS_LIMITS = { title: 60, consentBody: 3000, policyBody: 30000, changeNote: 200 } as const
export type TermsProblem = 'title' | 'body' | 'changeNote' | 'effectiveOn' | 'reconsent' | 'same'

const len = (s: string) => [...s].length
export function termsTextProblems(doc: TermsDoc, v: { title: string; body: string }): TermsProblem[] {
  const out: TermsProblem[] = []
  const title = v.title.trim()
  if (!title || len(title) > TERMS_LIMITS.title) out.push('title')
  const body = v.body.trim()
  if (!body || len(body) > (doc === 'owner_consent' ? TERMS_LIMITS.consentBody : TERMS_LIMITS.policyBody)) out.push('body')
  return out
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
// 게시할 때의 검사. latest: 지금 게시되어 있는 가장 최근 판(없으면 null)
// - 서랍 이용 동의: 다시 동의받을지를 반드시 고른다. 첫 판은 언제나 "다시 동의받기"다
// - 개인정보 처리방침: 시행일을 적는다
// - 바뀐 점 한 줄은 필수, 제목·본문이 지난 판과 똑같으면 게시하지 않는다
export function publishProblems(
  doc: TermsDoc,
  v: { title: string; body: string; changeNote: string; reconsent?: unknown; effectiveOn?: unknown },
  latest: { title: string; body: string } | null,
): TermsProblem[] {
  const out = termsTextProblems(doc, v)
  const note = v.changeNote.trim()
  if (!note || len(note) > TERMS_LIMITS.changeNote) out.push('changeNote')
  if (doc === 'owner_consent' && typeof v.reconsent !== 'boolean') out.push('reconsent')
  if (doc === 'owner_consent' && !latest && v.reconsent === false) out.push('reconsent')
  if (doc === 'privacy_policy' && !(typeof v.effectiveOn === 'string' && DAY.test(v.effectiveOn) && !Number.isNaN(Date.parse(v.effectiveOn)))) out.push('effectiveOn')
  if (latest && latest.title === v.title.trim() && latest.body === v.body.trim()) out.push('same')
  return out
}
