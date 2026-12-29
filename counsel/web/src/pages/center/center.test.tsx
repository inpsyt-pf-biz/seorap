import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { CounselError } from '@counsel-core/errors.ts'
import App from '../../App'
import { confirmCenterSession, getCenterHome, getCenterSession, type CenterDetail, type CenterHome } from '../../lib/api'
import { SessionContext, type MyContext, type SessionState } from '../../shell/session'

vi.mock('../../lib/api', async () => ({
  ...Object.fromEntries(Object.entries(await vi.importActual<Record<string, unknown>>('../../lib/api')).map(([k, v]) => [k, typeof v === 'function' ? vi.fn(async () => []) : v])),
  getCenterHome: vi.fn(), getCenterSession: vi.fn(), confirmCenterSession: vi.fn(),
}))
vi.mock('../../lib/supabase', () => ({ supabase: {} }))

const NOW = new Date('2026-12-29T10:00:00+09:00')
const request = {
  id: 'r1', seq: 1, seq_count: 1, status: 'requested' as const, client_name: '김서연', scheduled_at: null, method: null,
  client_phone: '010-0000-2841', guardian_name: null, guardian_phone: null, submitted_at: '2026-12-28T21:14:00+09:00', product_name: 'STS 커플 기질검사',
  preferred_schedule: '평일 저녁', preferred_method: '대면', note: '주차가 되는지 물어보셨어요',
}
const booked = { id: 'b1', seq: 1, seq_count: 1, status: 'confirmed' as const, client_name: '박지호', scheduled_at: '2027-01-06T15:00:00+09:00', method: 'offline', tests_total: 2, tests_left: 1 }
const home = (over: Partial<CenterHome> = {}): CenterHome => ({
  center: { name: '마음숲 상담센터', phone: '02-0000-0001', address: '서울 가상구 1', operating_hours: '평일 10:00~19:00' }, hq_phone: '02-0000-0100', sessions: [request, booked], ...over,
})
const detail: CenterDetail = { ...request, version: 2, client_birth: '1994-03-11', tests_pending: true, events: [] }
const confirmed: CenterDetail = {
  ...request, status: 'confirmed', version: 3, client_birth: null, tests_pending: true, scheduled_at: '2027-01-06T19:00:00+09:00', method: 'offline', reason: '진로가 고민이에요', expectation: null, counsel_field: null, tests: [],
  events: [{ id: 2, at: '2026-12-29T01:00:00Z', kind: 'status_changed', to_status: 'confirmed', to_scheduled_at: '2027-01-06T19:00:00+09:00', by_center: true }],
}

const ctx = (hq: boolean): MyContext => ({
  user_id: 'u', display_name: '시험', caps: hq ? ['session.assign'] : ['session.book'],
  membership: { center_id: 'c', center_name: hq ? '인싸이트' : '마음숲 상담센터', is_headquarters: hq, role: hq ? 'hq_manager' : 'center_scheduler' },
})
const open = (path: string, state: SessionState = { status: 'ready', ctx: ctx(false) }) => render(
  <SessionContext value={{ state, signIn: async () => true, signOut: async () => {} }}><MemoryRouter initialEntries={[path]}><App /></MemoryRouter></SessionContext>,
)

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, shouldAdvanceTime: true, toFake: ['Date'] })
  vi.stubGlobal('scrollTo', () => {})
  vi.mocked(getCenterHome).mockResolvedValue(home())
  vi.mocked(getCenterSession).mockResolvedValue(detail)
  vi.mocked(confirmCenterSession).mockResolvedValue(3)
})
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals() })

const cell = (name: string) => screen.getByRole('button', { name })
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
  it('요청이 없으면 빈 화면 문구를 보인다', async () => {
    vi.mocked(getCenterHome).mockResolvedValue(home({ sessions: [], hq_phone: null }))
    open('/center')
    expect(await screen.findByText('인싸이트가 예약을 요청하면 여기에 나와요')).toBeTruthy()
    expect(screen.queryByText('막히는 것이 있으면')).toBeNull()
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
    fireEvent.click(dialog.getByRole('button', { name: '확정하고 공유하기' }))
    expect(await screen.findByText('예약을 확정했어요. 인싸이트에도 바로 공유됐어요')).toBeTruthy()
    expect(confirmCenterSession).toHaveBeenCalledWith('r1', 2, '2027-01-06T19:00:00+09:00', 'offline')
    expect(screen.getByText('대면, 인싸이트에 공유했어요')).toBeTruthy()
    expect(screen.getByText('진로가 고민이에요')).toBeTruthy()
    expect(screen.getByText('서울 가상구 1')).toBeTruthy()
    expect(screen.getByText('1월 5일(화) 오후 4시까지')).toBeTruthy()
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
  it('그사이 인싸이트가 바꾼 건이면 확정하지 않고 새로 불러오게 한다', async () => {
    vi.mocked(confirmCenterSession).mockRejectedValue(new CounselError('VERSION_CONFLICT'))
    open('/center/sessions/r1')
    await pickSeven()
    fireEvent.click(button('확정하기'))
    fireEvent.click(await screen.findByRole('button', { name: '확정하고 공유하기' }))
    fireEvent.click(await screen.findByRole('button', { name: '새로 불러오기' }))
    await waitFor(() => expect(getCenterSession).toHaveBeenCalledTimes(2))
    expect(await screen.findByText('시간을 골라 주세요')).toBeTruthy()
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
