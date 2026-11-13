import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { t } from '@core/copy.ko.ts'
import App from '../App'
import EntryPage from './EntryPage'
import LoginPage from './LoginPage'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

// 서랍 이용 동의 (11-11): 최초 인증 화면의 필수 동의 1건, 화면은 늘지 않는다
const TOKEN = 'A'.repeat(32)
// 상담 어드민에서 게시한 판 (11-13). 화면은 서버가 준 제목·본문을 그대로 보여 준다
const V = 3
const TERMS = { version: V, title: '서랍 이용을 위한 개인정보 수집·이용 동의', body: '서랍 삭제를 요청하실 때까지 보관해요.\n고객센터로 연락하시면 구매하신 검사 코드를 따로 보내 드려요.' }
const ROW = t('consent.owner.required', { title: TERMS.title })
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const entryBody = (over: Record<string, unknown> = {}) => ({
  nameMasked: '신**당', phoneMasked: '010-****-4040', noticeBanner: null, hasPin: false, pinLocked: false,
  consentNeeded: true, consent: TERMS, hasPrivacy: false, ...over,
})
const otpOk = () => json(200, { expiresAt: new Date(Date.now() + 180_000).toISOString(), resendAt: new Date(Date.now() + 60_000).toISOString() })
const needConsent = () => json(428, { error: { code: 'CONSENT_REQUIRED', extra: { ...TERMS, hasPrivacy: false } } })

function stubApi(routes: Record<string, (body: any) => Response>) {
  const calls: { path: string; body: any }[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const path = url.replace(/^\/api\//, '')
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ path, body })
    const route = routes[path]
    if (!route) throw new Error(`unexpected call: ${path}`)
    return route(body)
  }))
  return calls
}
const openEntry = () => render(
  <MemoryRouter initialEntries={[`/${TOKEN}`]}>
    <Routes>
      <Route path="/box" element={<p>서랍 화면</p>} />
      <Route path="/:token" element={<EntryPage />} />
    </Routes>
  </MemoryRouter>,
)
const sheet = () => screen.findByRole('dialog', { name: TERMS.title })

describe('입장 화면: 서랍 이용 동의', () => {
  it('동의가 필요한 서랍은 동의 줄과 "동의하고 인증번호 받기"가 보이고, 누르면 동의 판을 함께 보낸다', async () => {
    const calls = stubApi({ entry: () => json(200, entryBody()), 'otp/request': otpOk })
    openEntry()
    expect(await screen.findByText(ROW)).toBeTruthy()
    expect(screen.queryByRole('button', { name: t('entry.button') })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: t('entry.button.consent') }))
    await screen.findByText(t('otp.title'))
    expect(calls[1]).toEqual({ path: 'otp/request', body: { token: TOKEN, consentVersion: V } })
  })

  it('[보기]는 화면을 옮기지 않고 시트로 본문을 보여 주고, 닫으면 아무 일도 없다. 시트에서 동의하면 바로 인증번호를 보낸다', async () => {
    const calls = stubApi({ entry: () => json(200, entryBody()), 'otp/request': otpOk })
    openEntry()
    await userEvent.click(await screen.findByRole('button', { name: new RegExp(t('consent.owner.view')) }))
    const d = await sheet()
    expect(within(d).getByText(/서랍 삭제를 요청하실 때까지 보관해요/)).toBeTruthy()
    expect(within(d).getByText(/고객센터로 연락하시면 구매하신 검사 코드를 따로 보내 드려요/)).toBeTruthy()
    await userEvent.click(within(d).getByRole('button', { name: t('steps.sheet.close') }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(calls.map((c) => c.path)).toEqual(['entry'])

    await userEvent.click(screen.getByRole('button', { name: new RegExp(t('consent.owner.view')) }))
    await userEvent.click(within(await sheet()).getByRole('button', { name: t('entry.button.consent') }))
    await screen.findByText(t('otp.title'))
    expect(calls[1]).toEqual({ path: 'otp/request', body: { token: TOKEN, consentVersion: V } })
  })

  it('이미 동의한 서랍은 지금처럼 "인증번호 받기"만 보이고 동의 판을 보내지 않는다', async () => {
    const calls = stubApi({ entry: () => json(200, entryBody({ consentNeeded: false, consent: null })), 'otp/request': otpOk })
    openEntry()
    await userEvent.click(await screen.findByRole('button', { name: t('entry.button') }))
    await screen.findByText(t('otp.title'))
    expect(screen.queryByText(ROW)).toBeNull()
    expect(calls[1].body).toEqual({ token: TOKEN })
  })

  it('비밀번호로 들어오는 서랍도 동의가 필요하면 시트를 띄우고, 동의하면 같은 비밀번호로 이어서 들어간다', async () => {
    const calls = stubApi({
      entry: () => json(200, entryBody({ hasPin: true })),
      'pin/verify': (b) => (b.consentVersion === V ? json(200, { ok: true }) : needConsent()),
    })
    openEntry()
    await userEvent.type(await screen.findByLabelText(t('pin.enter')), '135792')
    await userEvent.click(screen.getByRole('button', { name: t('common.confirm') }))
    await userEvent.click(within(await sheet()).getByRole('button', { name: t('consent.owner.enter') }))
    await screen.findByText('서랍 화면')
    expect(calls.slice(1)).toEqual([
      { path: 'pin/verify', body: { token: TOKEN, pin: '135792' } },
      { path: 'pin/verify', body: { token: TOKEN, pin: '135792', consentVersion: V } },
    ])
  })
})

describe('로그인 화면: 서랍 이용 동의', () => {
  it('셋이 맞았는데 동의가 필요하면 시트를 띄우고, 동의하면 다시 입력하지 않고 들어간다', async () => {
    const calls = stubApi({ login: (b) => (b.consentVersion === V ? json(200, { ok: true }) : needConsent()) })
    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<LoginPage />} />
          <Route path="/box" element={<p>서랍 화면</p>} />
        </Routes>
      </MemoryRouter>,
    )
    await userEvent.type(screen.getByLabelText(t('login.name')), '신사임당')
    await userEvent.type(screen.getByLabelText(t('login.phone')), '01040404040')
    await userEvent.type(screen.getByLabelText(t('login.pin')), '135792')
    await userEvent.click(screen.getByRole('button', { name: t('login.submit') }))
    await userEvent.click(within(await sheet()).getByRole('button', { name: t('consent.owner.enter') }))
    await screen.findByText('서랍 화면')
    expect(calls[1]).toEqual({ path: 'login', body: { name: '신사임당', phone: '01040404040', pin: '135792', consentVersion: V } })
  })

  it('시트를 닫으면 들어가지 않고, 동의가 필요하다는 안내가 남는다', async () => {
    const calls = stubApi({ login: needConsent })
    render(<MemoryRouter initialEntries={['/']}><Routes><Route path="/" element={<LoginPage />} /></Routes></MemoryRouter>)
    await userEvent.type(screen.getByLabelText(t('login.name')), '신사임당')
    await userEvent.type(screen.getByLabelText(t('login.phone')), '01040404040')
    await userEvent.type(screen.getByLabelText(t('login.pin')), '135792')
    await userEvent.click(screen.getByRole('button', { name: t('login.submit') }))
    await userEvent.click(within(await sheet()).getByRole('button', { name: t('steps.sheet.close') }))
    expect(await screen.findByText(t('consent.owner.need'))).toBeTruthy()
    expect(calls.length).toBe(1)
  })
})

describe('화면 점검 (퇴로 스위치)', () => {
  it('서버가 점검 중이라고 답하면 어느 화면이든 점검 안내로 바뀌고, 도움말은 열 수 있다', async () => {
    stubApi({
      entry: () => json(503, { error: { code: 'MAINTENANCE', extra: {} } }),
      help: () => json(200, { items: [], contactMd: '문의: 인싸이트 고객센터', source: 'default' }),
    })
    render(<MemoryRouter initialEntries={[`/${TOKEN}`]}><App /></MemoryRouter>)
    expect(await screen.findByText(t('maintenance'))).toBeTruthy()
    await userEvent.click(screen.getByRole('link', { name: t('help.title') }))
    await waitFor(() => expect(screen.queryByText(t('maintenance'))).toBeNull())
  })
})
