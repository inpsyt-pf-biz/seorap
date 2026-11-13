import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { t } from '@core/copy.ko.ts'
import EntryPage from './EntryPage'
import HelpPage from './HelpPage'
import PrivacyPage from './PrivacyPage'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

// 개인정보 처리방침 (11-13): 상담 어드민에서 게시한 판을 보여 준다. 게시하기 전에는 링크가 보이지 않는다
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const HISTORY = [
  { version: 2, effectiveOn: '2027-01-01', publishedAt: '2026-12-20T00:00:00Z' },
  { version: 1, effectiveOn: '2026-12-01', publishedAt: '2026-11-20T00:00:00Z' },
]
const V2 = { ...HISTORY[0], title: '개인정보 처리방침', bodyMd: '## 3. 보유 기간\n\n| 구분 | 보유 기간 |\n| --- | --- |\n| 접속 기록 | 2년 |' }
const V1 = { ...HISTORY[1], title: '개인정보 처리방침', bodyMd: '## 3. 보유 기간\n\n지난 판 본문' }

function stub(routes: Record<string, () => Response>) {
  const calls: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const path = url.replace(/^\/api\//, '')
    calls.push(path)
    const route = routes[path]
    if (!route) throw new Error(`unexpected call: ${path}`)
    return route()
  }))
  return calls
}
const open = (path: string) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes><Route path="/privacy" element={<PrivacyPage />} /></Routes>
  </MemoryRouter>,
)

describe('개인정보 처리방침 페이지', () => {
  it('가장 최근 판을 제목·시행일·표와 함께 보여 주고, 아래에 지난 판으로 가는 길을 둔다', async () => {
    stub({ 'terms/privacy': () => json(200, { doc: V2, latest: 2, history: HISTORY }) })
    open('/privacy')
    expect(await screen.findByRole('heading', { level: 1, name: '개인정보 처리방침' })).toBeTruthy()
    expect(screen.getByText(t('privacy.effectiveOn', { date: '2027.01.01' }))).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: '3. 보유 기간' })).toBeTruthy()
    const table = screen.getByRole('table')
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['구분', '보유 기간'])
    expect(within(table).getByText('2년')).toBeTruthy()
    expect(screen.getByRole('link', { name: t('privacy.history.item', { date: '2026.12.01' }) }).getAttribute('href')).toBe('/privacy?v=1')
    expect(screen.queryByText(t('privacy.old'))).toBeNull()
  })

  it('지난 판을 열면 지난 판이라고 알리고, 지금 판으로 가는 길을 둔다', async () => {
    const calls = stub({
      'terms/privacy?v=1': () => json(200, { doc: V1, latest: 2, history: HISTORY }),
      'terms/privacy': () => json(200, { doc: V2, latest: 2, history: HISTORY }),
    })
    open('/privacy?v=1')
    expect(await screen.findByText('지난 판 본문')).toBeTruthy()
    expect(screen.getByText(new RegExp(t('privacy.old')))).toBeTruthy()
    await userEvent.click(screen.getByRole('link', { name: t('privacy.latest') }))
    expect(await screen.findByText('2년')).toBeTruthy()
    expect(calls).toEqual(['terms/privacy?v=1', 'terms/privacy'])
  })

  it('게시한 처리방침이 없으면 없다고 말하고, 불러오지 못하면 잠시 문제라고 말한다', async () => {
    stub({ 'terms/privacy': () => json(200, { doc: null, latest: null, history: [] }) })
    open('/privacy')
    expect(await screen.findByText(t('privacy.none'))).toBeTruthy()
    cleanup()
    stub({ 'terms/privacy': () => json(502, { error: { code: 'UPSTREAM_FAILED' } }) })
    open('/privacy')
    expect(await screen.findByText(t('error.generic'))).toBeTruthy()
  })
})

describe('처리방침으로 가는 링크는 게시했을 때만 보인다', () => {
  const TOKEN = 'A'.repeat(32)
  const entry = (hasPrivacy: boolean) => json(200, {
    nameMasked: '신**당', phoneMasked: '010-****-4040', noticeBanner: null, hasPin: false, pinLocked: false,
    consentNeeded: true, consent: { version: 1, title: '서랍 이용 동의', body: '본문' }, hasPrivacy,
  })
  const openEntry = () => render(<MemoryRouter initialEntries={[`/${TOKEN}`]}><Routes><Route path="/:token" element={<EntryPage />} /></Routes></MemoryRouter>)

  it('입장 화면: 게시 전에는 고지 줄만, 게시 뒤에는 고지 줄과 동의 시트에 링크가 있다', async () => {
    stub({ entry: () => entry(false) })
    openEntry()
    await screen.findByText(new RegExp(t('entry.notice')))
    expect(screen.queryByRole('link', { name: t('privacy.link') })).toBeNull()
    cleanup()

    stub({ entry: () => entry(true) })
    openEntry()
    expect((await screen.findByRole('link', { name: t('privacy.link') })).getAttribute('href')).toBe('/privacy')
    await userEvent.click(screen.getByRole('button', { name: new RegExp(t('consent.owner.view')) }))
    const sheet = await screen.findByRole('dialog', { name: '서랍 이용 동의' })
    // 새 창으로 연다 (입력하던 화면을 잃지 않게)
    expect(within(sheet).getByRole('link', { name: t('privacy.link') }).getAttribute('target')).toBe('_blank')
  })

  it('도움말: 게시 뒤에만 링크가 있다', async () => {
    const openHelp = () => render(<MemoryRouter initialEntries={['/help']}><Routes><Route path="/help" element={<HelpPage />} /></Routes></MemoryRouter>)
    stub({ help: () => json(200, { items: [], contact: '문의', hasPrivacy: false }) })
    openHelp()
    await screen.findByText('문의')
    expect(screen.queryByRole('link', { name: t('privacy.link') })).toBeNull()
    cleanup()
    stub({ help: () => json(200, { items: [], contact: '문의', hasPrivacy: true }) })
    openHelp()
    expect((await screen.findByRole('link', { name: t('privacy.link') })).getAttribute('href')).toBe('/privacy')
  })
})
