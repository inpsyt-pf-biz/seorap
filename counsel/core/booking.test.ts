import { assertEquals } from '@std/assert'
import {
  birthText, bookingWarnings, busyBlocks, canPick, changeUntil, contactBy, dayText, firstWeek, fitText, freeTime, gridHours, isFree, methodFromPreference, minutesText, mondayOf, overlaps, preferredMethodText, slotIso, slotOf, splitSchedule, testDue, weekOf, weekText,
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
  assertEquals(splitSchedule('평일 저녁, 토요일 오전 / 1월 6일부터 / 상관없음 / 연락: 평일 저녁', '상관없음', 1), { available: '평일 저녁, 토요일 오전, 1월 6일부터', call: '평일 저녁', wish: null })
  assertEquals(splitSchedule('평일 저녁 / 연락: 상관없음', null, 1), { available: '평일 저녁', call: '언제든 괜찮아요', wish: null })
  assertEquals(splitSchedule('평일 저녁 / 희망일: 1월 6일(수) / 대면 / 연락: 평일 저녁', '대면', 1), { available: '평일 저녁', call: '평일 저녁', wish: '1월 6일(수)' })
  // 희망 상담일은 첫 상담으로 고른 날이다
  assertEquals(splitSchedule('평일 저녁 / 희망일: 1월 6일(수)', null, 2), { available: '평일 저녁', call: null, wish: null })
  // 직접 적은 글은 그대로 둔다. 방식과 같은 말이어도 가능한 때로 적은 것이다
  assertEquals(splitSchedule('상관없음', '상관없음', 1), { available: '상관없음', call: null, wish: null })
  assertEquals([splitSchedule(null, null, 1), splitSchedule('', '대면', 1)], [{ available: null, call: null, wish: null }, { available: null, call: null, wish: null }])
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

Deno.test('처음 보여 주는 주: 희망한 날이 든 주. 지났거나 잡을 수 없는 날이면 내일이 든 주', () => {
  const now = new Date('2026-12-29T10:00:00+09:00')
  assertEquals(['2027-01-06', '2026-12-29', '2026-12-01', '2028-01-05', null].map((d) => firstWeek(now, d)), ['2027-01-04', '2026-12-28', '2026-12-28', '2026-12-28', '2026-12-28'])
})

const cells = (...c: [string, string, string][]) => ({ cells: c.map(([day, slot, hours]) => ({ day, slot, hours })), start_date: null, wish_date: null })

Deno.test('가능한 때: 고른 칸을 요일과 시각으로 바꿔 시간표에 칠한다', () => {
  const f = freeTime(cells(['평일', '저녁', '18~21시'], ['토요일', '오전', '9~12시']))!
  const free = (day: string, h: number) => isFree(f, day, h * 60)
  // 수요일 저녁 6시부터 8시 30분 칸까지, 토요일은 오전만, 일요일은 없다
  assertEquals([17.5, 18, 20.5, 21].map((h) => free('2027-01-06', h)), [false, true, true, false])
  assertEquals([free('2027-01-09', 9), free('2027-01-09', 11.5), free('2027-01-09', 12), free('2027-01-10', 10)], [true, true, false, false])
  // 언제부터 된다고 한 날 앞은 칠하지 않는다
  const later = freeTime({ ...cells(['평일', '저녁', '18~21시']), start_date: '2027-01-06' })!
  assertEquals([isFree(later, '2027-01-05', 18 * 60), isFree(later, '2027-01-06', 18 * 60)], [false, true])
})

Deno.test('가능한 때: 어드민에서 고친 요일과 시간도 읽고, 읽을 수 없으면 하나도 칠하지 않는다', () => {
  const span = (day: string, slot: string, hours: string) => freeTime(cells([day, slot, hours]))?.spans.map((s) => [s.weekday, s.from / 60, s.to / 60])
  assertEquals(span('주말', '낮', '10시~오후 5시'), [[6, 10, 17], [0, 10, 17]])
  assertEquals(span('월·수요일', '저녁', '6~9시'), [[1, 18, 21], [3, 18, 21]])
  assertEquals([span('금', '오후', '12~6시'), span('금', '오전', '오전 9시~12시'), span('금', '밤', '9:30~12시')], [[[5, 12, 18]], [[5, 9, 12]], [[5, 21.5, 24]]])
  // 이름이 두 낱말인 시간대. 예전에 첫 낱말만 이름으로 나눠 둔 것도 읽는다
  assertEquals([span('금', '늦은 저녁', '8~10시'), span('금', '늦은', '저녁 8~10시')], [[[5, 20, 22]], [[5, 20, 22]]])
  const days = (label: string) => freeTime(cells([label, '저녁', '18~21시']))?.spans.map((s) => s.weekday)
  assertEquals([days('월~금'), days('주중'), days('금~일요일'), days('평일, 토요일'), days('평일·월')], [[1, 2, 3, 4, 5], [1, 2, 3, 4, 5], [5, 6, 0], [1, 2, 3, 4, 5, 6], [1, 2, 3, 4, 5]])
  assertEquals([days('평일(월~금)'), days('월~'), days('')], [undefined, undefined, undefined])
  assertEquals([span('격주 토요일', '오전', '9~12시'), span('토요일', '저녁', '7시 이후'), span('토요일', '저녁', '')], [undefined, undefined, undefined])
  // 오전인지 오후인지 알 수 없는 시간은 짐작하지 않는다. 12시를 넘는 끝 시각이 있으면 24시간으로 적은 것이다
  assertEquals([span('금', '낮', '1시~오후 5시'), span('금', '점심', '12시~오후 2시'), span('금', '낮', '9~22시')], [undefined, [[5, 12, 14]], [[5, 9, 22]]])
  assertEquals([['낮', '1~5시'], ['점심', '12~2시'], ['야간', '7~10시'], ['심야', '10~12시']].map(([s, h]) => span('금', s, h)), [undefined, undefined, undefined, undefined])
  assertEquals([span('금', '종일', '9~18시'), span('금', '점심', '12~14시'), span('금', '아침', '7~9시'), span('금', '낮', '오후 1~5시')], [[[5, 9, 18]], [[5, 12, 14]], [[5, 7, 9]], [[5, 13, 17]]])
  assertEquals(freeTime(cells(['평일', '저녁', '18~21시'], ['공휴일', '저녁', '18~21시'])), null)
  assertEquals([freeTime(null), freeTime(cells())], [null, null])
})

Deno.test('고른 시간이 고객의 답과 맞는지 말한다. 글로만 받은 신청서면 말하지 않는다', () => {
  const f = freeTime(cells(['평일', '저녁', '18~21시']))
  const say = (day: string, h: number) => fitText(f, '2027-01-06', day, h * 60)
  assertEquals([say('2027-01-06', 19), say('2027-01-07', 19), say('2027-01-06', 15), say('2027-01-07', 15)], [
    '고객이 희망한 날이고, 가능하다고 한 시간이에요', '고객이 가능하다고 한 시간이에요', '고객이 희망한 날이지만, 가능하다고 한 시간은 아니에요', '고객이 가능하다고 한 시간이 아니에요',
  ])
  assertEquals(fitText(null, '2027-01-06', '2027-01-06', 900), null)
})

Deno.test('확정하기 전에 다시 묻는 것: 겹치는 상담, 모자란 검사 기간, 가능하다고 하지 않은 시간', () => {
  const free = freeTime(cells(['평일', '저녁', '18~21시']))
  const booked = [{ id: '가', name: '강예은', scheduledAt: '2027-01-06T15:00:00+09:00' }]
  const ask = (time: string, over = {}) => bookingWarnings({ at: `${time}:00+09:00`, free, booked, testsPending: true, ...over }, new Date('2026-12-29T10:00:00+09:00'))
  assertEquals(ask('2027-01-06T19:00'), [])
  assertEquals(ask('2027-01-07T15:00'), ['고객이 가능하다고 한 때와 달라요. 통화에서 정한 시간이 맞나요?'])
  assertEquals(ask('2027-01-06T15:00'), ['이 시간에 강예은 님 상담이 이미 있어요.', '고객이 가능하다고 한 때와도 달라요. 통화에서 정한 시간이 맞나요?'])
  // 한 시간 상담이라 30분 앞뒤도 겹친다. 끝나는 시각부터는 겹치지 않는다
  assertEquals(['14:30', '15:30', '14:00', '16:00'].map((h) => ask(`2027-01-06T${h}`, { free: null })), [
    ['오후 3시에 잡힌 강예은 님 상담과 시간이 겹쳐요.'], ['오후 3시에 잡힌 강예은 님 상담과 시간이 겹쳐요.'], [], [],
  ])
  // 상담 3일 전이 오늘이면 아직 할 수 있다
  assertEquals([ask('2027-01-01T19:00'), ask('2026-12-31T19:00')], [[], ['상담까지 3일이 남지 않아 검사를 마칠 시간이 모자라요.']])
  assertEquals(ask('2026-12-31T19:00', { testsPending: false }), [])
})

Deno.test('연락 기한: 처음 연락하는 건에만 있고, 지났으면 지났다고 알린다', () => {
  const s = { first_contact: true, submitted_at: '2026-12-21T10:00:00+09:00' }
  assertEquals(contactBy(s, new Date('2026-12-31T23:00:00+09:00')), { date: '12월 31일(목)', late: false })
  assertEquals(contactBy(s, new Date('2027-01-01T00:10:00+09:00')), { date: '12월 31일(목)', late: true })
  assertEquals(contactBy({ ...s, first_contact: false }, new Date('2026-12-22T10:00:00+09:00')), null)
})
