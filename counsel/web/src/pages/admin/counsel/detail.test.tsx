import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import type { Center } from '@counsel-core/centers.ts'
import { CounselError } from '@counsel-core/errors.ts'
import App from '../../../App'
import WishGrid from '../../../components/WishGrid'
import { assignSessions, getPurchaseDetail, listCenters, markSessionSeen, setCenterNote, updateSession, type LoggedEvent, type PurchaseDetail, type SessionDetail } from '../../../lib/api'
import { SessionContext, type SessionState } from '../../../shell/session'

vi.mock('../../../lib/api', async () => ({
  ...Object.fromEntries(Object.entries(await vi.importActual<Record<string, unknown>>('../../../lib/api')).map(([k, v]) => [k, typeof v === 'function' ? vi.fn(async () => []) : v])),
  countInbox: vi.fn(async () => 0),
}))
vi.mock('../../../lib/supabase', () => ({ supabase: {} }))

const NOW = new Date('2026-12-29T10:00:00+09:00')
const center = (id: string, name: string, over: Partial<Center> = {}): Center => ({
  id, name, status: 'active', location_sido: '서울', location_sigungu: '마포', latitude: null, longitude: null, target_groups: [], specialties: [], regions: [], delivery_modes: ['offline'],
  phone: '02-0000-0001', address: null, operating_hours: '평일 10:00~19:00', contact_name: null, contact_phone: null, contract_from: null, contract_to: null, memo: null, version: 1, created_at: '', updated_at: '', open_count: 2, ...over,
})
const centers = [center('a', '마음숲'), center('b', '온담', { location_sigungu: '강남', open_count: 5 }), center('c', '쉬는곳', { status: 'paused' })]
const session = (over: Partial<SessionDetail> = {}): SessionDetail =>
  ({ id: 's1', seq: 1, status: 'requested', center_id: 'a', scheduled_at: null, duration_min: null, method: null, assigned_at: null, version: 3, seen: null, ...over })
let id = 0
const ev = (kind: LoggedEvent['kind'], over: Partial<LoggedEvent> = {}): LoggedEvent => ({
  id: ++id, session_id: 's1', at: '2026-12-29T00:00:00Z', actor: 'hq', kind, from_status: null, to_status: null, from_center: null, to_center: 'a', from_scheduled_at: null, to_scheduled_at: null,
  from_duration_min: null, to_duration_min: null, from_method: null, to_method: null, undo_of: null, note: null, by_center: false, ...over,
})
const sent = ev('assigned', { to_status: 'requested', note: '희망일에 맞춰 주세요' })
const detail = (over: Partial<PurchaseDetail> = {}): PurchaseDetail => ({
  purchase: { purchase_type: 'test_main', source: 'naver', product_name: 'STS 커플 기질검사', test_option: null, counsel_option: null, paid_at: '2026-12-27T00:00:00Z', purchase_memo: null, admin_memo: null, version: 1, created_at: '2026-12-27T00:00:00Z' },
  application: {
    client_name: '김서연', client_phone: '010-0000-2841', guardian_name: null, guardian_phone: null, consent_third_party: true, submitted_at: '2026-12-28T01:00:00Z', residence: '서울 강남구',
    preferred_schedule: '평일 저녁 / 희망일: 1월 6일(수) / 대면 / 연락: 평일 저녁', preferred_method: '대면', reason: '진로가 고민이에요',
  },
  sensitive: null, marketing: null, answers: null, naver: null, orderer: null, settlement: null, sessions: [session()], events: [sent], notes: [], tests: [], names: { hq: '이담당' }, ...over,
})
const state = (caps: string[]): SessionState => ({
  status: 'ready', ctx: { user_id: 'u', display_name: '이담당', caps, membership: { center_id: 'h', center_name: '인싸이트', is_headquarters: true, role: 'hq_manager' } },
})
const ALL = ['session.assign', 'session.manage', 'purchase.manage', 'note.write']
let go: ReturnType<typeof useNavigate>
let at: ReturnType<typeof useLocation>
function Go() { go = useNavigate(); at = useLocation(); return null }
const open = async (d: PurchaseDetail, caps = ALL, search = '') => {
  vi.mocked(getPurchaseDetail).mockResolvedValue(d)
  render(<SessionContext value={{ state: state(caps), signIn: async () => null, signOut: async () => {} }}><MemoryRouter initialEntries={[`/admin/counsel/purchases/p1${search}`]}><App /><Go /></MemoryRouter></SessionContext>)
  await screen.findByRole('heading', { level: 1 })
}
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name })
const plain = (el: Element | null) => el!.textContent!.replace(/\u00a0/g, ' ')
const top = () => plain(document.querySelector('[data-region="status"]'))

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, shouldAdvanceTime: true, toFake: ['Date'] })
  vi.stubGlobal('scrollTo', () => {})
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('min-width'), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }))
  vi.mocked(listCenters).mockResolvedValue(centers)
})
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals() })

describe('예약 요청', () => {
  const none = detail({ sessions: [session({ status: 'unassigned', center_id: null })], events: [ev('created', { to_center: null })] })
  it('고객이 원하는 때를 보면서 가까운 센터부터 고르고, 센터에 보이는 것과 아직 보이지 않는 것을 확인한 뒤 보낸다', async () => {
    await open(none)
    expect(top()).toContain('1월 7일(목)까지')
    fireEvent.click(button('예약 요청하기'))
    const dialog = within(await screen.findByRole('dialog', { name: '예약 요청하기' }))
    expect(dialog.getByText('1월 6일(수), 평일 저녁, 대면')).toBeTruthy()
    // 사는 곳과 가까운 온담이 먼저, 쉬는 센터는 없다
    expect(dialog.getAllByRole('radio').map((r) => (r as HTMLInputElement).value)).toEqual(['b', 'a'])
    expect(dialog.getByText('가까워요')).toBeTruthy()
    const box = (title: string) => [...dialog.getByText(title).parentElement!.parentElement!.children].slice(1).map((x) => x.textContent)
    expect(box('센터에 보이는 내용')).toEqual(['이름, 연락처, 생년월일', '전화하기 편한 때', '희망 상담일, 가능한 시간, 상담 방식', 'STS 커플 기질검사'])
    expect(box('예약이 확정되면 보이는 내용')).toEqual(['신청한 이유와 상담 주제', '만난 기간', '상담에서 기대하는 점', '검사 이름과 진행 상태'])
    expect(button('요청 보내기').disabled).toBe(true)
    fireEvent.click(dialog.getByRole('radio', { name: /온담/ }))
    fireEvent.change(dialog.getByLabelText('센터에 남길 말(선택)'), { target: { value: '저녁에 전화해 주세요' } })
    vi.mocked(assignSessions).mockResolvedValue({ assigned: 1, skipped: 0, blocked: [] })
    vi.mocked(getPurchaseDetail).mockResolvedValue(detail({ sessions: [session({ center_id: 'b' })], events: [ev('assigned', { to_center: 'b', to_status: 'requested' })] }))
    fireEvent.click(button('온담에 요청 보내기'))
    expect(await screen.findByText('온담에 예약을 요청했어요', { selector: '.MuiSnackbarContent-message' })).toBeTruthy()
    expect(assignSessions).toHaveBeenCalledWith(['s1'], 'b', '저녁에 전화해 주세요')
    expect(top()).toContain('온담에서 연락하고 있어요')
  })
  it('그사이 상담이 바뀌어 보내지 못했으면 알리고 새로 불러오게 한다', async () => {
    await open(none)
    fireEvent.click(button('예약 요청하기'))
    fireEvent.click(await screen.findByRole('radio', { name: /마음숲/ }))
    vi.mocked(assignSessions).mockResolvedValue({ assigned: 0, skipped: 1, blocked: [] })
    fireEvent.click(button('마음숲에 요청 보내기'))
    expect(await screen.findByText('그사이 이 상담의 내용이 바뀌었어요. 새로 불러온 뒤 다시 확인해 주세요')).toBeTruthy()
    fireEvent.click(button('새로 불러오기'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(getPurchaseDetail).toHaveBeenCalledTimes(2)
  })
  it('보내지 못한 뒤 다시 읽지도 못하면, 저장됐다고 말하지 않고 다시 읽으면 경고가 내려간다', async () => {
    await open(none)
    fireEvent.click(button('예약 요청하기'))
    fireEvent.click(await screen.findByRole('radio', { name: /마음숲/ }))
    vi.mocked(assignSessions).mockResolvedValue({ assigned: 0, skipped: 1, blocked: [] })
    fireEvent.click(button('마음숲에 요청 보내기'))
    vi.mocked(getPurchaseDetail).mockRejectedValue(new CounselError('generic', null))
    fireEvent.click(await screen.findByRole('button', { name: '새로 불러오기' }))
    expect(await screen.findByText(/^화면을 새로 읽지 못했어요/)).toBeTruthy()
    vi.mocked(getPurchaseDetail).mockResolvedValue(none)
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect(screen.queryByText(/새로 읽지 못했어요/)).toBeNull())
  })
  it('창을 연 채 다른 구매 건으로 옮기면 창이 닫힌다', async () => {
    await open(none)
    fireEvent.click(button('예약 요청하기'))
    await screen.findByRole('dialog')
    act(() => { void go('/admin/counsel/purchases/p2') })
    await waitFor(() => expect(getPurchaseDetail).toHaveBeenCalledWith('p2'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('창을 연 뒤에 다시 읽은 내용이 와도, 창은 연 때의 회차로 보낸다', async () => {
    await open(detail())
    let arrive = (_: PurchaseDetail) => {}
    vi.mocked(getPurchaseDetail).mockReturnValue(new Promise((r) => { arrive = r }))
    fireEvent(document, new Event('visibilitychange'))
    fireEvent.click(button('더 보기'))
    fireEvent.click(await screen.findByRole('menuitem', { name: '상담 취소하기' }))
    await act(async () => arrive(detail({ sessions: [session({ status: 'confirmed', scheduled_at: '2027-01-06T10:00:00Z', version: 4 })] })))
    fireEvent.change(await screen.findByLabelText(/사유/), { target: { value: '고객 사정' } })
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '취소' }))
    await waitFor(() => expect(updateSession).toHaveBeenCalledWith('s1', 3, 'cancel', null, null, null, '고객 사정'))
  })
  it('신청서가 없으면 요청할 수 없고, 사흘이 지나면 독촉하라고 알린다', async () => {
    await open(detail({ ...none, application: null, purchase: { ...none.purchase, paid_at: '2026-12-25T00:00:00Z' } }))
    expect(top()).toContain('구매한 지 4일이 지났어요. 신청서를 독촉해 주세요')
    expect(screen.queryByRole('button', { name: '예약 요청하기' })).toBeNull()
  })
  it('맡기 어렵다고 하면 이유가 보이고 바로 다른 센터에 요청할 수 있다. 그 센터는 맨 아래에 있다', async () => {
    await open(detail({ sessions: [session({ status: 'unable', center_id: 'b' })], events: [ev('status_changed', { to_status: 'unable', to_center: 'b', note: '맡을 상담사가 없어요', actor: 'c2', by_center: true })] }))
    expect(top()).toContain('온담에서 맡기 어렵다고 했어요')
    expect(top()).toContain('이유: 맡을 상담사가 없어요')
    fireEvent.click(button('다른 센터에 요청하기'))
    const dialog = within(await screen.findByRole('dialog'))
    expect(dialog.getAllByRole('radio').map((r) => (r as HTMLInputElement).value)).toEqual(['a', 'b'])
    expect(dialog.getByText('맡기 어렵다고 했어요')).toBeTruthy()
  })
  it('인싸이트가 상담 불가로 바꾼 센터에는 맡기 어렵다고 했다는 표가 붙지 않는다', async () => {
    await open(detail({ sessions: [session({ status: 'unable', center_id: 'b' })], events: [ev('status_changed', { to_status: 'unable', to_center: 'b', note: '고객 사정이에요.' })] }))
    expect(top()).toContain('온담에서 상담하지 못하게 됐어요')
    expect(top()).toContain('고객 사정이에요.연락 기한은')
    fireEvent.click(button('다른 센터에 요청하기'))
    expect(within(await screen.findByRole('dialog')).queryByText('맡기 어렵다고 했어요')).toBeNull()
  })
})

describe('요청한 뒤', () => {
  it('센터가 전화한 횟수와 연락 기한, 센터에 알릴 글이 보인다. 글에는 고객 정보가 없다', async () => {
    await open(detail({ events: [ev('missed_call', { actor: 'c1', by_center: true, at: '2026-12-29T00:20:00Z' }), sent] }))
    expect(top()).toContain('1월 7일(목)까지 연락')
    expect(top()).toContain('1번 전화했는데 안 받으셨어요. 오늘 오전 9시 20분')
    const write = vi.fn(async () => {})
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: write } })
    fireEvent.click(button('알릴 글 복사'))
    await waitFor(() => expect(write).toHaveBeenCalledWith('상담 예약 요청이 1건 왔어요. 1월 7일(목)까지 고객에게 전화해 주세요. http://localhost:3000/center/sessions/s1'))
  })
  it('센터에 남긴 말을 고친다', async () => {
    await open(detail())
    expect(screen.getAllByText('희망일에 맞춰 주세요').length).toBeGreaterThan(0)
    fireEvent.click(button('고치기'))
    const field = await screen.findByLabelText('센터에 남길 말')
    expect(button('남기기').disabled).toBe(true)
    fireEvent.change(field, { target: { value: '주차 안내도 부탁드려요' } })
    fireEvent.click(button('남기기'))
    expect(await screen.findByText('센터에 말을 남겼어요', { selector: '.MuiSnackbarContent-message' })).toBeTruthy()
    expect(setCenterNote).toHaveBeenCalledWith('s1', 'a', '주차 안내도 부탁드려요')
  })
  it('다른 창에 다녀오면 다시 읽고, 창을 열어 둔 동안에는 읽지 않는다', async () => {
    await open(detail())
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect(getPurchaseDetail).toHaveBeenCalledTimes(2))
    fireEvent.click(button('다른 센터로 바꾸기'))
    await screen.findByRole('dialog')
    fireEvent(document, new Event('visibilitychange'))
    expect(getPurchaseDetail).toHaveBeenCalledTimes(2)
  })
  it('그사이 센터가 바뀌어 말을 남기지 못했으면, 새로 불러와 바뀐 센터를 확인하고 적던 글을 그대로 남긴다', async () => {
    await open(detail())
    fireEvent.click(button('고치기'))
    fireEvent.change(await screen.findByLabelText('센터에 남길 말'), { target: { value: '주차 안내도 부탁드려요' } })
    vi.mocked(setCenterNote).mockRejectedValueOnce(new CounselError('VERSION_CONFLICT', null))
    fireEvent.click(button('남기기'))
    expect(await screen.findByText(/^그사이 이 상담의 내용이 바뀌었어요/)).toBeTruthy()
    expect(button('남기기').disabled).toBe(true)
    // 새로 불러오지 못하면 창 안에서 알리고, 다시 누를 수 있다
    vi.mocked(getPurchaseDetail).mockRejectedValueOnce(new CounselError('generic', null))
    fireEvent.click(button('새로 불러오기'))
    expect(await screen.findByText('새로 불러오지 못했어요. 잠시 후 다시 눌러 주세요')).toBeTruthy()
    vi.mocked(getPurchaseDetail).mockResolvedValue(detail({ sessions: [session({ center_id: 'b', version: 4 })], events: [ev('reassigned', { to_center: 'b', to_status: 'requested', note: '보호자에게 먼저 전화해 주세요' }), sent] }))
    fireEvent.click(button('새로 불러오기'))
    expect(await screen.findByText('새로 불러왔어요. 지금 상태를 확인하고 다시 저장해 주세요: 예약 요청, 온담')).toBeTruthy()
    // 다른 담당자가 온담에 먼저 남긴 말을 보여, 모르고 덮지 않게 한다
    expect(within(screen.getByRole('dialog')).getByText(/이미 남긴 말이 있어요[^]*보호자에게 먼저 전화해 주세요/)).toBeTruthy()
    fireEvent.click(button('남기기'))
    await waitFor(() => expect(setCenterNote).toHaveBeenLastCalledWith('s1', 'b', '주차 안내도 부탁드려요'))
  })
  it('저장은 됐는데 다시 읽지 못하면 그 사실을 알린다', async () => {
    await open(detail())
    fireEvent.click(button('고치기'))
    fireEvent.change(await screen.findByLabelText('센터에 남길 말'), { target: { value: '새 말' } })
    vi.mocked(getPurchaseDetail).mockRejectedValue(new CounselError('generic', null))
    fireEvent.click(button('남기기'))
    expect(await screen.findByText('저장은 됐는데 화면을 새로 읽지 못했어요')).toBeTruthy()
  })
})

describe('확정된 상담', () => {
  const booked = (at: string) => detail({
    sessions: [session({ status: 'confirmed', scheduled_at: at, duration_min: 120, method: 'offline' })],
    events: [ev('status_changed', { to_status: 'confirmed', to_scheduled_at: at, to_duration_min: 120, to_method: 'offline', actor: 'c1', by_center: true }), sent],
  })
  it('센터가 정한 일정과 다섯 단계, 누가 했는지 적힌 기록이 보인다', async () => {
    await open(booked('2027-01-06T10:00:00Z'))
    expect(top()).toContain('1월 6일(수) 오후 7시~9시 (2시간)')
    expect(top()).toContain('대면, 마음숲에서 고객과 전화로 정했어요')
    expect(screen.queryByRole('button', { name: '상담 완료' })).toBeNull()
    expect(document.querySelector('[aria-current="step"]')!.textContent).toContain('상담')
    expect(screen.getByText('센터가 예약을 확정했어요(1월 6일(수) 오후 7시~9시 (2시간), 대면)')).toBeTruthy()
    fireEvent.click(button('더 보기'))
    expect(screen.getAllByRole('menuitem').map((x) => x.textContent)).toHaveLength(3)
  })
  const change = async () => {
    fireEvent.click(button('예약 변경'))
    const dialog = within(await screen.findByRole('dialog'))
    fireEvent.change(dialog.getByLabelText(/사유/), { target: { value: '고객 사정' } })
    vi.mocked(updateSession).mockRejectedValueOnce(new CounselError('VERSION_CONFLICT', null))
    fireEvent.click(dialog.getByRole('button', { name: '예약 변경' }))
    await dialog.findByText(/^그사이 이 상담의 내용이 바뀌었어요/)
    return dialog
  }
  it('그사이 센터가 일정을 바꿨으면, 새로 불러와도 적던 사유가 남고 손대지 않은 일시는 새 일정을 따른다', async () => {
    await open(booked('2027-01-06T10:00:00Z'))
    const dialog = await change()
    expect(dialog.getByRole<HTMLButtonElement>('button', { name: '예약 변경' }).disabled).toBe(true)
    const next = booked('2027-01-08T10:00:00Z')
    vi.mocked(getPurchaseDetail).mockResolvedValue({ ...next, sessions: [{ ...next.sessions[0], version: 4 }] })
    fireEvent.click(dialog.getByRole('button', { name: '새로 불러오기' }))
    expect(plain((await dialog.findByText(/^새로 불러왔어요/)))).toContain('예약 확정, 마음숲, 1월 8일(금) 오후 7시~9시 (2시간), 대면')
    expect(dialog.getByLabelText<HTMLInputElement>('예약 일시').value).toBe('2027-01-08T19:00')
    fireEvent.click(dialog.getByRole('button', { name: '예약 변경' }))
    await waitFor(() => expect(updateSession).toHaveBeenLastCalledWith('s1', 4, 'reschedule', '2027-01-08T19:00:00+09:00', 120, 'offline', '고객 사정'))
  })
  it('새로 불러오는 사이에 고친 일시는 새 일정으로 되돌리지 않는다', async () => {
    await open(booked('2027-01-06T10:00:00Z'))
    const dialog = await change()
    let arrive = (_: PurchaseDetail) => {}
    vi.mocked(getPurchaseDetail).mockReturnValue(new Promise((r) => { arrive = r }))
    fireEvent.click(dialog.getByRole('button', { name: '새로 불러오기' }))
    fireEvent.change(dialog.getByLabelText('예약 일시'), { target: { value: '2027-01-10T15:00' } })
    await act(async () => arrive(booked('2027-01-08T10:00:00Z')))
    expect(await dialog.findByText(/^새로 불러왔어요/)).toBeTruthy()
    expect(dialog.getByLabelText<HTMLInputElement>('예약 일시').value).toBe('2027-01-10T15:00')
  })
  it('새로 불러왔더니 할 수 없는 일이 됐으면 저장을 막고, 적은 글은 남겨 둔다', async () => {
    await open(booked('2027-01-06T10:00:00Z'))
    const dialog = await change()
    vi.mocked(getPurchaseDetail).mockResolvedValue(detail({ sessions: [session({ status: 'cancelled', version: 4 })] }))
    fireEvent.click(dialog.getByRole('button', { name: '새로 불러오기' }))
    expect(await dialog.findByText(/^새로 불러왔는데, 이제는 할 수 없는 일이에요/)).toBeTruthy()
    expect(dialog.getByRole<HTMLButtonElement>('button', { name: '예약 변경' }).disabled).toBe(true)
    expect(dialog.getByLabelText<HTMLTextAreaElement>(/사유/).value).toBe('고객 사정')
  })
  it('센터가 정한 일정을 열면 본 것으로 남기고, 이미 봤거나 인싸이트가 정한 것이면 남기지 않는다', async () => {
    const d = booked('2027-01-06T10:00:00Z')
    await open(d)
    await waitFor(() => expect(markSessionSeen).toHaveBeenCalledWith('s1', d.events[0].id))
    expect(markSessionSeen).toHaveBeenCalledTimes(1)
    cleanup()
    vi.mocked(markSessionSeen).mockClear()
    await open({ ...d, sessions: [{ ...d.sessions[0], seen: d.events[0].id }] })
    cleanup()
    await open({ ...d, events: d.events.map((e) => ({ ...e, by_center: false })) })
    expect(markSessionSeen).not.toHaveBeenCalled()
  })
  it('뒤에 열어 둔 탭은 본 것으로 남기지 않고, 화면이 보일 때 남긴다', async () => {
    const seen = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    const d = booked('2027-01-06T10:00:00Z')
    await open(d)
    expect(top()).toContain('1월 6일')
    expect(markSessionSeen).not.toHaveBeenCalled()
    seen.mockRestore()
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect(markSessionSeen).toHaveBeenCalledWith('s1', d.events[0].id))
  })
  it('회차가 여럿이면 주소에 적힌 회차를, 없으면 새로 확정된 회차를 먼저 보인다', async () => {
    const d = booked('2027-01-06T10:00:00Z')
    const two = { ...d, sessions: [session({ id: 's0', seq: 1 }), { ...d.sessions[0], seq: 2 }], events: [...d.events, { ...sent, session_id: 's0' }] }
    await open(two)
    expect(top()).toContain('1월 6일')
    cleanup()
    await open(two, ALL, '?session=s0')
    expect(top()).not.toContain('1월 6일')
  })
  it('보고 있는 회차를 주소에 적고, 주소의 회차가 바뀌면 따라간다', async () => {
    const d = booked('2027-01-06T10:00:00Z')
    await open({ ...d, sessions: [session({ id: 's0', seq: 1 }), { ...d.sessions[0], seq: 2 }], events: [...d.events, { ...sent, session_id: 's0' }] }, ALL, '?session=s0')
    expect(top()).not.toContain('1월 6일')
    act(() => { go('/admin/counsel/purchases/p1?session=s1') })
    expect(top()).toContain('1월 6일')
    fireEvent.click(button('1회차 예약 요청'))
    expect(top()).not.toContain('1월 6일')
    expect(at.search).toBe('?session=s0')
  })
  it('취소 요청이 들어왔거나 취소된 주문에 상담이 남아 있으면 맨 위에 알린다', async () => {
    const naver = (product_order_status: string, claim_status: string | null) => ({ product_order_status, claim_status, needs_review: false }) as PurchaseDetail['naver']
    await open(detail({ naver: naver('PAYED', 'CANCEL_REQUEST') }))
    expect(screen.getByText('네이버 스마트스토어에서 요청 내용을 먼저 확인해 주세요').parentElement!.textContent).toContain('취소 요청')
    cleanup()
    // 센터를 정하지 않은 회차면 요청 단추가 상담 취소 단추로 바뀐다
    await open(detail({ naver: naver('CANCELED', null), sessions: [session({ status: 'unable' })] }))
    expect(top()).toContain('주문 취소상담도 취소해 주세요')
    expect(screen.queryByRole('button', { name: '다른 센터에 요청하기' })).toBeNull()
    fireEvent.click(button('상담 취소하기'))
    expect(await screen.findByRole('dialog')).toBeTruthy()
    cleanup()
    // 이미 확정된 회차면 일정은 그대로 보이고 위에서 알린다
    const kept = booked('2027-01-06T10:00:00Z')
    await open({ ...kept, naver: naver('CANCELED', null) })
    expect(top()).toContain('1월 6일')
    expect(screen.getByText('아직 끝나지 않은 상담이 있어요. 상담도 취소해 주세요')).toBeTruthy()
    expect(button('상담 취소하기')).toBeTruthy()
    cleanup()
    await open(detail({ naver: naver('CANCELED', null), sessions: [session({ status: 'cancelled' })] }))
    expect(screen.queryByText(/상담도 취소해 주세요/)).toBeNull()
  })
  it('겹쳐 읽으면 앞선 읽기가 늦게 실패해도 예전 화면이라고 하지 않는다', async () => {
    await open(booked('2027-01-06T10:00:00Z'))
    let fail!: (e: Error) => void
    vi.mocked(getPurchaseDetail).mockImplementationOnce(() => new Promise((_, no) => { fail = no }))
    fireEvent(document, new Event('visibilitychange'))
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect(getPurchaseDetail).toHaveBeenCalledTimes(3))
    await act(async () => { fail(new CounselError('generic', null)) })
    expect(screen.queryByText(/새로 읽지 못했어요/)).toBeNull()
  })
  it('상담일이 지나면 상담 완료를 바로 누를 수 있다', async () => {
    await open(booked('2026-12-28T10:00:00Z'))
    expect(top()).toContain('상담 시간이 지났어요')
    fireEvent.click(button('상담 완료'))
    vi.mocked(updateSession).mockResolvedValue(4)
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /상담 완료|저장/ }))
    await waitFor(() => expect(updateSession).toHaveBeenCalledWith('s1', 3, 'complete', null, null, null, ''))
  })
  it('회차가 여럿이면 다시 요청해야 하는 회차부터 보이고, 다른 회차를 골라 볼 수 있다', async () => {
    const two = booked('2027-01-06T10:00:00Z')
    await open({ ...two, sessions: [...two.sessions, session({ id: 's2', seq: 2, status: 'unable' })], events: [...two.events, ev('status_changed', { session_id: 's2', to_status: 'unable', note: '빈자리가 없어요', by_center: true })] })
    expect(top()).toContain('이유: 빈자리가 없어요')
    fireEvent.click(button('1회차 예약 확정'))
    expect(top()).toContain('1월 6일(수) 오후 7시~9시 (2시간)')
  })
  it('저절로 골라진 회차에서 요청을 보내도 그 회차가 그대로 보이고, 키보드 초점은 큰 칸으로 간다', async () => {
    const two = booked('2027-01-06T10:00:00Z')
    const second = (over: Partial<SessionDetail>) => ({ ...two, sessions: [...two.sessions, session({ id: 's2', seq: 2, ...over })] })
    await open(second({ status: 'unable' }))
    fireEvent.click(button('다른 센터에 요청하기'))
    fireEvent.click(await screen.findByRole('radio', { name: /온담/ }))
    vi.mocked(assignSessions).mockResolvedValue({ assigned: 1, skipped: 0, blocked: [] })
    vi.mocked(getPurchaseDetail).mockResolvedValue(second({ status: 'requested', center_id: 'b' }))
    fireEvent.click(button('온담에 요청 보내기'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(top()).toContain('온담에서 연락하고 있어요')
    expect(button('알릴 글 복사')).toBeTruthy()
    expect(document.activeElement).toBe(document.querySelector('[data-region="status"]'))
  })
  it('기록에 어디서 들어온 건인지와, 해가 다르면 연도가 나온다', async () => {
    const came = (note: string | null, at = '2026-12-28T00:00:00Z') => ev('imported', { note, at, actor: null })
    await open(detail({ events: [came(null, '2025-12-20T01:00:00Z'), came('네이버 주문'), came('서랍 신청서')] }))
    for (const line of ['구글시트에서 가져왔어요', '네이버 주문이 들어왔어요', '고객이 신청서를 냈어요']) expect(screen.getByText(line)).toBeTruthy()
    expect(screen.getByText(/^2025년 12월 20일\(토\) 오전 10시/)).toBeTruthy()
  })
  it('이름이 같은 시간대를 둘 고르면 한 칸에 모두 보인다', async () => {
    const cell = (hours: string) => ({ day: '평일', slot: '오후', hours })
    render(<WishGrid cells={[cell('12~15시'), cell('15~18시')] as Parameters<typeof WishGrid>[0]['cells']} />)
    expect(screen.getByRole('cell', { name: '12~15시, 15~18시' })).toBeTruthy()
  })
  it('권한이 없으면 바꾸는 단추가 없다', async () => {
    await open(booked('2026-12-28T10:00:00Z'), [])
    for (const name of ['상담 완료', '예약 변경', '더 보기', '고치기']) expect(screen.queryByRole('button', { name })).toBeNull()
  })
})
