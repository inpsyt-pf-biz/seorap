import { cleanup, render, screen } from '@testing-library/react'
import { ThemeProvider } from '@mui/material'
import { afterEach, describe, expect, it } from 'vitest'
import { type Booking, WAITING } from '@core/counselBooking.ts'
import type { TestsLeft } from '@core/lineStatus.ts'
import { theme } from '../theme/seorap'
import CounselCard from './CounselCard'

afterEach(cleanup)

const NOW = new Date('2026-12-28T10:00:00+09:00')
const SCHEDULE = { times: '평일 저녁, 토요일 오전·오후, 1월 4일부터', wish: '1월 6일(수)', call: '평일 저녁' }
const BOOKED: Booking = {
  ...WAITING, state: 'confirmed', scheduledAt: '2027-01-06T19:00:00+09:00', durationMin: 90, method: 'offline',
  centerName: '마음숲 상담센터', address: '서울 가상구 샘플로 1, 3층', phone: '02-0000-0101',
}
const show = (booking: Booking, o: { now?: Date; testsLeft?: TestsLeft; testsOpen?: boolean; submittedAt?: string } = {}) => {
  render(
    <ThemeProvider theme={theme}>
      <CounselCard c={{ orderId: 'o1', productName: 'STS 커플상담', submitted: true, submittedAt: o.submittedAt ?? '2026-12-21T12:14:00Z', booking, testsOpen: o.testsOpen ?? booking.state !== 'waiting' }}
        testsLeft={o.testsLeft ?? 'yes'} onOpen={() => {}} now={o.now ?? NOW} />
    </ThemeProvider>,
  )
  return (document.body.textContent ?? '').replaceAll('\u00a0', ' ').replaceAll('\n', ' ')
}
const link = (name: string) => screen.queryByRole('link', { name })?.getAttribute('href') ?? null

describe('상담 카드: 연락을 기다리는 동안', () => {
  it('언제까지 전화가 오는지와 내가 적은 가능한 때를 보인다', () => {
    const text = show({ ...WAITING, schedule: SCHEDULE })
    expect(text).toContain('12월 31일(목)까지 상담센터에서 전화드려요')
    expect(text).toContain('희망 상담일1월 6일(수)')
    expect(text).toContain('가능한 시간평일 저녁, 토요일 오전·오후, 1월 4일부터')
    expect(text).toContain('전화 편한 때평일 저녁')
  })
  it('약속한 날이 지나면 지난 날짜를 말하지 않는다', () => {
    const text = show(WAITING, { now: new Date('2027-01-01T00:10:00+09:00') })
    expect(text).toContain('상담센터에서 곧 전화드려요')
    expect(text).not.toContain('12월 31일')
  })
  it('약속한 날 밤까지는 그날을 말한다', () => {
    expect(show(WAITING, { now: new Date('2026-12-31T23:50:00+09:00') })).toContain('12월 31일(목)까지')
  })
  it('한 번 잡혔던 예약이 취소됐으면 신청한 날부터 센 기한을 말하지 않는다', () => {
    // 확정된 동안 서랍을 열지 않아 검사가 아직 잠겨 있어도 마찬가지다. 상담 DB 가 알려 주지 않으면 검사가 열렸는지로 안다
    for (const text of [show({ ...WAITING, schedule: SCHEDULE, firstContact: false }, { testsOpen: false }), show({ ...WAITING, schedule: SCHEDULE }, { testsOpen: true })]) {
      expect(text).toContain('다음 일정은 상담센터에서 전화로 알려 드려요')
      expect(text).not.toContain('12월 31일')
      cleanup()
    }
  })
  it('상담을 모두 취소했으면 전화한다고 하지 않는다', () => {
    const text = show({ ...WAITING, state: 'cancelled' }, { testsOpen: false })
    expect(text).toContain('상담이 취소됐어요')
    expect(text).not.toContain('전화')
  })
})

describe('상담 카드: 예약이 확정된 뒤', () => {
  it('일시, 센터, 길이와 해 둘 일을 보이고, 지도는 층수를 뺀 주소로 연다', () => {
    const text = show(BOOKED)
    expect(text).toContain('1월 6일(수) 오후 7시')
    expect(text).toContain('마음숲 상담센터, 대면, 1시간 30분')
    expect(text).toContain('1월 3일(일)까지 검사를 마쳐 주세요')
    expect(text).toContain('날짜를 바꾸려면 1월 5일(화) 오후 4시까지 상담센터로 전화해 주세요')
    expect(link('지도 보기')).toBe(`https://map.naver.com/p/search/${encodeURIComponent('서울 가상구 샘플로 1')}`)
    expect(link('전화하기')).toBe('tel:0200000101')
  })
  it('비대면이면 주소와 지도를 보이지 않는다', () => {
    const text = show({ ...BOOKED, method: 'online' })
    expect(text).toContain('마음숲 상담센터, 비대면')
    expect(text).not.toContain('샘플로')
    expect(link('지도 보기')).toBeNull()
    expect(link('전화하기')).toBe('tel:0200000101')
  })
  it('검사를 모두 마쳤으면 검사 말은 빼고, 사흘이 안 남았으면 상담 전까지라고 한다', () => {
    expect(show(BOOKED, { testsLeft: 'no' })).not.toContain('마쳐 주세요')
    cleanup()
    expect(show(BOOKED, { testsLeft: 'maybe' })).toContain('아직 마치지 않은 검사가 있으면 1월 3일(일)까지 마쳐 주세요')
    cleanup()
    const text = show(BOOKED, { now: new Date('2027-01-05T17:00:00+09:00') })
    expect(text).toContain('상담 전까지 검사를 마쳐 주세요')
    expect(text).not.toContain('날짜를 바꾸려면')
  })
  it('상담 시각이 지나면 해 둘 일을 보이지 않는다', () => {
    const text = show(BOOKED, { now: new Date('2027-01-06T19:00:00+09:00') })
    expect(text).not.toContain('검사를 마쳐')
    expect(text).not.toContain('날짜를 바꾸려면')
  })
  it('방식을 정하지 않은 예약도 센터 주소를 보이고, 센터 번호가 없으면 전화하라고 하지 않는다', () => {
    const text = show({ ...BOOKED, method: null, phone: null })
    expect(text).toContain('서울 가상구 샘플로 1, 3층')
    expect(text).toContain('날짜는 1월 5일(화) 오후 4시까지 바꿀 수 있어요')
    expect(text).not.toContain('전화')
  })
  it('길이나 방식, 센터 정보를 남기지 않은 옛 예약도 빈칸 없이 보인다', () => {
    const text = show({ ...BOOKED, durationMin: null, method: null, phone: null, address: null })
    expect(text).toContain('마음숲 상담센터')
    expect(text).not.toMatch(/null|undefined|, ,/)
    expect(screen.queryAllByRole('link')).toHaveLength(0)
  })
})
