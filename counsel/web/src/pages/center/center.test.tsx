import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { CounselError } from '@counsel-core/errors.ts'
import { getCenterHome, getCenterSession, type CenterDetail } from '../../lib/api'
import { request, booked, home, wished, confirmed, ctx, app, ready, open, address, comeBack, setupCenterApp } from './testKit'

vi.mock('../../lib/api', async () => ({
  ...Object.fromEntries(Object.entries(await vi.importActual<Record<string, unknown>>('../../lib/api')).map(([k, v]) => [k, typeof v === 'function' ? vi.fn(async () => []) : v])),
  getCenterHome: vi.fn(), getCenterSession: vi.fn(), confirmCenterSession: vi.fn(),
}))
vi.mock('../../lib/supabase', () => ({ supabase: {} }))

setupCenterApp()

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
    const { rerender } = open('/admin/counsel/purchases?group=todo', { status: 'signedOut' })
    expect(address()).toBe('/login')
    rerender(app('/', ready(true)))
    expect(address()).toBe('/admin/counsel/purchases?group=todo')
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
    expect(screen.getByText('1월 6일(수) 오후 3시~4시 (1시간)')).toBeTruthy()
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
    const gone = { id: 'x', seq: 1, seq_count: 1, status: 'cancelled' as const, client_name: '최하은', scheduled_at: '2027-01-07T15:00:00+09:00', duration_min: 60, method: 'offline' }
    vi.mocked(getCenterHome).mockResolvedValue(home({ sessions: [booked, gone, { ...gone, id: 'y', client_name: '요청취소', scheduled_at: null }, { ...gone, id: 'z', client_name: '지난취소', scheduled_at: '2026-12-28T15:00:00+09:00' }] }))
    open('/center')
    const row = within((await screen.findByText('1월 7일(목) 오후 3시~4시 (1시간)')).closest('li')!)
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

describe('확정된 상담', () => {
  it('열어 둔 사이 인싸이트가 일시를 바꾸면, 돌아왔을 때 새 일시가 보인다', async () => {
    vi.mocked(getCenterSession).mockResolvedValue(confirmed)
    open('/center/sessions/r1')
    expect(await screen.findByText('1월 6일(수) 오후 7시~8시 (1시간)')).toBeTruthy()
    vi.mocked(getCenterSession).mockResolvedValue({ ...confirmed, scheduled_at: '2027-01-08T19:00:00+09:00' } as CenterDetail)
    comeBack()
    expect(await screen.findByText('1월 8일(금) 오후 7시~8시 (1시간)')).toBeTruthy()
  })
})

describe('겹쳐 읽을 때', () => {
  // 먼저 시작한 읽기를 붙들어 두었다가, 나중에 시작한 읽기가 끝난 뒤에 도착시킨다
  const late = () => {
    let arrive = (_: never) => {}
    const held = new Promise<never>((r) => { arrive = r as typeof arrive })
    return { held, arrive: (v: unknown) => act(async () => { arrive(v as never) }) }
  }
  it('늦게 온 옛 목록이 새 목록을 덮지 않는다', async () => {
    open('/center')
    await screen.findByText('12월 29일(화), 전화할 고객이 1명 있어요')
    const { held, arrive } = late()
    vi.mocked(getCenterHome).mockReturnValueOnce(held).mockResolvedValue(home({ sessions: [booked] }))
    comeBack()
    comeBack()
    await screen.findByText('12월 29일(화), 지금 전화할 고객은 없어요')
    await arrive(home())
    expect(screen.getByText('12월 29일(화), 지금 전화할 고객은 없어요')).toBeTruthy()
  })
  it('뒤에 시작한 읽기가 실패해도, 앞의 읽기가 받아 온 목록은 보인다', async () => {
    open('/center')
    await screen.findByText('12월 29일(화), 전화할 고객이 1명 있어요')
    const { held, arrive } = late()
    vi.mocked(getCenterHome).mockReturnValueOnce(held).mockRejectedValue(new CounselError('generic', null))
    comeBack()
    comeBack()
    await screen.findByText('잠시 문제가 생겼어요. 잠시 후 다시 시도해 주세요')
    await arrive(home({ sessions: [booked] }))
    expect(screen.getByText('12월 29일(화), 지금 전화할 고객은 없어요')).toBeTruthy()
    expect(screen.queryByText(/잠시 문제가 생겼어요/)).toBeNull()
  })
  it('상담을 처음 열 때도, 뒤에 시작한 읽기만 실패했으면 앞에서 받아 온 상담을 보인다', async () => {
    const { held, arrive } = late()
    vi.mocked(getCenterSession).mockReturnValueOnce(held).mockRejectedValue(new CounselError('generic', null))
    open('/center/sessions/00000000-0000-4000-8000-000000000001')
    await waitFor(() => expect(getCenterSession).toHaveBeenCalledTimes(1))
    comeBack()
    await screen.findByRole('button', { name: '새로 불러오기' })
    await arrive(confirmed)
    expect(screen.getByText('1월 6일(수) 오후 7시~8시 (1시간)')).toBeTruthy()
  })
  it('새로 불러오는 동안에는 단추를 또 누를 수 없다', async () => {
    vi.mocked(getCenterSession).mockRejectedValueOnce(new CounselError('generic', null))
    open('/center/sessions/00000000-0000-4000-8000-000000000001')
    const again = await screen.findByRole<HTMLButtonElement>('button', { name: '새로 불러오기' })
    const { held, arrive } = late()
    vi.mocked(getCenterSession).mockReturnValueOnce(held)
    fireEvent.click(again)
    await waitFor(() => expect(again.disabled).toBe(true))
    await arrive(confirmed)
    expect(await screen.findByText('1월 6일(수) 오후 7시~8시 (1시간)')).toBeTruthy()
  })
  it('늦게 온 옛 상담이 바뀐 상담을 덮지 않는다', async () => {
    vi.mocked(getCenterSession).mockResolvedValue(confirmed)
    open('/center/sessions/r1')
    await screen.findByText('1월 6일(수) 오후 7시~8시 (1시간)')
    const { held, arrive } = late()
    vi.mocked(getCenterSession).mockReturnValueOnce(held).mockResolvedValue({ ...confirmed, scheduled_at: '2027-01-08T19:00:00+09:00' } as CenterDetail)
    comeBack()
    comeBack()
    await screen.findByText('1월 8일(금) 오후 7시~8시 (1시간)')
    await arrive(confirmed)
    expect(screen.getByText('1월 8일(금) 오후 7시~8시 (1시간)')).toBeTruthy()
  })
})

describe('볼 수 없는 건', () => {
  it('다른 센터로 넘어간 건은 찾을 수 없다고만 알린다', async () => {
    vi.mocked(getCenterSession).mockRejectedValue(new CounselError('NOT_FOUND'))
    open('/center/sessions/r1')
    expect(await screen.findByText(/상담을 찾을 수 없어요/)).toBeTruthy()
  })
  it('취소된 건은 취소된 사실만 보인다', async () => {
    vi.mocked(getCenterSession).mockResolvedValue({ id: 'r1', seq: 1, seq_count: 1, status: 'cancelled', version: 4, client_name: '김서연', scheduled_at: null, duration_min: null, method: null })
    open('/center/sessions/r1')
    expect(await screen.findByText('인싸이트가 이 상담을 취소했어요')).toBeTruthy()
    expect(screen.queryByText('010-0000-2841')).toBeNull()
  })
})
