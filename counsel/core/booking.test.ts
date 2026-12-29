import { assertEquals } from '@std/assert'
import {
  birthText, busyBlocks, canPick, changeUntil, dayText, firstWeek, gridHours, methodFromPreference, minutesText, mondayOf, overlaps, preferredMethodText, slotIso, slotOf, splitSchedule, testDue, weekOf, weekText,
} from './booking.ts'

Deno.test('주: 월요일부터 일요일까지, 해가 바뀌어도 이어진다', () => {
  assertEquals(mondayOf('2026-12-29'), '2026-12-28')
  assertEquals(mondayOf('2027-01-03'), '2026-12-28')
  assertEquals(weekOf('2026-12-28').at(-1), '2027-01-03')
  assertEquals([weekText('2026-12-28'), weekText('2027-01-04')], ['12월 28일~1월 3일', '1월 4일~10일'])
  assertEquals(dayText('2026-12-29'), '12월 29일(화)')
  assertEquals(['1994-03-11', '940311', null].map(birthText), ['1994년 3월 11일', '940311', null])
})

Deno.test('처음 보여 주는 주는 내일이 든 주. 한국 날짜로 센다', () => {
  assertEquals(firstWeek(new Date('2026-12-29T10:00:00+09:00')), '2026-12-28')
  // 일요일이면 다음 주
  assertEquals(firstWeek(new Date('2027-01-03T10:00:00+09:00')), '2027-01-04')
  // 세계 표준시로는 아직 토요일이지만 한국은 일요일
  assertEquals(firstWeek(new Date('2027-01-02T16:00:00Z')), '2027-01-04')
})

Deno.test('시간표 자리와 일시를 오간다', () => {
  assertEquals(slotIso('2027-01-06', 19 * 60 + 30), '2027-01-06T19:30:00+09:00')
  assertEquals(slotOf('2027-01-06T10:30:00+00:00'), { day: '2027-01-06', minutes: 19 * 60 + 30 })
  assertEquals([minutesText(9 * 60), minutesText(12 * 60), minutesText(19 * 60 + 30)], ['오전 9시', '오후 12시', '오후 7시 30분'])
})

Deno.test('지난 시각과 1년 뒤는 고를 수 없다', () => {
  const now = new Date('2026-12-29T14:00:00+09:00')
  assertEquals([canPick('2026-12-29', 14 * 60, now), canPick('2026-12-29', 14 * 60 + 30, now)], [false, true])
  assertEquals([canPick('2027-12-28', 10 * 60, now), canPick('2027-12-29', 10 * 60, now)], [true, false])
})

Deno.test('상담 방식의 처음 값: 하나만 적혔을 때만 정한다', () => {
  assertEquals(['대면', '비대면', '화상', '전화 상담', '방문'].map(methodFromPreference), ['offline', 'online', 'online', 'online', 'offline'])
  assertEquals([null, '', '상관없음', '대면, 비대면', '대면 또는 화상'].map(methodFromPreference), ['', '', '', '', ''])
})

Deno.test('서랍이 넘긴 가능한 때 한 줄에서 상담 방식을 빼고 전화하기 편한 때를 떼어 낸다', () => {
  assertEquals(splitSchedule('평일 저녁, 토요일 오전 / 1월 6일부터 / 상관없음 / 연락: 평일 저녁', '상관없음'), { available: '평일 저녁, 토요일 오전, 1월 6일부터', call: '평일 저녁' })
  assertEquals(splitSchedule('평일 저녁 / 연락: 상관없음', null), { available: '평일 저녁', call: '언제든 괜찮아요' })
  // 직접 적은 글은 그대로 둔다. 방식과 같은 말이어도 가능한 때로 적은 것이다
  assertEquals(splitSchedule('상관없음', '상관없음'), { available: '상관없음', call: null })
  assertEquals([splitSchedule(null, null), splitSchedule('', '대면')], [{ available: null, call: null }, { available: null, call: null }])
  assertEquals(['상관없음', '화상', null].map(preferredMethodText), ['대면과 비대면 모두 괜찮아요', '화상', null])
})

Deno.test('고객에게 말할 기한: 지났으면 말하지 않는다', () => {
  const at = '2027-01-06T19:00:00+09:00'
  assertEquals(testDue(at, new Date('2027-01-03T23:00:00+09:00')), '1월 3일(일)')
  assertEquals(testDue(at, new Date('2027-01-04T00:10:00+09:00')), null)
  assertEquals(changeUntil(at, new Date('2027-01-05T15:59:00+09:00')), '1월 5일(화) 오후 4시')
  assertEquals(changeUntil(at, new Date('2027-01-05T16:00:00+09:00')), null)
})

Deno.test('이미 잡힌 상담: 그 주 것만, 겹치면 나란히 나눈다', () => {
  const at = (id: string, day: string, time: string) => ({ id, name: id, scheduledAt: `${day}T${time}:00+09:00` })
  const blocks = busyBlocks([
    at('나', '2027-01-06', '15:30'), at('가', '2027-01-06', '15:00'), at('다', '2027-01-06', '16:00'), at('라', '2027-01-06', '19:00'), at('마', '2027-01-13', '15:00'),
  ], weekOf('2027-01-04'))
  assertEquals(blocks.map((b) => [b.id, b.lane, b.lanes]), [['가', 0, 2], ['나', 1, 2], ['다', 0, 2], ['라', 0, 1]])
  // 한 시간 상담이 두 칸을 차지한다. 끝나는 시각부터는 비어 있다
  assertEquals([15 * 60, 19 * 60 + 30, 20 * 60, 18 * 60 + 30].map((m) => overlaps(blocks, '2027-01-06', m)?.id), ['가', '라', undefined, undefined])
})

Deno.test('시간표 시각: 평소 오전 9시부터 오후 9시 줄까지, 밖에 잡힌 상담이 있으면 늘린다', () => {
  const ends = (h: number[]) => [h[0], h.at(-1)]
  assertEquals(ends(gridHours([])), [9, 21])
  assertEquals(ends(gridHours([{ minutes: 7 * 60 + 30 }, { minutes: 22 * 60 }])), [7, 22])
  // 오후 9시 30분 상담은 10시 30분에 끝난다. 자정은 넘기지 않는다
  assertEquals([ends(gridHours([{ minutes: 21 * 60 + 30 }])), ends(gridHours([{ minutes: 23 * 60 + 30 }]))], [[9, 22], [9, 23]])
})
