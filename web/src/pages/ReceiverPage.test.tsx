import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { t } from '@core/copy.ko.ts'
import { LOCK_CONSENT } from '@core/lockConsent.ts'
import HelpPage from './HelpPage'
import ReceiverPage from './ReceiverPage'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const TOKEN = 'B'.repeat(32)
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const PAGE = { senderName: '홍*동', testName: 'STS 성인 기질검사', launched: false, contact: '문의: 톡톡', mode: 'open', verified: false }

function stubApi(routes: Record<string, () => Response | Promise<Response>>) {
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
const open = (path = `/f/${TOKEN}`) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/f/:token" element={<ReceiverPage />} />
      <Route path="/help" element={<HelpPage />} />
    </Routes>
  </MemoryRouter>,
)

describe('받는 분 1매 화면', () => {
  it('보낸 분·검사명·문의처·사칭 주의가 보이고, 여는 것만으로는 page 만 부른다', async () => {
    const calls = stubApi({ 'forward/page': () => json(200, PAGE) })
    open()
    await screen.findByText(t('receiver.from', { name: '홍*동' }))
    expect(screen.getByText('STS 성인 기질검사')).toBeTruthy()
    expect(screen.getByText('문의: 톡톡')).toBeTruthy()
    expect(screen.getByText(t('receiver.scam'))).toBeTruthy()
    expect(calls).toEqual(['forward/page'])
  })

  it('[실시하기]는 검사 주소를 새 창으로 열고, 연타해도 한 번만 부른다', async () => {
    const assign = vi.fn()
    vi.stubGlobal('open', vi.fn(() => ({ opener: {}, close: vi.fn(), location: { set href(v: string) { assign(v) } } })))
    let release: (r: Response) => void = () => {}
    const calls = stubApi({
      'forward/page': () => json(200, PAGE),
      'forward/launch': () => new Promise<Response>((resolve) => { release = resolve }),
    })
    open()
    const button = await screen.findByRole('button', { name: t('action.launch') })
    await userEvent.click(button)
    // 처리 중에는 버튼이 꺼진다. 꺼진 버튼에 들어오는 탭도 ref 잠금이 한 번 더 막는다
    fireEvent.click(button)
    await act(async () => release(json(200, { url: 'https://example.test/run/CODE' })))
    expect(calls.filter((c) => c === 'forward/launch').length).toBe(1)
    expect(assign).toHaveBeenCalledWith('https://example.test/run/CODE')
  })

  it('이미 실시했으면 [이어서 하기]', async () => {
    stubApi({ 'forward/page': () => json(200, { ...PAGE, launched: true }) })
    open()
    expect(await screen.findByRole('button', { name: t('action.continue') })).toBeTruthy()
  })

  it('더보기 > 코드 보기는 코드와 PC 안내를 창으로 보인다', async () => {
    stubApi({ 'forward/page': () => json(200, PAGE), 'forward/code': () => json(200, { code: 'ABCD-1234' }) })
    open()
    await userEvent.click(await screen.findByText(t('forward.more')))
    await userEvent.click(screen.getByRole('button', { name: t('receiver.codePc') }))
    expect(await screen.findByText(/ABCD-1234/)).toBeTruthy()
  })

  it('막힌 링크는 사유별 문장과 도움말 링크', async () => {
    stubApi({ 'forward/page': () => json(410, { error: { code: 'LINK_REVOKED', extra: { reason: 'reforwarded' } } }) })
    open()
    expect(await screen.findByText(t('forward.revoked.reforwarded'))).toBeTruthy()
    expect(screen.getByRole('link', { name: t('help.title') })).toBeTruthy()
  })

  it('모르는 사유는 일반 문장', async () => {
    stubApi({ 'forward/page': () => json(410, { error: { code: 'LINK_REVOKED', extra: { reason: 'phone_changed' } } }) })
    open()
    expect(await screen.findByText(t('state.linkRevoked'))).toBeTruthy()
  })

  it('실시하려는 순간 막혔으면(그사이 전달 취소) 막힌 화면으로 바뀐다', async () => {
    stubApi({
      'forward/page': () => json(200, PAGE),
      'forward/launch': () => json(410, { error: { code: 'LINK_REVOKED', extra: { reason: 'forward_cancelled' } } }),
    })
    open()
    await userEvent.click(await screen.findByRole('button', { name: t('action.launch') }))
    expect(await screen.findByText(t('forward.revoked.forward_cancelled'))).toBeTruthy()
  })

  it('형식이 다른 토큰은 서버를 부르지 않고 404 화면', async () => {
    const calls = stubApi({})
    open('/f/short')
    expect(await screen.findByText(t('state.notFound'))).toBeTruthy()
    expect(calls).toEqual([])
  })
})

// 12-24: 받는 분이 결과를 잠글지 고른다 (mvp-build-plan 조각 2)
describe('받는 분: 바로 시작하기 / 나만 볼 수 있게 시작하기', () => {
  const CHOOSE = { ...PAGE, mode: 'choose' }
  const LOCKED = { ...PAGE, mode: 'locked' }
  const OTP = () => json(200, { expiresAt: new Date(Date.now() + 180_000).toISOString(), resendAt: new Date(Date.now() + 60_000).toISOString() })
  const reauth = () => json(401, { error: { code: 'REAUTH_REQUIRED', extra: { reason: 'forward_locked' } } })
  const button = (key: Parameters<typeof t>[0]) => screen.findByRole('button', { name: t(key) })
  const sent = (path: string) => vi.mocked(fetch).mock.calls
    .filter(([url]) => url === `/api/${path}`).map(([, init]) => JSON.parse(String(init?.body)))
  const stubWindow = () => {
    const assign = vi.fn()
    vi.stubGlobal('open', vi.fn(() => ({ opener: {}, close: vi.fn(), location: { set href(v: string) { assign(v) } } })))
    return assign
  }
  const toCode = async (phone = '01012345678') => {
    await userEvent.click(await button('receiver.lock'))
    await userEvent.type(screen.getByLabelText(t('login.phone')), phone)
    await userEvent.click(await button('entry.button.consent'))
  }

  it('처음에는 두 길과 각각의 결과가 보이고, 고르기 전에는 코드 보기가 없다', async () => {
    stubApi({ 'forward/page': () => json(200, CHOOSE) })
    open()
    await button('receiver.open')
    await button('receiver.lock')
    for (const k of ['receiver.open.desc', 'receiver.lock.desc', 'receiver.choose.note'] as const) expect(screen.getByText(t(k))).toBeTruthy()
    expect(screen.queryByText(t('forward.more'))).toBeNull()
    expect(screen.queryByRole('button', { name: t('action.launch') })).toBeNull()
  })

  it('[바로 시작하기]는 인증 없이 검사를 열고, 그 뒤에는 [이어서 하기]만 남는다', async () => {
    const assign = stubWindow()
    const calls = stubApi({ 'forward/page': () => json(200, CHOOSE), 'forward/launch': () => json(200, { url: 'https://example.test/run/CODE' }) })
    open()
    await userEvent.click(await button('receiver.open'))
    await button('action.continue')
    expect(assign).toHaveBeenCalledWith('https://example.test/run/CODE')
    expect(screen.queryByRole('button', { name: t('receiver.lock') })).toBeNull()
    expect(calls).toEqual(['forward/page', 'forward/launch'])
  })

  it('[나만 볼 수 있게 시작하기]: 번호·동의 → 인증번호 → 실시하기', async () => {
    const calls = stubApi({ 'forward/page': () => json(200, CHOOSE), 'forward/lock/request': OTP, 'forward/lock/verify': () => json(200, { ok: true }) })
    open()
    await toCode()
    expect(sent('forward/lock/request')).toEqual([{ token: TOKEN, phone: '010-1234-5678', consentVersion: LOCK_CONSENT.version }])
    await userEvent.type(await screen.findByLabelText(t('otp.title')), '123456')
    await userEvent.click(await button('otp.submit'))
    await button('action.launch')
    expect(screen.getByText(t('receiver.lock.done'))).toBeTruthy()
    expect(sent('forward/lock/verify')).toEqual([{ token: TOKEN, phone: '010-1234-5678', code: '123456' }])
    // 검사 창은 버튼을 눌러야 열린다 (인증 직후 저절로 열면 팝업 차단에 걸린다)
    expect(calls).not.toContain('forward/launch')
  })

  it('번호를 다 적어야 버튼이 켜지고, 동의 내용은 [보기]로 읽고, 되돌아가 다시 고를 수 있다', async () => {
    stubApi({ 'forward/page': () => json(200, CHOOSE) })
    open()
    await userEvent.click(await button('receiver.lock'))
    expect((await button('entry.button.consent') as HTMLButtonElement).disabled).toBe(true)
    await userEvent.click(screen.getByRole('button', { name: new RegExp(LOCK_CONSENT.title) }))
    expect(await screen.findByText(/수집 항목/)).toBeTruthy()
    await userEvent.keyboard('{Escape}')
    await userEvent.click(await screen.findByRole('button', { name: t('receiver.back') }))
    await button('receiver.open')
  })

  it('보낸 분의 번호, 이미 시작한 검사, 틀린 인증번호는 이유를 말한다', async () => {
    let answer = () => json(409, { error: { code: 'CONFLICT', extra: { reason: 'owner_phone' } } })
    stubApi({
      'forward/page': () => json(200, CHOOSE), 'forward/lock/request': () => answer(),
      'forward/lock/verify': () => json(400, { error: { code: 'OTP_WRONG', extra: { remaining: 4 } } }),
    })
    open()
    await toCode()
    expect(await screen.findByText(t('receiver.lock.ownerPhone'))).toBeTruthy()
    answer = OTP
    await userEvent.click(await button('entry.button.consent'))
    await userEvent.type(await screen.findByLabelText(t('otp.title')), '000000')
    await userEvent.click(await button('otp.submit'))
    expect(await screen.findByText(t('otp.wrong', { n: 4 }))).toBeTruthy()
  })

  it('인증번호를 보내지 못했으면 그렇다고 말하고 입력 칸으로 넘어가지 않는다', async () => {
    stubApi({ 'forward/page': () => json(200, LOCKED), 'forward/lock/request': () => json(502, { error: { code: 'UPSTREAM_FAILED', extra: { reason: 'otp_send' } } }) })
    open()
    await userEvent.click(await button('entry.button'))
    expect(await screen.findByText('인증번호를 보내지 못했어요. 1분 뒤에 다시 받거나 문의해 주세요')).toBeTruthy()
    expect(screen.queryByLabelText(t('otp.title'))).toBeNull()
  })

  it('고르는 사이 다른 기기에서 바로 시작했으면 잠그지 못한다고 알리고 [이어서 하기] 화면으로 바꾼다', async () => {
    stubApi({ 'forward/page': () => json(200, CHOOSE), 'forward/lock/request': () => json(409, { error: { code: 'CONFLICT', extra: { reason: 'already_started' } } }) })
    open()
    await toCode()
    expect(await screen.findByText(t('receiver.lock.started'))).toBeTruthy()
    await button('action.launch')
  })

  it('잠근 검사를 다른 기기에서 열면 번호를 묻지 않고 인증번호를 보낸다', async () => {
    stubApi({ 'forward/page': () => json(200, LOCKED), 'forward/lock/request': OTP, 'forward/lock/verify': () => json(200, { ok: true }) })
    open()
    expect(await screen.findByText(t('receiver.locked'))).toBeTruthy()
    expect(screen.queryByLabelText(t('login.phone'))).toBeNull()
    expect(screen.queryByRole('button', { name: t('action.launch') })).toBeNull()
    expect(screen.queryByRole('button', { name: t('receiver.back') })).toBeNull()
    await userEvent.click(await button('entry.button'))
    expect(sent('forward/lock/request')).toEqual([{ token: TOKEN }])
    await userEvent.type(await screen.findByLabelText(t('otp.title')), '123456')
    await userEvent.click(await button('otp.submit'))
    await button('action.launch')
  })

  it('잠근 기기에서는 바로 실시할 수 있고, 인증이 끝났으면 다시 인증하게 한다', async () => {
    stubWindow()
    stubApi({ 'forward/page': () => json(200, { ...LOCKED, launched: true, verified: true }), 'forward/launch': reauth })
    open()
    await userEvent.click(await button('action.continue'))
    expect(await screen.findByText(t('receiver.locked'))).toBeTruthy()
    await button('entry.button')
  })
})

describe('도움말', () => {
  it('질문 5개와 문의처', async () => {
    stubApi({ help: () => json(200, { contact: '문의: 톡톡' }) })
    open('/help')
    // 옛 서버 응답(문의처만)이면 기본 질문 + 받은 문의처. 응답이 온 뒤에 그린다
    expect(await screen.findByText('문의: 톡톡')).toBeTruthy()
    for (const q of ['help.q.noSms', 'help.q.lostLink', 'help.q.cancel', 'help.q.result', 'help.q.scam'] as const) {
      expect(screen.getByText(t(q))).toBeTruthy()
    }
  })

  it('문의처를 못 불러와도 본문은 보인다', async () => {
    stubApi({ help: () => json(502, { error: { code: 'UPSTREAM_FAILED' } }) })
    open('/help')
    expect(await screen.findByText(t('help.q.cancel'))).toBeTruthy()
  })
})
