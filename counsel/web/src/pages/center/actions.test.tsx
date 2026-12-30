import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { CounselError } from '@counsel-core/errors.ts'
import { declineCenterSession, getCenterHome, getCenterSession, logMissedCall, rescheduleCenterSession, undoMissedCall, type CenterDetail } from '../../lib/api'
import { address, booked, button, cell, comeBack, confirmed, detail, home, open, request, setupCenterApp, wished } from './testKit'

vi.mock('../../lib/api', async () => ({
  ...Object.fromEntries(Object.entries(await vi.importActual<Record<string, unknown>>('../../lib/api')).map(([k, v]) => [k, typeof v === 'function' ? vi.fn(async () => []) : v])),
  getCenterHome: vi.fn(), getCenterSession: vi.fn(), confirmCenterSession: vi.fn(),
}))
vi.mock('../../lib/supabase', () => ({ supabase: {} }))

setupCenterApp()

const pick = async (names: string[]) => { for (const name of names) fireEvent.click(await screen.findByRole('radio', { name })) }

describe('안 받으셨어요', () => {
  it('누르면 바로 남고 횟수가 보인다. 고르던 시간은 그대로 두고, 잘못 눌렀으면 되돌린다', async () => {
    vi.mocked(logMissedCall).mockResolvedValue(71)
    open('/center/sessions/r1')
    await screen.findByText('정한 시간을 눌러 주세요')
    fireEvent.click(button('다음 주'))
    fireEvent.click(cell('1월 6일(수) 오후 7시'))
    vi.mocked(getCenterSession).mockResolvedValue({ ...detail, missed_calls: 1, missed_at: '2026-12-29T01:20:00Z' } as CenterDetail)
    fireEvent.click(button('안 받으셨어요'))
    expect(await screen.findByText('안 받으셨다고 남겼어요')).toBeTruthy()
    expect(await screen.findByText('1번 전화했는데 안 받으셨어요')).toBeTruthy()
    expect(screen.getByText('오늘 오전 10시 20분')).toBeTruthy()
    expect(logMissedCall).toHaveBeenCalledWith('r1')
    expect(screen.getByText('1월 6일(수) 오후 7시~8시 (1시간), 대면')).toBeTruthy()
    vi.mocked(getCenterSession).mockResolvedValue(detail)
    await waitFor(() => expect(button('되돌리기').disabled).toBe(false))
    fireEvent.click(button('되돌리기'))
    expect(await screen.findByText('되돌렸어요')).toBeTruthy()
    expect(undoMissedCall).toHaveBeenCalledWith('r1', 71)
    await waitFor(() => expect(screen.queryByText('1번 전화했는데 안 받으셨어요')).toBeNull())
  })
  it('남기지 못하면 이유를 보여 준다', async () => {
    vi.mocked(logMissedCall).mockRejectedValue(new CounselError('INVALID_TRANSITION', null))
    open('/center/sessions/r1')
    fireEvent.click(await screen.findByRole('button', { name: '안 받으셨어요' }))
    expect((await screen.findByRole('alert')).textContent).toBeTruthy()
    expect(screen.queryByText('안 받으셨다고 남겼어요')).toBeNull()
  })
  it('할 일에서도 몇 번 전화했는지 보인다', async () => {
    vi.mocked(getCenterHome).mockResolvedValue(home({ sessions: [{ ...request, missed_calls: 2, missed_at: '2026-12-28T09:20:00Z' }, booked] }))
    open('/center')
    expect(await screen.findByText('2번 전화했는데 안 받으셨어요. 12월 28일(월) 오후 6시 20분')).toBeTruthy()
  })
})

describe('맡기 어려워요', () => {
  it('이유를 고르면 인싸이트에 보내고, 할 일로 돌아가 알려 준다', async () => {
    open('/center/sessions/r1')
    fireEvent.click(await screen.findByRole('button', { name: '이번에는 맡기 어려워요' }))
    const send = await screen.findByRole<HTMLButtonElement>('button', { name: '인싸이트에 알리기' })
    expect(send.disabled).toBe(true)
    await pick(['맡을 상담사가 없어요'])
    vi.mocked(getCenterHome).mockResolvedValue(home({ sessions: [booked] }))
    fireEvent.click(send)
    expect(await screen.findByText('인싸이트에 알렸어요. 이 요청은 할 일에서 뺐어요')).toBeTruthy()
    expect(declineCenterSession).toHaveBeenCalledWith('r1', 2, '맡을 상담사가 없어요')
    await waitFor(() => expect(address()).toBe('/center'))
    expect(await screen.findByText('12월 29일(화), 지금 전화할 고객은 없어요')).toBeTruthy()
  })
  it('보낸 뒤 목록을 읽지 못해도 그 고객은 할 일에 남지 않는다', async () => {
    open('/center/sessions/r1')
    fireEvent.click(await screen.findByRole('button', { name: '이번에는 맡기 어려워요' }))
    await pick(['맡을 상담사가 없어요'])
    vi.mocked(getCenterHome).mockRejectedValue(new CounselError('generic', null))
    fireEvent.click(button('인싸이트에 알리기'))
    await waitFor(() => expect(address()).toBe('/center'))
    expect(await screen.findByText('12월 29일(화), 지금 전화할 고객은 없어요')).toBeTruthy()
    expect(screen.queryByText('김서연')).toBeNull()
  })
  it('보내기 전에 시작한 읽기가 늦게 와도 그 고객은 할 일에 되살아나지 않는다', async () => {
    open('/center/sessions/r1')
    fireEvent.click(await screen.findByRole('button', { name: '이번에는 맡기 어려워요' }))
    await pick(['맡을 상담사가 없어요'])
    let arrive = (_: ReturnType<typeof home>) => {}
    vi.mocked(getCenterHome).mockReturnValueOnce(new Promise((r) => { arrive = r })).mockRejectedValue(new CounselError('generic', null))
    comeBack()
    fireEvent.click(button('인싸이트에 알리기'))
    await waitFor(() => expect(address()).toBe('/center'))
    await screen.findByText('12월 29일(화), 지금 전화할 고객은 없어요')
    await act(async () => arrive(home()))
    expect(screen.queryByText('김서연')).toBeNull()
  })
  it('다른 이유는 적어야 보낼 수 있고, 적은 글이 그대로 간다', async () => {
    open('/center/sessions/r1')
    fireEvent.click(await screen.findByRole('button', { name: '이번에는 맡기 어려워요' }))
    await pick(['다른 이유가 있어요'])
    expect(button('인싸이트에 알리기').disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('어떤 이유인지 적어 주세요'), { target: { value: ' 1월에는 쉬어요 ' } })
    fireEvent.click(button('인싸이트에 알리기'))
    await waitFor(() => expect(declineCenterSession).toHaveBeenCalledWith('r1', 2, '1월에는 쉬어요'))
  })
  it('그사이 인싸이트가 요청을 바꿨으면 보내지 않고 새로 불러오게 한다', async () => {
    vi.mocked(declineCenterSession).mockRejectedValueOnce(new CounselError('VERSION_CONFLICT', null))
    open('/center/sessions/r1')
    fireEvent.click(await screen.findByRole('button', { name: '이번에는 맡기 어려워요' }))
    await pick(['맡을 상담사가 없어요'])
    fireEvent.click(button('인싸이트에 알리기'))
    expect(await screen.findByText('그사이 이 상담의 내용이 바뀌었어요. 새로 불러온 뒤 다시 확인해 주세요')).toBeTruthy()
    expect(address()).toBe('/center/sessions/r1')
    fireEvent.click(button('새로 불러오기'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(getCenterSession).toHaveBeenCalledTimes(2)
  })
})

describe('예약 변경', () => {
  const start = async (over: Partial<CenterDetail> = {}) => {
    vi.mocked(getCenterSession).mockResolvedValue({ ...confirmed, availability: wished.availability, ...over } as CenterDetail)
    vi.mocked(getCenterHome).mockResolvedValue(home({ sessions: [{ ...booked, id: 'r1', client_name: '김서연', scheduled_at: '2027-01-06T19:00:00+09:00' }, booked] }))
    open('/center/sessions/r1')
    fireEvent.click(await screen.findByRole('button', { name: '예약 변경' }))
    return within(await screen.findByRole('dialog', { name: '김서연 님 예약 변경' }))
  }
  it('지금 일정에서 시작하고, 일정을 바꾸고 이유를 골라야 저장된다. 자기 자신과 겹친다고 하지 않는다', async () => {
    const dialog = await start()
    expect(dialog.getByText('1월 6일(수) 오후 7시~8시 (1시간), 대면')).toBeTruthy()
    expect(dialog.getByText('바꿀 시간을 골라 주세요')).toBeTruthy()
    await pick(['고객이 원해서'])
    expect(button('이 일정으로 바꾸기').disabled).toBe(true)
    fireEvent.click(cell('1월 6일(수) 오후 7시 30분, 고객이 가능한 때'))
    expect(dialog.queryByText(/이미 있어요/)).toBeNull()
    expect(dialog.getByText('날짜를 다시 바꾸려면 1월 5일(화) 오후 4시까지 센터로 전화해 주세요')).toBeTruthy()
    fireEvent.click(button('이 일정으로 바꾸기'))
    expect(await screen.findByText('예약을 바꿨어요. 인싸이트에도 바로 공유됐어요')).toBeTruthy()
    expect(rescheduleCenterSession).toHaveBeenCalledWith('r1', 3, { scheduledAt: '2027-01-06T19:30:00+09:00', duration: 60, method: 'offline' }, '고객이 원해서')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
  it('길이나 방식만 바꿔도 저장할 수 있고, 다른 상담과 겹치면 알려 준다', async () => {
    const dialog = await start()
    await pick(['센터 사정으로'])
    fireEvent.click(dialog.getByRole('button', { name: '비대면' }))
    expect(button('이 일정으로 바꾸기').disabled).toBe(false)
    fireEvent.click(cell('1월 6일(수) 오후 3시, 박지호 님 상담이 있어요'))
    expect(dialog.getByText('이 시간에 박지호 님 상담이 이미 있어요.')).toBeTruthy()
    fireEvent.click(button('이 일정으로 바꾸기'))
    await waitFor(() => expect(rescheduleCenterSession).toHaveBeenCalledWith('r1', 3, { scheduledAt: '2027-01-06T15:00:00+09:00', duration: 60, method: 'online' }, '센터 사정으로'))
  })
  it('무엇이 빠졌는지 저장 단추 옆에서 알려 준다', async () => {
    const dialog = await start({ method: null })
    fireEvent.click(cell('1월 6일(수) 오후 7시 30분, 고객이 가능한 때'))
    expect(dialog.getByText('상담 방식을 골라 주세요')).toBeTruthy()
    fireEvent.click(dialog.getByRole('button', { name: '대면' }))
    expect(dialog.queryByText('상담 방식을 골라 주세요')).toBeNull()
    expect(dialog.getByText('바꾸는 이유를 골라 주세요')).toBeTruthy()
    // 비대면이던 상담을 대면으로 바꾸면 오실 곳도 말씀드려야 한다
    expect(dialog.getByText('저희 센터 주소는 서울 가상구 1입니다')).toBeTruthy()
    await pick(['고객이 원해서'])
    expect(dialog.queryByText('바꾸는 이유를 골라 주세요')).toBeNull()
  })
  it('창을 열어 둔 사이 다른 사람이 일정을 바꿨으면, 연 때의 일정으로 저장을 물어 걸리게 한다', async () => {
    const dialog = await start()
    fireEvent.click(dialog.getByRole('button', { name: '비대면' }))
    await pick(['고객이 원해서'])
    vi.mocked(getCenterSession).mockResolvedValue({ ...confirmed, version: 4, scheduled_at: '2027-01-08T15:00:00+09:00', availability: wished.availability } as CenterDetail)
    comeBack()
    await waitFor(() => expect(getCenterSession).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(document.body.textContent!.replace(/\u00a0/g, ' ')).toContain('1월 8일(금) 오후 3시'))
    expect(dialog.getByText('1월 6일(수) 오후 7시~8시 (1시간), 대면')).toBeTruthy()
    vi.mocked(rescheduleCenterSession).mockRejectedValueOnce(new CounselError('VERSION_CONFLICT', null))
    fireEvent.click(button('이 일정으로 바꾸기'))
    expect(await screen.findByText('그사이 이 상담의 내용이 바뀌었어요. 새로 불러온 뒤 다시 확인해 주세요')).toBeTruthy()
    expect(vi.mocked(rescheduleCenterSession).mock.lastCall![1]).toBe(3)
  })
  it('일요일에 오늘 상담을 바꿀 때도 오늘이 든 주에서 시작한다', async () => {
    vi.setSystemTime(new Date('2027-01-03T10:00:00+09:00'))
    await start({ scheduled_at: '2027-01-03T15:00:00+09:00' })
    expect(cell('1월 3일(일) 오후 3시, 지금 일정').getAttribute('aria-pressed')).toBe('true')
  })
  it('상담을 마친 뒤에는 예약을 바꾸는 단추가 없다', async () => {
    vi.mocked(getCenterSession).mockResolvedValue({ ...confirmed, status: 'completed' } as CenterDetail)
    open('/center/sessions/r1')
    await screen.findByText('진로가 고민이에요')
    expect(screen.queryByRole('button', { name: '예약 변경' })).toBeNull()
  })
})

describe('상담 목록', () => {
  const visit = (id: string, client_name: string, scheduled_at: string, status: 'confirmed' | 'completed' = 'completed') => ({ ...booked, id, client_name, scheduled_at, status, tests_left: 0 })
  const sessions = [
    request, visit('n2', '나중에', '2027-02-03T15:00:00+09:00', 'confirmed'), booked, visit('t1', '오늘오전', '2026-12-29T09:00:00+09:00', 'confirmed'),
    visit('p1', '지난하나', '2026-12-10T15:00:00+09:00'), visit('p2', '지난 둘', '2026-12-22T15:00:00+09:00', 'confirmed'), visit('p3', '십일월', '2026-11-05T15:00:00+09:00'),
  ]
  it('앞으로 있을 상담은 가까운 날부터, 지난 상담은 달마다 최근 것부터 보인다. 예약 요청은 나오지 않는다', async () => {
    vi.mocked(getCenterHome).mockResolvedValue(home({ sessions }))
    open('/center/list')
    await screen.findByRole('heading', { name: '앞으로 있을 상담' })
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['앞으로 있을 상담', '2026년 12월', '2026년 11월'])
    const text = document.querySelector('main')!.textContent!
    const order = ['오늘오전', '박지호', '나중에', '지난 둘', '지난하나', '십일월'].map((name) => text.indexOf(name))
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(order[0]).toBeGreaterThan(-1)
    expect(text).not.toContain('김서연')
    expect(text).toContain('앞으로 있을 상담3건')
  })
  it('취소된 상담은 줄로는 보이지만 건수에는 넣지 않는다', async () => {
    vi.mocked(getCenterHome).mockResolvedValue(home({ sessions: [booked, { ...booked, id: 'x1', client_name: '취소고객', status: 'cancelled' as const }] }))
    open('/center/list')
    expect(await screen.findByText('취소고객, 대면')).toBeTruthy()
    expect(screen.getByText('1건')).toBeTruthy()
  })
  it('이름으로 찾고, 상담을 열었다 돌아오면 찾던 이름이 그대로 있다', async () => {
    vi.mocked(getCenterHome).mockResolvedValue(home({ sessions }))
    vi.mocked(getCenterSession).mockResolvedValue({ ...confirmed, id: 'p2', client_name: '지난 둘' } as CenterDetail)
    open('/center/list')
    const search = await screen.findByLabelText<HTMLInputElement>('고객 이름으로 찾기')
    // 친 글자는 곧바로 칸에 남아야 한글이 끊기지 않는다
    fireEvent.change(search, { target: { value: '지' } })
    expect(search.value).toBe('지')
    fireEvent.change(search, { target: { value: '지난둘' } })
    await waitFor(() => expect(screen.queryByText(/십일월/)).toBeNull())
    fireEvent.click(screen.getByRole('link', { name: /지난 둘/ }))
    fireEvent.click(await screen.findByRole('link', { name: '상담 목록으로 돌아가기' }))
    expect(await screen.findByDisplayValue('지난둘')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('고객 이름으로 찾기'), { target: { value: '없는사람' } })
    expect(await screen.findByText('"없는사람" 고객을 찾지 못했어요')).toBeTruthy()
  })
})
