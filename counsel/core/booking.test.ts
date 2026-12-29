import { assertEquals } from '@std/assert'
import {
  birthText, bookingWarnings, busyBlocks, canPick, changeUntil, contactBy, dayText, durationText, firstWeek, fitText, freeTime, freeUntil, gridHours, isFree, maxDuration, methodFromPreference, minutesText, mondayOf, overlaps, preferredMethodText, sessionWhen, slotIso, slotOf, splitSchedule, testDue, weekOf, weekText, callWhen, sessionSpan, tidyWhen,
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

Deno.test('상담 길이: 끝나는 시각까지 말하고, 낮 12시를 넘기면 오전 오후를 다시 적는다', () => {
  assertEquals([30, 60, 90, 120, 480].map(durationText), ['30분', '1시간', '1시간 30분', '2시간', '8시간'])
  const say = (time: string, min: number | null) => sessionWhen(`2027-01-06T${time}:00+09:00`, min, new Date('2026-12-29T10:00:00+09:00'))
  assertEquals([say('19:00', 120), say('11:00', 120), say('11:30', 30), say('12:00', 90), say('22:30', 90), say('19:00', null)], [
    '1월 6일(수) 오후 7시~9시 (2시간)', '1월 6일(수) 오전 11시~오후 1시 (2시간)', '1월 6일(수) 오전 11시 30분~오후 12시 (30분)', '1월 6일(수) 오후 12시~1시 30분 (1시간 30분)', '1월 6일(수) 오후 10시 30분~자정 (1시간 30분)', '1월 6일(수) 오후 7시',
  ])
  // 반년 넘게 떨어진 날은 어느 해인지도 적는다
  assertEquals([60, null].map((min) => sessionWhen('2026-01-06T19:00:00+09:00', min, new Date('2026-12-29T10:00:00+09:00'))), ['2026년 1월 6일(화) 오후 7시~8시 (1시간)', '2026년 1월 6일(화) 오후 7시'])
  // 8시간까지, 자정은 넘기지 않는다
  assertEquals([9, 16, 22.5].map((h) => maxDuration(h * 60)), [480, 480, 90])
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
  assertEquals(splitSchedule('시간은 고르지 않음 / 1월 4일부터', null, 1).available, '시간은 고르지 않음, 1월 4일부터')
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
  const at = (id: string, day: string, time: string, duration = 60) => ({ id, name: id, scheduledAt: `${day}T${time}:00+09:00`, duration })
  const blocks = busyBlocks([
    at('나', '2027-01-06', '15:30'), at('가', '2027-01-06', '15:00'), at('다', '2027-01-06', '16:00'), at('라', '2027-01-06', '19:00'), at('마', '2027-01-13', '15:00'),
  ], weekOf('2027-01-04'))
  assertEquals(blocks.map((b) => [b.id, b.lane, b.lanes]), [['가', 0, 2], ['나', 1, 2], ['다', 0, 2], ['라', 0, 1]])
  // 이어서 겹친 셋은 한 묶음이라 함께 줄어든다
  assertEquals(blocks.map((b) => b.group), [1, 1, 1, 2])
  // 한 시간 상담이 두 칸을 차지한다. 끝나는 시각부터는 비어 있다
  assertEquals([15 * 60, 19 * 60 + 30, 20 * 60, 18 * 60 + 30].map((m) => overlaps(blocks, '2027-01-06', m)?.id), ['가', '라', undefined, undefined])
  // 두 시간 상담은 두 시간만큼 자리를 차지한다
  const long = busyBlocks([at('가', '2027-01-06', '15:00', 120), at('나', '2027-01-06', '16:30', 30)], weekOf('2027-01-04'))
  assertEquals(long.map((b) => [b.id, b.lane, b.lanes]), [['가', 0, 2], ['나', 1, 2]])
  assertEquals([120, 150].map((min) => overlaps(long, '2027-01-06', 13 * 60, min)?.id), [undefined, '가'])
})

Deno.test('시간표 시각: 평소 오전 9시부터 오후 9시 줄까지, 밖에 잡힌 상담이 있으면 늘린다', () => {
  const ends = (h: number[]) => [h[0], h.at(-1)]
  assertEquals(ends(gridHours([])), [9, 21])
  assertEquals(ends(gridHours([{ minutes: 7 * 60 + 30, duration: 60 }, { minutes: 22 * 60, duration: 60 }])), [7, 22])
  // 오후 9시 30분 상담은 10시 30분에 끝난다. 자정은 넘기지 않는다
  assertEquals([ends(gridHours([{ minutes: 21 * 60 + 30, duration: 60 }])), ends(gridHours([{ minutes: 20 * 60, duration: 240 }]))], [[9, 22], [9, 23]])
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
  // 이어진 시간대는 하나로 본다. 저녁까지 된다고 했으면 오후에 시작한 상담도 밤 9시까지다
  const long = freeTime(cells(['평일', '오전', '9~12시'], ['평일', '저녁', '18~21시'], ['평일', '오후', '12~18시'], ['토요일', '오전', '9~12시']))!
  assertEquals([freeUntil(long, '2027-01-06', 17 * 60), freeUntil(long, '2027-01-09', 10 * 60)], [21 * 60, 12 * 60])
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
  const say = (day: string, h: number) => fitText(f, '2027-01-06', day, h * 60, 60)
  assertEquals([say('2027-01-06', 19), say('2027-01-07', 19), say('2027-01-06', 15), say('2027-01-07', 15)], [
    '고객이 희망한 날이고, 가능하다고 한 시간이에요', '고객이 가능하다고 한 시간이에요', '고객이 희망한 날이지만, 가능하다고 한 시간은 아니에요', '고객이 가능하다고 한 시간이 아니에요',
  ])
  assertEquals([say('2027-01-06', 20.5), say('2027-01-07', 20.5)], ['고객이 희망한 날이지만, 가능하다고 한 시간보다 늦게 끝나요', '고객이 가능하다고 한 시간보다 늦게 끝나요'])
  assertEquals(fitText(null, '2027-01-06', '2027-01-06', 900, 60), null)
})

Deno.test('확정하기 전에 다시 묻는 것: 겹치는 상담, 모자란 검사 기간, 가능하다고 하지 않은 시간', () => {
  const free = freeTime(cells(['평일', '저녁', '18~21시']))
  const booked = [{ id: '가', name: '강예은', scheduledAt: '2027-01-06T15:00:00+09:00', duration: 120 }]
  const ask = (time: string, over = {}) => bookingWarnings({ at: `${time}:00+09:00`, duration: 60, free, booked, testsPending: true, ...over }, new Date('2026-12-29T10:00:00+09:00'))
  assertEquals(ask('2027-01-06T19:00'), [])
  assertEquals(ask('2027-01-07T15:00'), ['고객이 가능하다고 한 때와 달라요. 통화에서 정한 시간이 맞나요?'])
  assertEquals(ask('2027-01-06T15:00'), ['이 시간에 강예은 님 상담이 이미 있어요.', '고객이 가능하다고 한 때와도 달라요. 통화에서 정한 시간이 맞나요?'])
  // 두 상담의 실제 길이로 견준다. 끝나는 시각부터는 겹치지 않는다
  const near = ['오후 3시~5시에 잡힌 강예은 님 상담과 시간이 겹쳐요.']
  assertEquals(['14:30', '16:30', '14:00', '17:00'].map((h) => ask(`2027-01-06T${h}`, { free: null })), [near, near, [], []])
  assertEquals(ask('2027-01-06T14:00', { free: null, duration: 90 }), near)
  // 시작은 맞지만 가능하다고 한 시간보다 늦게 끝나면 끝나는 시간을 확인하게 한다
  assertEquals([60, 90, 120].map((duration) => ask('2027-01-06T19:30', { duration })), [[], [], ['고객이 가능하다고 한 때는 오후 9시까지예요. 끝나는 시간이 맞나요?']])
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

Deno.test('전화한 때는 오늘이면 오늘이라고 적고, 좁은 화면에서는 날짜와 시각, 길이 사이에서만 줄이 바뀐다', () => {
  const now = new Date('2026-12-29T10:00:00+09:00')
  assertEquals([callWhen('2026-12-29T03:20:00Z', now), callWhen('2026-12-28T09:20:00Z', now)], ['오늘 오후 12시 20분', '12월 28일(월) 오후 6시 20분'])
  assertEquals(sessionSpan('2027-01-06T19:30:00+09:00', 90, now), '1월 6일(수) 오후 7시 30분~9시')
  assertEquals(sessionSpan('2027-01-06T19:30:00+09:00', null, now), '1월 6일(수) 오후 7시 30분')
  assertEquals(tidyWhen('1월 6일(수) 오후 7시 30분~9시 (1시간 30분), 대면').split(' '), ['1월\u00a06일(수)', '오후\u00a07시\u00a030분~9시', '(1시간\u00a030분),', '대면'])
})
