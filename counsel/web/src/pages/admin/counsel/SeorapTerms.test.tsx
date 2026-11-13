import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { OpsTermsDocResponse, OpsTermsVersion } from '@seorap-core/apiTypes.ts'
import { t } from '@counsel-core/copy.ko.ts'
import * as ops from '../../../lib/seorapOps'
import SeorapTermsEditPage from './SeorapTermsEditPage'
import SeorapTermsPage from './SeorapTermsPage'

// 서버 통로만 가짜로 바꾼다. 오류 클래스는 상태 번호와 입력 문제를 그대로 들고 있어야 한다
vi.mock('../../../lib/seorapOps', () => {
  class SeorapOpsError extends Error {
    status: number
    problems: string[]
    constructor(status: number, problems: string[] = []) { super(`seorap ops ${status}`); this.status = status; this.problems = problems }
  }
  return { SeorapOpsError, getTermsList: vi.fn(), getTermsDoc: vi.fn(), saveTermsDraft: vi.fn(), publishTerms: vi.fn() }
})
// 편집기(MDXEditor)는 따로 시험한다. 같은 값·onChange 를 주고받는 입력 칸으로 바꿔 끼운다
vi.mock('../../../components/MarkdownEditor', () => ({
  default: ({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) =>
    <textarea aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />,
}))

const ver = (over: Partial<OpsTermsVersion>): OpsTermsVersion => ({
  version: 1, title: '서랍 이용 동의', body: '1판 본문', reconsent: true, changeNote: '초안', effectiveOn: null,
  publishedAt: '2026-11-11T00:00:00Z', publishedBy: '처음', ...over,
})
const CONSENT: OpsTermsDocResponse = {
  doc: 'owner_consent', draft: null,
  versions: [ver({ version: 2, body: '2판 본문', changeNote: '위탁 업체 추가', publishedBy: '김건우', publishedAt: '2026-11-20T01:00:00Z' }), ver({})],
}
const PRIVACY_EMPTY: OpsTermsDocResponse = { doc: 'privacy_policy', draft: { title: '개인정보 처리방침', body: '## 1. 처리 목적', updatedAt: '2026-11-13T00:00:00Z', updatedBy: '처음' }, versions: [] }

beforeEach(() => {
  vi.mocked(ops.getTermsDoc).mockImplementation(async (doc) => (doc === 'owner_consent' ? CONSENT : PRIVACY_EMPTY))
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

const openEdit = (doc: string) => render(
  <MemoryRouter initialEntries={[`/admin/counsel/seorap-terms/${doc}`]}>
    <Routes><Route path="/admin/counsel/seorap-terms/:doc" element={<SeorapTermsEditPage />} /></Routes>
  </MemoryRouter>,
)
const bodyField = () => screen.getByLabelText(t('terms.field.body')) as HTMLTextAreaElement
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } })
const publishButton = (n: number) => screen.getByRole('button', { name: t('terms.publish', { n }) }) as HTMLButtonElement

describe('서랍 약관 목록', () => {
  it('문서 두 가지와 게시한 판, 초안 표시를 보여 주고, 줄을 누르면 편집 화면으로 간다', async () => {
    vi.mocked(ops.getTermsList).mockResolvedValue({
      docs: [
        { doc: 'owner_consent', published: { version: 2, publishedAt: '2026-11-20T01:00:00Z', publishedBy: '김건우' }, hasDraft: false },
        { doc: 'privacy_policy', published: null, hasDraft: true },
      ],
    })
    render(
      <MemoryRouter initialEntries={['/admin/counsel/seorap-terms']}>
        <Routes>
          <Route path="/admin/counsel/seorap-terms" element={<SeorapTermsPage />} />
          <Route path="/admin/counsel/seorap-terms/:doc" element={<div>편집 화면</div>} />
        </Routes>
      </MemoryRouter>,
    )
    const consent = await screen.findByRole('link', { name: t('terms.doc.owner_consent') })
    expect(within(consent).getByText(t('terms.version', { n: 2 }))).toBeTruthy()
    expect(within(consent).getByText('김건우 · 2026-11-20 10:00')).toBeTruthy()
    const privacy = screen.getByRole('link', { name: t('terms.doc.privacy_policy') })
    expect(within(privacy).getByText(t('terms.none'))).toBeTruthy()
    expect(within(privacy).getByText(t('terms.draftChip'))).toBeTruthy()
    fireEvent.click(privacy)
    expect(await screen.findByText('편집 화면')).toBeTruthy()
  })

  it('본사 관리자가 아니면(403) 권한 안내만 보인다', async () => {
    vi.mocked(ops.getTermsList).mockRejectedValue(new ops.SeorapOpsError(403))
    render(<MemoryRouter><SeorapTermsPage /></MemoryRouter>)
    expect(await screen.findByText(t('terms.forbidden'))).toBeTruthy()
  })
})

describe('서랍 약관 편집: 서랍 이용 동의', () => {
  it('게시한 판을 편집 칸에 띄우고, 고치기 전에는 게시할 수 없다. 고치면 미리보기가 따라 바뀐다', async () => {
    openEdit('owner_consent')
    expect((await screen.findByLabelText(t('terms.field.title')) as HTMLInputElement).value).toBe('서랍 이용 동의')
    expect(bodyField().value).toBe('2판 본문')
    expect(publishButton(3).disabled).toBe(true)
    type(bodyField(), '3판 본문: 접속 기록 2년')
    expect(publishButton(3).disabled).toBe(false)
    expect(screen.getAllByText('3판 본문: 접속 기록 2년').length).toBe(2)
  })

  it('초안 저장은 서버가 성공했을 때만 알리고, 고객 화면은 바뀌지 않는다고 말한다', async () => {
    vi.mocked(ops.saveTermsDraft).mockResolvedValue({ ...CONSENT, draft: { title: '서랍 이용 동의', body: '고치는 중', updatedAt: '2026-11-21T00:00:00Z', updatedBy: '김건우' } })
    openEdit('owner_consent')
    await screen.findByLabelText(t('terms.field.title'))
    type(bodyField(), ' 고치는 중 ')
    fireEvent.click(screen.getByRole('button', { name: t('terms.saveDraft') }))
    await waitFor(() => expect(ops.saveTermsDraft).toHaveBeenCalledWith('owner_consent', '서랍 이용 동의', '고치는 중'))
    expect(await screen.findByText(t('terms.draftSaved'))).toBeTruthy()
    expect(screen.getByText(t('terms.status.draft', { who: '김건우', at: '2026-11-21 09:00' }))).toBeTruthy()
  })

  it('게시하려면 다시 동의받을지를 직접 고르고 바뀐 점을 적어야 한다 (기본으로 골라 주지 않는다)', async () => {
    vi.mocked(ops.publishTerms).mockResolvedValue({ ...CONSENT, versions: [ver({ version: 3, body: '3판', reconsent: false, changeNote: '오탈자' }), ...CONSENT.versions] })
    openEdit('owner_consent')
    await screen.findByLabelText(t('terms.field.title'))
    type(bodyField(), '3판')
    fireEvent.click(publishButton(3))
    const dialog = await screen.findByRole('dialog')
    const go = within(dialog).getByRole('button', { name: t('terms.ask.yes') }) as HTMLButtonElement
    expect(within(dialog).getAllByRole('radio').every((r) => !(r as HTMLInputElement).checked)).toBe(true)
    expect(go.disabled).toBe(true)
    type(within(dialog).getByLabelText(t('terms.ask.note')), '오탈자')
    expect(go.disabled).toBe(true)
    fireEvent.click(within(dialog).getByRole('radio', { name: new RegExp(t('terms.ask.typo')) }))
    expect(go.disabled).toBe(false)
    fireEvent.click(go)
    await waitFor(() => expect(ops.publishTerms).toHaveBeenCalledWith({ doc: 'owner_consent', title: '서랍 이용 동의', body: '3판', changeNote: '오탈자', reconsent: false }))
    expect(await screen.findByText(t('terms.published', { n: 3 }))).toBeTruthy()
  })

  it('"내용이 바뀌었어요"를 고르면 다시 동의받는 판으로 게시한다', async () => {
    vi.mocked(ops.publishTerms).mockResolvedValue(CONSENT)
    openEdit('owner_consent')
    await screen.findByLabelText(t('terms.field.title'))
    type(bodyField(), '3판')
    fireEvent.click(publishButton(3))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('radio', { name: new RegExp(t('terms.ask.changed')) }))
    type(within(dialog).getByLabelText(t('terms.ask.note')), '보관 기간 추가')
    fireEvent.click(within(dialog).getByRole('button', { name: t('terms.ask.yes') }))
    await waitFor(() => expect(vi.mocked(ops.publishTerms).mock.calls[0][0].reconsent).toBe(true))
  })

  it('서버가 거절하면 게시했다고 말하지 않고 이유를 보여 준다', async () => {
    vi.mocked(ops.publishTerms).mockRejectedValue(new ops.SeorapOpsError(422, ['same']))
    openEdit('owner_consent')
    await screen.findByLabelText(t('terms.field.title'))
    type(bodyField(), '3판')
    fireEvent.click(publishButton(3))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('radio', { name: new RegExp(t('terms.ask.changed')) }))
    type(within(dialog).getByLabelText(t('terms.ask.note')), '추가')
    fireEvent.click(within(dialog).getByRole('button', { name: t('terms.ask.yes') }))
    expect(await screen.findByText(t('terms.problem.same'))).toBeTruthy()
    expect(screen.queryByText(t('terms.published', { n: 3 }))).toBeNull()
  })

  it('판 이력에서 지난 판을 보고, 편집 칸에 불러올 수 있다 (불러오기만으로는 저장되지 않는다)', async () => {
    openEdit('owner_consent')
    const table = await screen.findByRole('table')
    expect(within(table).getByText('위탁 업체 추가')).toBeTruthy()
    expect(within(table).getAllByText(t('terms.reconsent.yes')).length).toBe(2)
    fireEvent.click(within(table).getByRole('button', { name: `${t('terms.version', { n: 1 })} ${t('terms.history.view')}` }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('1판 본문')).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: t('terms.view.load') }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(bodyField().value).toBe('1판 본문')
    expect(ops.saveTermsDraft).not.toHaveBeenCalled()
    expect(ops.publishTerms).not.toHaveBeenCalled()
  })
})

describe('서랍 약관 편집: 개인정보 처리방침', () => {
  it('게시한 판이 없으면 초안을 띄우고, 게시할 때는 다시 동의받기 대신 시행일을 적는다', async () => {
    vi.mocked(ops.publishTerms).mockResolvedValue({ ...PRIVACY_EMPTY, draft: null, versions: [ver({ title: '개인정보 처리방침', body: '## 1. 처리 목적', reconsent: false, effectiveOn: '2026-12-01' })] })
    openEdit('privacy_policy')
    expect((await screen.findByLabelText(t('terms.field.body')) as HTMLTextAreaElement).value).toBe('## 1. 처리 목적')
    expect(screen.getByText(t('terms.status.none'))).toBeTruthy()
    expect(screen.getByRole('heading', { name: '1. 처리 목적' })).toBeTruthy() // 미리보기는 서랍 화면과 같은 서식으로 그린다
    fireEvent.click(publishButton(1))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByRole('radio')).toBeNull()
    type(within(dialog).getByLabelText(t('terms.ask.effectiveOn')), '2026-12-01')
    type(within(dialog).getByLabelText(t('terms.ask.note')), '처음')
    fireEvent.click(within(dialog).getByRole('button', { name: t('terms.ask.yes') }))
    await waitFor(() => expect(ops.publishTerms).toHaveBeenCalledWith({ doc: 'privacy_policy', title: '개인정보 처리방침', body: '## 1. 처리 목적', changeNote: '처음', effectiveOn: '2026-12-01' }))
  })
})
