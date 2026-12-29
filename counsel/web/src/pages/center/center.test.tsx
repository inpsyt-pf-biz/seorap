import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { CounselError } from '@counsel-core/errors.ts'
import App from '../../App'
import { confirmCenterSession, getCenterHome, getCenterSession, type CenterDetail, type CenterHome, type CenterRequestDetail } from '../../lib/api'
import { SessionContext, type MyContext, type SessionState } from '../../shell/session'

vi.mock('../../lib/api', async () => ({
  ...Object.fromEntries(Object.entries(await vi.importActual<Record<string, unknown>>('../../lib/api')).map(([k, v]) => [k, typeof v === 'function' ? vi.fn(async () => []) : v])),
  getCenterHome: vi.fn(), getCenterSession: vi.fn(), confirmCenterSession: vi.fn(),
}))
vi.mock('../../lib/supabase', () => ({ supabase: {} }))

const NOW = new Date('2026-12-29T10:00:00+09:00')
const request = {
  id: 'r1', seq: 1, seq_count: 1, status: 'requested' as const, first_contact: true, client_name: '김서연', scheduled_at: null, method: null,
  client_phone: '010-0000-2841', guardian_name: null, guardian_phone: null, submitted_at: '2026-12-28T21:14:00+09:00', product_name: 'STS 커플 기질검사',
  preferred_schedule: '평일 저녁', preferred_method: '대면', note: '주차가 되는지 물어보셨어요',
}
const booked = { id: 'b1', seq: 1, seq_count: 1, status: 'confirmed' as const, client_name: '박지호', scheduled_at: '2027-01-06T15:00:00+09:00', method: 'offline', tests_total: 2, tests_left: 1 }
const home = (over: Partial<CenterHome> = {}): CenterHome => ({
  center: { name: '마음숲 상담센터', phone: '02-0000-0001', address: '서울 가상구 1', operating_hours: '평일 10:00~19:00' }, hq_phone: '02-0000-0100', sessions: [request, booked], ...over,
})
const detail: CenterRequestDetail = { ...request, version: 2, client_birth: '1994-03-11', tests_pending: true, tests_locked: true, events: [], availability: null }
// 서랍 신청서에서 평일 저녁과 토요일 오전, 희망일 1월 6일(수)을 고른 고객
const wished: CenterRequestDetail = {
  ...detail, preferred_schedule: '평일 저녁, 토요일 오전 / 희망일: 1월 6일(수) / 대면 / 연락: 평일 저녁',
  availability: { cells: [{ day: '평일', slot: '저녁', hours: '18~21시' }, { day: '토요일', slot: '오전', hours: '9~12시' }], start_date: null, wish_date: '2027-01-06' },
}
const confirmed: CenterDetail = {
  ...request, status: 'confirmed', version: 3, client_birth: null, tests_pending: true, tests_locked: false, scheduled_at: '2027-01-06T19:00:00+09:00', method: 'offline', reason: '진로가 고민이에요', expectation: null, counsel_field: null, together: '연애 2년', tests: [],
  events: [{ id: 2, at: '2026-12-29T01:00:00Z', kind: 'status_changed', to_status: 'confirmed', to_scheduled_at: '2027-01-06T19:00:00+09:00', by_center: true }],
}

const ctx = (hq: boolean): MyContext => ({
  user_id: 'u', display_name: '시험', caps: hq ? ['session.assign'] : ['session.book'],
  membership: { center_id: 'c', center_name: hq ? '인싸이트' : '마음숲 상담센터', is_headquarters: hq, role: hq ? 'hq_manager' : 'center_scheduler' },
})
const Address = () => { const at = useLocation(); return <output>{at.pathname + at.search}</output> }
const app = (path: string, state: SessionState) => (
  <SessionContext value={{ state, signIn: async () => true, signOut: async () => {} }}><MemoryRouter initialEntries={[path]}><App /><Address /></MemoryRouter></SessionContext>
)
const ready = (hq: boolean): SessionState => ({ status: 'ready', ctx: ctx(hq) })
const open = (path: string, state: SessionState = ready(false)) => render(app(path, state))
const address = () => document.querySelector('output')!.textContent
const comeBack = () => fireEvent(document, new Event('visibilitychange'))

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, shouldAdvanceTime: true, toFake: ['Date'] })
  vi.stubGlobal('scrollTo', () => {})
  vi.mocked(getCenterHome).mockResolvedValue(home())
  vi.mocked(getCenterSession).mockResolvedValue(detail)
  vi.mocked(confirmCenterSession).mockResolvedValue(3)
})
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals() })

const cell = (name: string) => screen.getByRole('button', { name })
// 확인 창은 잡힌 상담을 새로 읽은 뒤에 확정할 수 있다
async function submit() {
  const b = await screen.findByRole<HTMLButtonElement>('button', { name: '확정하고 공유하기' })
  await waitFor(() => expect(b.disabled).toBe(false))
  fireEvent.click(b)
}
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name })
async function pickSeven() {
  await screen.findByText('정한 시간을 눌러 주세요')
  fireEvent.click(button('다음 주'))
  fireEvent.click(cell('1월 6일(수) 오후 7시'))
}

describe('들어가는 길', () => {
  it('센터 계정은 할 일로 가고, 인싸이트 화면 주소를 열어도 센터 화면으로 돌아온다', async () => {
    open('/admin/counsel/purchases')
    expect(await screen.findByRole('heading', { name: '할 일' })).toBeTruthy()
    expect(screen.getByText('인싸이트 02-0000-0100', { selector: 'nav *' })).toBeTruthy()
    expect(screen.queryByText('협력센터 관리')).toBeNull()
  })
  it('인싸이트 계정은 센터 화면을 열 수 없다', () => {
    open('/center', { status: 'ready', ctx: ctx(true) })
    expect(getCenterHome).not.toHaveBeenCalled()
  })
  it('소속이 없으면 안내만 본다', () => {
    open('/center', { status: 'ready', ctx: { ...ctx(false), membership: null, caps: [] } })
    expect(getCenterHome).not.toHaveBeenCalled()
  })
  it('로그인하지 않았으면 로그인 화면이 나온다', () => {
    open('/center/sessions/r1', { status: 'signedOut' })
    expect(screen.getByRole('button', { name: '로그인' })).toBeTruthy()
  })
  it('로그인하면 열려던 주소로 거르기 값까지 그대로 돌아간다', () => {
    const { rerender } = open('/admin/counsel/purchases?stage=__todo__', { status: 'signedOut' })
    expect(address()).toBe('/login')
    rerender(app('/', ready(true)))
    expect(address()).toBe('/admin/counsel/purchases?stage=__todo__')
  })
  it('로그아웃을 눌러 나갔으면 다음 사람은 보던 상담이 아니라 첫 화면에서 시작한다', async () => {
    const { rerender } = open('/center/sessions/r1')
    await screen.findByText('시간을 골라 주세요')
    rerender(app('/', { status: 'signedOut', byUser: true }))
    expect(address()).toBe('/login')
    rerender(app('/', ready(false)))
    expect(address()).toBe('/center')
  })
  it('비밀번호는 맞는데 내 정보를 읽지 못했으면 로그인 화면에서 알린다', () => {
    open('/login', { status: 'error' })
    expect(screen.getByText('잠시 문제가 생겼어요. 잠시 후 다시 시도해 주세요')).toBeTruthy()
  })
})

describe('할 일', () => {
  it('전화할 고객과 다가오는 상담을 나눠 보인다. 지난 상담은 뺀다', async () => {
    vi.mocked(getCenterHome).mockResolvedValue(home({ sessions: [request, booked, { ...booked, id: 'old', client_name: '지난고객', scheduled_at: '2026-12-28T15:00:00+09:00' }] }))
    open('/center')
    expect(await screen.findByText('12월 29일(화), 전화할 고객이 1명 있어요')).toBeTruthy()
    expect(screen.getByText('주차가 되는지 물어보셨어요')).toBeTruthy()
    expect(screen.getByText('1월 6일(수) 오후 3시')).toBeTruthy()
    expect(screen.getByText('박지호, 대면 · 검사 2개 중 1개 남았어요')).toBeTruthy()
    expect(screen.queryByText(/지난고객/)).toBeNull()
  })
  it('언제까지 연락해야 하는지와 희망일을 보이고, 기한이 지났으면 지났다고 알린다. 다음 회차는 신청한 날을 보인다', async () => {
    const late = { ...request, id: 'r2', client_name: '늦은고객', submitted_at: '2026-12-10T10:00:00+09:00' }
    vi.mocked(getCenterHome).mockResolvedValue(home({ sessions: [{ ...request, preferred_schedule: wished.preferred_schedule }, late, { ...late, id: 'r3', client_name: '두번째', seq: 2, seq_count: 2, first_contact: false }] }))
    open('/center')
    const card = (name: string) => within(screen.getByRole('heading', { name }).closest('li')!)
    await screen.findByText('늦은고객')
    for (const text of ['1월 7일(목)까지 연락', '1월 6일(수)', '평일 저녁, 토요일 오전']) expect(card('김서연').getByText(text)).toBeTruthy()
    expect(card('늦은고객').getByText('연락 기한이 지났어요')).toBeTruthy()
    expect(card('두번째').getByText('12월 10일(목) 신청')).toBeTruthy()
  })
  it('요청이 없으면 빈 화면 문구를 보인다', async () => {
    vi.mocked(getCenterHome).mockResolvedValue(home({ sessions: [], hq_phone: null }))
    open('/center')
    expect(await screen.findByText('인싸이트가 예약을 요청하면 여기에 나와요')).toBeTruthy()
    expect(screen.queryByText('고객에게 전화해 일정을 잡아 주세요')).toBeNull()
    expect(screen.queryByText('막히는 것이 있으면')).toBeNull()
  })
  it('인싸이트가 취소한 상담은 그날까지 취소됐다고 보인다. 일시를 정하기 전에 취소된 건은 뺀다', async () => {
    const gone = { id: 'x', seq: 1, seq_count: 1, status: 'cancelled' as const, client_name: '최하은', scheduled_at: '2027-01-07T15:00:00+09:00', method: 'offline' }
    vi.mocked(getCenterHome).mockResolvedValue(home({ sessions: [booked, gone, { ...gone, id: 'y', client_name: '요청취소', scheduled_at: null }, { ...gone, id: 'z', client_name: '지난취소', scheduled_at: '2026-12-28T15:00:00+09:00' }] }))
    open('/center')
    const row = within((await screen.findByText('1월 7일(목) 오후 3시')).closest('li')!)
    expect(row.getByText('취소됐어요')).toBeTruthy()
    expect(row.getByText('최하은, 대면')).toBeTruthy()
    expect(screen.getAllByText('취소됐어요')).toHaveLength(1)
    expect(screen.queryByText(/요청취소|지난취소/)).toBeNull()
  })
  it('한 고객의 상담이 두 번이어도 전화할 고객은 한 명으로 센다', async () => {
    vi.mocked(getCenterHome).mockResolvedValue(home({ sessions: [{ ...request, seq_count: 2 }, { ...request, id: 'r2', seq: 2, seq_count: 2 }] }))
    open('/center')
    expect(await screen.findByText('12월 29일(화), 전화할 고객이 1명 있어요')).toBeTruthy()
    expect(screen.getAllByRole('link', { name: '일정 잡기' })).toHaveLength(2)
  })
  it('전화하기 편한 때를 따로 보이고, 보호자 번호가 따로 있으면 그 번호도 바로 쓸 수 있다', async () => {
    vi.mocked(getCenterHome).mockResolvedValue(home({ sessions: [{ ...request, preferred_schedule: '평일 저녁 / 상관없음 / 연락: 평일 오전', preferred_method: '상관없음', guardian_name: '김보호', guardian_phone: '010-0000-2842' }] }))
    open('/center')
    const card = within((await screen.findByText('김서연')).closest('li')!)
    for (const text of ['평일 오전', '평일 저녁', 'STS 커플 기질검사, 대면과 비대면 모두 괜찮아요']) expect(card.getByText(text)).toBeTruthy()
    expect(card.getByRole('button', { name: '010-0000-2841 번호 복사' })).toBeTruthy()
    expect(card.getByRole('button', { name: '010-0000-2842 번호 복사' })).toBeTruthy()
  })
})

describe('시간 정하기', () => {
  it('시간을 고르기 전에는 확정할 수 없고, 고르면 말할 내용을 보고 확정한다', async () => {
    open('/center/sessions/r1')
    await screen.findByText('시간을 골라 주세요')
    expect(button('확정하기').disabled).toBe(true)
    expect(screen.getByText('신청한 이유와 상담 주제는 예약이 확정되면 보여요')).toBeTruthy()
    await pickSeven()
    expect(screen.getByText('1월 6일(수) 오후 7시, 대면')).toBeTruthy()
    fireEvent.click(button('확정하기'))
    const dialog = within(await screen.findByRole('dialog'))
    for (const text of ['검사는 1월 3일(일)까지 마쳐 주세요', '날짜를 바꾸려면 1월 5일(화) 오후 4시까지 센터로 전화해 주세요', '저희 센터 주소는 서울 가상구 1입니다']) expect(dialog.getByText(text)).toBeTruthy()
    vi.mocked(getCenterSession).mockResolvedValue(confirmed)
    await submit()
    expect(await screen.findByText('예약을 확정했어요. 인싸이트에도 바로 공유됐어요')).toBeTruthy()
    expect(confirmCenterSession).toHaveBeenCalledWith('r1', 2, '2027-01-06T19:00:00+09:00', 'offline')
    expect(screen.getByText('대면, 인싸이트에 공유했어요')).toBeTruthy()
    expect(screen.getByText('진로가 고민이에요')).toBeTruthy()
    expect(screen.getByText('연애 2년')).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: '김서연' }))
    expect(screen.getByText('서울 가상구 1')).toBeTruthy()
    expect(screen.getByText('1월 5일(화) 오후 4시까지')).toBeTruthy()
  })
  it('확정은 됐는데 다시 읽기가 실패하면, 확정된 것을 알리고 새로 불러오게 한다', async () => {
    open('/center/sessions/0b8f1c2e-0000-4000-8000-000000000001')
    await pickSeven()
    fireEvent.click(button('확정하기'))
    vi.mocked(getCenterSession).mockRejectedValueOnce(new Error('network')).mockResolvedValue(confirmed)
    await submit()
    expect(await screen.findByText('예약은 확정됐어요. 내용을 불러오지 못했으니 새로 불러와 주세요')).toBeTruthy()
    fireEvent.click(button('새로 불러오기'))
    expect(await screen.findByText('예약을 확정했어요. 인싸이트에도 바로 공유됐어요')).toBeTruthy()
    expect(confirmCenterSession).toHaveBeenCalledTimes(1)
  })
  it('검사가 이미 열려 있으면 시작할 수 있다고 말하지 않고, 다 마쳤으면 검사 이야기를 하지 않는다', async () => {
    vi.mocked(getCenterSession).mockResolvedValue({ ...detail, tests_locked: false } as CenterDetail)
    const { unmount } = open('/center/sessions/r1')
    await pickSeven()
    fireEvent.click(button('확정하기'))
    expect(await screen.findByText('검사는 1월 3일(일)까지 마쳐 주세요')).toBeTruthy()
    expect(screen.queryByText('고객이 검사를 시작할 수 있어요')).toBeNull()
    unmount()
    vi.mocked(getCenterSession).mockResolvedValue({ ...detail, client_name: null, tests_locked: false, tests_pending: false } as CenterDetail)
    open('/center/sessions/r1')
    await pickSeven()
    fireEvent.click(button('확정하기'))
    expect(await screen.findByRole('dialog', { name: '이 일정으로 확정할까요?' })).toBeTruthy()
    expect(screen.queryByText(/검사는/)).toBeNull()
  })
  it('희망 방식이 분명하지 않으면 방식도 골라야 확정할 수 있다. 비대면이면 주소를 말하지 않는다', async () => {
    vi.mocked(getCenterSession).mockResolvedValue({ ...detail, preferred_method: '상관없음' } as CenterDetail)
    open('/center/sessions/r1')
    await pickSeven()
    expect(button('확정하기').disabled).toBe(true)
    fireEvent.click(button('비대면'))
    fireEvent.click(button('확정하기'))
    expect(within(await screen.findByRole('dialog')).queryByText(/센터 주소/)).toBeNull()
  })
  it('희망한 날이 든 주부터 열리고, 고객이 가능한 때가 칠해져 있다. 그 시간을 고르면 다시 묻지 않는다', async () => {
    vi.mocked(getCenterSession).mockResolvedValue(wished)
    open('/center/sessions/r1')
    expect(await screen.findByText('1월 4일~10일')).toBeTruthy()
    for (const text of ['1월 7일(목)까지 연락해 주세요', '희망일', '고객이 가능한 때', '평일 저녁, 토요일 오전']) expect(screen.getByText(text)).toBeTruthy()
    // 평일 닷새 저녁 여섯 칸씩, 토요일 오전 여섯 칸
    expect(screen.getAllByRole('button', { name: /고객이 가능한 때$/ })).toHaveLength(36)
    fireEvent.click(cell('1월 6일(수) 오후 7시, 고객이 가능한 때'))
    expect(screen.getByText('고객이 희망한 날이고, 가능하다고 한 시간이에요')).toBeTruthy()
    fireEvent.click(button('확정하기'))
    expect(within(await screen.findByRole('dialog')).queryByText(/맞나요/)).toBeNull()
  })
  it('다음 회차 요청에는 첫 상담으로 고른 희망일을 보이지 않고, 가능한 때만 칠한다', async () => {
    vi.mocked(getCenterSession).mockResolvedValue({ ...wished, seq: 2, seq_count: 2, first_contact: false })
    open('/center/sessions/r1')
    expect(await screen.findByText('12월 28일~1월 3일')).toBeTruthy()
    fireEvent.click(button('다음 주'))
    expect(screen.queryByText(/희망/)).toBeNull()
    fireEvent.click(cell('1월 6일(수) 오후 7시, 고객이 가능한 때'))
    expect(screen.getByText('고객이 가능하다고 한 시간이에요')).toBeTruthy()
  })
  it('칠해지지 않은 시간이나 이미 잡힌 상담과 겹치는 시간이면 확정하기 전에 다시 묻고, 그래도 확정할 수 있다', async () => {
    vi.mocked(getCenterSession).mockResolvedValue(wished)
    open('/center/sessions/r1')
    await screen.findByText('1월 4일~10일')
    fireEvent.click(cell('1월 6일(수) 오후 3시, 박지호 님 상담이 있어요'))
    expect(screen.getByText('고객이 희망한 날이지만, 가능하다고 한 시간은 아니에요')).toBeTruthy()
    // 다른 주를 보고 있어도 고른 날의 상담과 견준다
    fireEvent.click(button('다음 주'))
    fireEvent.click(button('확정하기'))
    const dialog = within(await screen.findByRole('dialog'))
    for (const text of ['이 시간에 박지호 님 상담이 이미 있어요.', '고객이 가능하다고 한 때와도 달라요. 통화에서 정한 시간이 맞나요?']) expect(dialog.getByText(text)).toBeTruthy()
    expect(screen.getByRole('dialog').getAttribute('aria-describedby')).toBe(dialog.getByText(/박지호/).parentElement!.id)
    await submit()
    await waitFor(() => expect(confirmCenterSession).toHaveBeenCalledWith('r1', 2, '2027-01-06T15:00:00+09:00', 'offline'))
  })
  it('화면을 띄워 둔 사이 다른 직원이 확정한 상담과 겹치면, 확인 창을 열 때 새로 읽어 알린다', async () => {
    open('/center/sessions/r1')
    await pickSeven()
    vi.mocked(getCenterHome).mockResolvedValue(home({ sessions: [request, booked, { ...booked, id: 'b2', client_name: '방금고객', scheduled_at: '2027-01-06T19:00:00+09:00' }] }))
    fireEvent.click(button('확정하기'))
    expect(button('확정하고 공유하기').disabled).toBe(true)
    expect(await screen.findByText('이 시간에 방금고객 님 상담이 이미 있어요.')).toBeTruthy()
    await submit()
    await waitFor(() => expect(confirmCenterSession).toHaveBeenCalledTimes(1))
  })
  it('목록을 새로 읽지 못해도 확정을 막지 않는다', async () => {
    open('/center/sessions/r1')
    await pickSeven()
    vi.mocked(getCenterHome).mockRejectedValue(new Error('network'))
    fireEvent.click(button('확정하기'))
    await submit()
    await waitFor(() => expect(confirmCenterSession).toHaveBeenCalledTimes(1))
  })
  it('목록을 새로 읽는 일이 오래 걸려도 확정을 막지 않는다', async () => {
    vi.mocked(getCenterHome).mockResolvedValueOnce(home()).mockReturnValue(new Promise(() => {}))
    open('/center/sessions/r1')
    await pickSeven()
    fireEvent.click(button('확정하기'))
    await waitFor(() => expect(button('확정하고 공유하기').disabled).toBe(false), { timeout: 4000 })
  }, 10_000)
  it('확정한 뒤 목록이 상세보다 먼저 새로 읽혀도, 방금 확정한 상담과 겹친다고 하지 않는다', async () => {
    open('/center/sessions/r1')
    await pickSeven()
    fireEvent.click(button('확정하기'))
    await screen.findByRole('dialog')
    let arrive = (_: CenterDetail) => {}
    vi.mocked(getCenterSession).mockReturnValue(new Promise((r) => { arrive = r }))
    vi.mocked(getCenterHome).mockResolvedValue(home({ sessions: [{ ...booked, id: 'r1', client_name: '김서연', scheduled_at: '2027-01-06T19:00:00+09:00' }] }))
    const before = vi.mocked(getCenterHome).mock.calls.length
    await submit()
    await waitFor(() => expect(vi.mocked(getCenterHome).mock.calls.length).toBeGreaterThan(before))
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByText(/이미 있어요/)).toBeNull()
    arrive(confirmed)
    expect(await screen.findByText('예약을 확정했어요. 인싸이트에도 바로 공유됐어요')).toBeTruthy()
  })
  it('가능한 때를 글로만 받은 신청서는 칠하지 않고 글을 보이며, 고객의 답과 견주지 않는다', async () => {
    open('/center/sessions/r1')
    await pickSeven()
    expect(screen.getByText('평일 저녁')).toBeTruthy()
    expect(screen.queryByText('고객이 가능한 때')).toBeNull()
    expect(screen.getByText('고객과 정한 시간이 맞으면 확정해 주세요')).toBeTruthy()
    fireEvent.click(button('확정하기'))
    expect(within(await screen.findByRole('dialog')).queryByText(/맞나요/)).toBeNull()
  })
  it('지난 시각은 고를 수 없고, 이미 잡힌 상담은 누구 상담인지 읽어 준다. 겹쳐도 고를 수 있다', async () => {
    open('/center/sessions/r1')
    await screen.findByText('정한 시간을 눌러 주세요')
    expect(button('12월 29일(화) 오전 10시').disabled).toBe(true)
    expect(button('12월 29일(화) 오전 10시 30분').disabled).toBe(false)
    expect(button('이전 주').disabled).toBe(true)
    fireEvent.click(button('다음 주'))
    fireEvent.click(cell('1월 6일(수) 오후 3시 30분, 박지호 님 상담이 있어요'))
    expect(screen.getByText('1월 6일(수) 오후 3시 30분, 대면')).toBeTruthy()
  })
  it('방향키로 칸을 옮기고, 일요일에서 더 가면 다음 주로 넘어간다', async () => {
    open('/center/sessions/r1')
    await screen.findByText('정한 시간을 눌러 주세요')
    const sunday = cell('1월 3일(일) 오전 9시')
    sunday.focus()
    fireEvent.keyDown(sunday, { key: 'ArrowDown' })
    expect(document.activeElement?.getAttribute('aria-label')).toBe('1월 3일(일) 오전 9시 30분')
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' })
    await waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('1월 4일(월) 오전 9시 30분'))
  })
  it('옮겨 간 주의 시간표에 그 시각이 없으면 고를 수 있는 첫 칸으로 간다', async () => {
    vi.mocked(getCenterHome).mockResolvedValue(home({ sessions: [request, { ...booked, scheduled_at: '2027-01-02T07:00:00+09:00' }] }))
    open('/center/sessions/r1')
    await screen.findByText('정한 시간을 눌러 주세요')
    const early = cell('1월 3일(일) 오전 8시')
    early.focus()
    fireEvent.keyDown(early, { key: 'ArrowRight' })
    await waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('1월 4일(월) 오전 9시'))
  })
  it('창을 보다 돌아오면 다시 읽되 고르던 시간은 그대로 두고, 읽기가 실패해도 보던 화면을 지키며, 다른 센터로 넘어갔으면 알린다', async () => {
    open('/center/sessions/r1')
    await pickSeven()
    vi.mocked(getCenterSession).mockResolvedValue({ ...detail, version: 5, note: '새로 남긴 말' } as CenterDetail)
    comeBack()
    expect(await screen.findByText('새로 남긴 말')).toBeTruthy()
    expect(screen.getByText('1월 6일(수) 오후 7시, 대면')).toBeTruthy()
    vi.mocked(getCenterSession).mockRejectedValue(new Error('network'))
    comeBack()
    await waitFor(() => expect(getCenterSession).toHaveBeenCalledTimes(3))
    expect(screen.getByText('1월 6일(수) 오후 7시, 대면')).toBeTruthy()
    vi.mocked(getCenterSession).mockRejectedValue(new CounselError('NOT_FOUND'))
    comeBack()
    expect(await screen.findByText(/상담을 찾을 수 없어요/)).toBeTruthy()
  })
  it('그사이 인싸이트가 바꾼 건이면 확정하지 않고 새로 불러오게 한다', async () => {
    vi.mocked(confirmCenterSession).mockRejectedValue(new CounselError('VERSION_CONFLICT'))
    open('/center/sessions/r1')
    await pickSeven()
    fireEvent.click(button('확정하기'))
    await submit()
    expect(await screen.findByText('그사이 이 상담의 내용이 바뀌었어요. 새로 불러온 뒤 다시 확인해 주세요')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '새로 불러오기' }))
    await waitFor(() => expect(getCenterSession).toHaveBeenCalledTimes(2))
    expect(await screen.findByText('시간을 골라 주세요')).toBeTruthy()
  })
})

describe('확정된 상담', () => {
  it('열어 둔 사이 인싸이트가 일시를 바꾸면, 돌아왔을 때 새 일시가 보인다', async () => {
    vi.mocked(getCenterSession).mockResolvedValue(confirmed)
    open('/center/sessions/r1')
    expect(await screen.findByText('1월 6일(수) 오후 7시')).toBeTruthy()
    vi.mocked(getCenterSession).mockResolvedValue({ ...confirmed, scheduled_at: '2027-01-08T19:00:00+09:00' } as CenterDetail)
    comeBack()
    expect(await screen.findByText('1월 8일(금) 오후 7시')).toBeTruthy()
  })
})

describe('볼 수 없는 건', () => {
  it('다른 센터로 넘어간 건은 찾을 수 없다고만 알린다', async () => {
    vi.mocked(getCenterSession).mockRejectedValue(new CounselError('NOT_FOUND'))
    open('/center/sessions/r1')
    expect(await screen.findByText(/상담을 찾을 수 없어요/)).toBeTruthy()
  })
  it('취소된 건은 취소된 사실만 보인다', async () => {
    vi.mocked(getCenterSession).mockResolvedValue({ id: 'r1', seq: 1, seq_count: 1, status: 'cancelled', version: 4, client_name: '김서연', scheduled_at: null, method: null })
    open('/center/sessions/r1')
    expect(await screen.findByText('인싸이트가 이 상담을 취소했어요')).toBeTruthy()
    expect(screen.queryByText('010-0000-2841')).toBeNull()
  })
})
