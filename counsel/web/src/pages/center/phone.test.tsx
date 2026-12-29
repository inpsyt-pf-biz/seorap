import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { confirmCenterSession, getCenterHome, getCenterSession, rescheduleCenterSession, type CenterDetail } from '../../lib/api'
import { booked, button, confirmed, home, open, request, setupCenterApp, submit, wished } from './testKit'

vi.mock('../../lib/api', async () => ({
  ...Object.fromEntries(Object.entries(await vi.importActual<Record<string, unknown>>('../../lib/api')).map(([k, v]) => [k, typeof v === 'function' ? vi.fn(async () => []) : v])),
  getCenterHome: vi.fn(), getCenterSession: vi.fn(), confirmCenterSession: vi.fn(),
}))
vi.mock('../../lib/supabase', () => ({ supabase: {} }))

setupCenterApp()
// 휴대폰 폭: 'min-width' 조건은 맞지 않고 'max-width' 조건만 맞는다. 시험 도중 PC 폭으로 바꿀 수 있다
let phone = true
const watching = new Set<() => void>()
beforeEach(() => {
  phone = true
  vi.stubGlobal('matchMedia', (q: string) => ({ get matches() { return phone !== q.includes('min-width') }, media: q, addEventListener: (_: string, f: () => void) => watching.add(f), removeEventListener: (_: string, f: () => void) => watching.delete(f) }))
})
const turn = (toPhone: boolean) => act(() => { phone = toPhone; watching.forEach((f) => f()) })
const day = (name: string | RegExp) => within(screen.getByRole('group', { name: '날짜' })).getByRole<HTMLButtonElement>('button', { name })

describe('휴대폰에서 예약 확정', () => {
  it('희망일이 열려 있고 가능한 때만 펼쳐진다. 시각을 누르면 아래 줄에 고른 일정이 나오고 확정된다', async () => {
    vi.mocked(getCenterSession).mockResolvedValue(wished)
    open('/center/sessions/r1')
    await screen.findByText('날짜와 시각을 골라 주세요')
    expect(day('1월 6일(수), 희망일, 상담 1건').getAttribute('aria-pressed')).toBe('true')
    expect(day('1월 7일(목), 가능')).toBeTruthy()
    expect(button('확정하기').disabled).toBe(true)
    expect(button('저녁 고객이 가능한 때').getAttribute('aria-expanded')).toBe('true')
    // 잡힌 상담은 접혀 있어도 누구인지 보인다
    const noon = button('오후 고객이 고르지 않은 때, 3시 박지호')
    expect(noon.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('button', { name: /오후 3시,/ })).toBeNull()
    fireEvent.click(noon)
    expect(button('1월 6일(수) 오후 3시, 박지호 님 상담이 있어요')).toBeTruthy()
    fireEvent.click(button('1월 6일(수) 오후 7시, 고객이 가능한 때'))
    expect(screen.getByText('오후 7시~8시')).toBeTruthy()
    fireEvent.click(button('2시간'))
    expect(screen.getByText('1월 6일(수), 2시간, 대면')).toBeTruthy()
    expect(screen.getByText('오후 7시~9시')).toBeTruthy()
    fireEvent.click(button('확정하기'))
    vi.mocked(getCenterSession).mockResolvedValue(confirmed)
    await submit()
    expect(await screen.findByText('예약을 확정했어요. 인싸이트에도 바로 공유됐어요')).toBeTruthy()
    expect(confirmCenterSession).toHaveBeenCalledWith('r1', 2, '2027-01-06T19:00:00+09:00', 120, 'offline')
  })
  it('날짜나 주를 바꾸면 골라 둔 시각이 풀리고, 지난 날은 누를 수 없다', async () => {
    vi.mocked(getCenterSession).mockResolvedValue(wished)
    open('/center/sessions/r1')
    await screen.findByText('날짜와 시각을 골라 주세요')
    fireEvent.click(button('1월 6일(수) 오후 7시, 고객이 가능한 때'))
    fireEvent.click(day('1월 9일(토), 가능'))
    expect(screen.getByText('날짜와 시각을 골라 주세요')).toBeTruthy()
    expect(button('1월 9일(토) 오전 9시, 고객이 가능한 때')).toBeTruthy()
    fireEvent.click(button('1월 9일(토) 오전 9시, 고객이 가능한 때'))
    fireEvent.click(button('이전 주'))
    expect(screen.getByText('날짜와 시각을 골라 주세요')).toBeTruthy()
    expect(day(/^12월 28일\(월\)/).disabled).toBe(true)
    expect(day(/^12월 29일\(화\)/).disabled).toBe(false)
  })
})

describe('휴대폰의 날짜와 시각', () => {
  const start = async () => {
    vi.mocked(getCenterSession).mockResolvedValue(wished)
    open('/center/sessions/r1')
    await screen.findByText('날짜와 시각을 골라 주세요')
  }
  it('달력에서 고른 날짜가 그대로 선택된다', async () => {
    await start()
    fireEvent.change(document.querySelector('input[type="date"]')!, { target: { value: '2027-01-15' } })
    expect(day('1월 15일(금), 가능').getAttribute('aria-pressed')).toBe('true')
  })
  it('두 시간보다 길게 늘리면 지금 길이를 알려 준다', async () => {
    await start()
    fireEvent.click(button('2시간'))
    fireEvent.click(button('30분 더 길게'))
    expect(screen.getByText('2시간 30분으로 골랐어요')).toBeTruthy()
  })
  it('화면을 돌려 PC 폭이 되어도 고른 시간과 열어 둔 창이 남는다', async () => {
    await start()
    fireEvent.click(button('1월 6일(수) 오후 7시, 고객이 가능한 때'))
    fireEvent.click(button('2시간'))
    turn(false)
    expect(await screen.findByText('1월 6일(수) 오후 7시~9시 (2시간), 대면')).toBeTruthy()
    expect(getCenterSession).toHaveBeenCalledTimes(1)
    fireEvent.click(button('이번에는 맡기 어려워요'))
    await screen.findByRole('dialog')
    turn(true)
    expect(screen.getByRole('dialog', { name: '이번에는 맡기 어려우신가요?' })).toBeTruthy()
    await waitFor(() => expect(screen.getByText('오후 7시~9시')).toBeTruthy())
  })
  it('그 주에 고를 시간이 없으면 다음 주로 넘기라고 알려 준다', async () => {
    vi.setSystemTime(new Date('2027-01-03T23:40:00+09:00'))
    await start()
    fireEvent.click(button('이전 주'))
    expect(screen.getByText('이번 주에는 고를 수 있는 시간이 없어요. 다음 주로 넘겨 주세요')).toBeTruthy()
  })
})

describe('휴대폰의 다른 화면', () => {
  it('할 일과 상담 목록은 아래 탭으로 오가고, 상담 한 건을 볼 때는 탭 대신 돌아가기가 있다', async () => {
    open('/center')
    const tabs = within(await screen.findByRole('navigation'))
    await waitFor(() => expect(tabs.getAllByRole('link').map((a) => a.textContent)).toEqual(['할 일 1', '상담 목록']))
    fireEvent.click(tabs.getByRole('link', { name: /상담 목록/ }))
    fireEvent.click(await screen.findByRole('link', { name: /박지호/ }))
    expect(await screen.findByRole('link', { name: '상담 목록으로 돌아가기' })).toBeTruthy()
    expect(screen.queryByRole('navigation')).toBeNull()
  })
  it('번호를 누르면 바로 전화가 걸린다', async () => {
    open('/center/sessions/r1')
    expect((await screen.findByRole('link', { name: '010-0000-2841 전화하기' })).getAttribute('href')).toBe('tel:01000002841')
  })
  it('예약 변경: 지금 일정과 겹친 상담도 보이고, 다른 때를 골라도 지금 일정이 든 묶음은 접히지 않는다', async () => {
    vi.mocked(getCenterSession).mockResolvedValue({ ...confirmed, scheduled_at: '2027-01-06T15:00:00+09:00', availability: wished.availability } as CenterDetail)
    open('/center/sessions/r1')
    fireEvent.click(await screen.findByRole('button', { name: '예약 변경' }))
    const now = '1월 6일(수) 오후 3시, 박지호 님 상담이 있어요, 지금 일정'
    expect((await screen.findByRole('button', { name: now })).textContent).toBe('3시지금, 박지호')
    fireEvent.click(button('1월 6일(수) 오후 7시, 고객이 가능한 때'))
    expect(button(now)).toBeTruthy()
  })
  it('예약 변경도 날짜와 시각 단추로 한다', async () => {
    vi.mocked(getCenterSession).mockResolvedValue({ ...confirmed, availability: wished.availability } as CenterDetail)
    vi.mocked(getCenterHome).mockResolvedValue(home({ sessions: [request, booked] }))
    open('/center/sessions/r1')
    fireEvent.click(await screen.findByRole('button', { name: '예약 변경' }))
    await screen.findByRole('dialog', { name: '김서연 님 예약 변경' })
    fireEvent.click(day('1월 7일(목), 가능'))
    fireEvent.click(button('1월 7일(목) 오후 8시, 고객이 가능한 때'))
    fireEvent.click(screen.getByRole('radio', { name: '고객이 원해서' }))
    fireEvent.click(button('이 일정으로 바꾸기'))
    expect(await screen.findByText('예약을 바꿨어요. 인싸이트에도 바로 공유됐어요')).toBeTruthy()
    expect(rescheduleCenterSession).toHaveBeenCalledWith('r1', 3, { scheduledAt: '2027-01-07T20:00:00+09:00', duration: 60, method: 'offline' }, '고객이 원해서')
  })
})
