import { assertEquals } from '@std/assert'
import { bookingOf, bookingWhen, changeUntil, opensTests, testDue, testDueDay, type CounselSessionRow, WAITING } from './counselBooking.ts'

const P = '00000000-0000-4000-8000-000000000001'
const row = (o: Partial<CounselSessionRow>): CounselSessionRow =>
  ({ purchase_id: P, seq: 1, status: 'unassigned', scheduled_at: null, center_name: null, ...o })

Deno.test('예약 상태: 회차가 없거나 배정·요청 단계면 대기', () => {
  assertEquals(bookingOf([]), WAITING)
  assertEquals(bookingOf([row({})]).state, 'waiting')
  // 센터에 배정(예약 요청)됐어도 고객에게는 아직 센터 이름을 보이지 않는다
  assertEquals(bookingOf([row({ status: 'requested', center_name: '마음숲 상담센터', center_phone: '02-0000-0000', center_address: '서울' })]), WAITING)
  assertEquals(bookingOf([row({ status: 'cancelled' }), row({ seq: 2, preferred_schedule: '평일 저녁 / 희망일: 1월 6일(수) / 대면', preferred_method: '대면', first_contact: false })]),
    { ...WAITING, schedule: { times: '평일 저녁', wish: '1월 6일(수)', call: null }, firstContact: false })
  assertEquals(bookingOf([row({ first_contact: true, preferred_schedule: '시간은 고르지 않음 / 1월 4일부터' })]), { ...WAITING, schedule: { times: '1월 4일부터', wish: null, call: null }, firstContact: true })
  assertEquals(bookingOf([row({ status: 'cancelled' }), row({ seq: 2, status: 'unable', center_name: 'X' })]).state, 'waiting')
})

Deno.test('예약 상태: 확정된 회차가 있으면 확정, 여럿이면 가장 이른 일시', () => {
  const b = bookingOf([
    row({ seq: 1, status: 'confirmed', scheduled_at: '2026-12-03T05:00:00Z', center_name: '가' }),
    row({ seq: 2, status: 'confirmed', scheduled_at: '2026-11-26T05:00:00Z', center_name: '나' }),
  ], new Date('2026-11-20T00:00:00Z'))
  assertEquals(b, { ...WAITING, state: 'confirmed', scheduledAt: '2026-11-26T05:00:00Z', centerName: '나' })
  // 지난 상담을 아직 완료로 바꾸지 않았어도 앞으로 할 상담을 보인다. 상담하는 동안에는 그 상담을 보인다
  const two = (now: string) => bookingOf([
    row({ seq: 1, status: 'confirmed', scheduled_at: '2027-01-06T10:00:00Z', duration_min: 90 }), row({ seq: 2, status: 'confirmed', scheduled_at: '2027-01-13T10:00:00Z' }),
  ], new Date(now)).scheduledAt
  assertEquals([two('2027-01-06T11:29:00Z'), two('2027-01-06T11:30:00Z'), two('2027-01-20T00:00:00Z')], ['2027-01-06T10:00:00Z', '2027-01-13T10:00:00Z', '2027-01-13T10:00:00Z'])
})

Deno.test('예약 상태: 모두 취소했으면 취소. 회차를 읽지 못했으면 대기', () => {
  assertEquals(bookingOf([row({ status: 'cancelled' }), row({ seq: 2, status: 'cancelled', preferred_schedule: '평일 저녁' })]), { ...WAITING, state: 'cancelled' })
  assertEquals(bookingOf([]).state, 'waiting')
})

Deno.test('예약 상태: 확정된 회차의 길이, 방식, 센터 안내를 함께 넘긴다', () => {
  const at = '2026-11-26T05:00:00Z'
  assertEquals(
    bookingOf([row({ status: 'confirmed', scheduled_at: at, center_name: '가', duration_min: 90, method: 'offline', center_address: '서울', center_phone: '02-0000-0000' })]),
    { state: 'confirmed', scheduledAt: at, durationMin: 90, method: 'offline', centerName: '가', address: '서울', phone: '02-0000-0000', schedule: null, firstContact: null },
  )
})

Deno.test('예약 상태: 상담을 마친 회차만 있으면 완료, 확정이 남아 있으면 확정이 먼저, 잡을 회차가 남아 있으면 대기', () => {
  const done = row({ status: 'completed', scheduled_at: '2026-11-26T05:00:00Z', center_name: '가' })
  assertEquals(bookingOf([done]), { ...WAITING, state: 'completed', scheduledAt: '2026-11-26T05:00:00Z', centerName: '가' })
  assertEquals(bookingOf([done, row({ seq: 2, status: 'cancelled' })]).state, 'completed')
  // 맡을 센터를 다시 찾는 중(unable)도 상담이 남은 것이다
  for (const status of ['unassigned', 'requested', 'unable']) assertEquals(bookingOf([done, row({ seq: 2, status })]).state, 'waiting', status)
  assertEquals(bookingOf([done, row({ seq: 2, status: 'confirmed', scheduled_at: '2026-12-10T05:00:00Z', center_name: '가' })]).state, 'confirmed')
})

Deno.test('검사가 열리는 상태: 확정이나 완료된 회차가 하나라도 있을 때', () => {
  assertEquals([opensTests([]), opensTests([row({}), row({ seq: 2, status: 'requested' })])], [false, false])
  assertEquals(opensTests([row({ status: 'confirmed' })]), true)
  // 첫 상담을 마치고 다음 회차를 기다리는 때에 서랍을 처음 열어도 검사가 열린다
  assertEquals(opensTests([row({ status: 'completed' }), row({ seq: 2 })]), true)
})

Deno.test('검사 마감일과 날짜를 바꿀 수 있는 때는 지나면 말하지 않는다', () => {
  const at = '2027-01-06T10:00:00Z'
  assertEquals([testDue(at, new Date('2027-01-03T23:59:00+09:00')), testDue(at, new Date('2027-01-04T00:00:00+09:00'))], ['1월 3일(일)', null])
  assertEquals([changeUntil(at, new Date('2027-01-05T15:59:00+09:00')), changeUntil(at, new Date('2027-01-05T16:00:00+09:00'))], ['1월 5일(화) 오후 4시', null])
})

Deno.test('예약 일시 문구는 한국 시간, 정각이면 분을 뺀다', () => {
  assertEquals(bookingWhen('2026-11-26T05:00:00Z'), '11월 26일(목) 오후 2시')
  assertEquals(bookingWhen('2026-11-26T05:30:00Z'), '11월 26일(목) 오후 2시 30분')
  assertEquals(bookingWhen('2026-11-26T01:00:00Z'), '11월 26일(목) 오전 10시')
  assertEquals(bookingWhen('2026-11-26T03:00:00Z'), '11월 26일(목) 오후 12시')
  // 한국 시간으로 날짜가 넘어가는 경우
  assertEquals(bookingWhen('2026-11-25T23:00:00Z'), '11월 26일(목) 오전 8시')
})

Deno.test('검사 완료 권장일은 상담일(한국 시간) 3일 전', () => {
  assertEquals(testDueDay('2026-11-26T05:00:00Z'), '11월 23일(월)')
  assertEquals(testDueDay('2026-12-02T01:00:00Z'), '11월 29일(일)')
  assertEquals(testDueDay('2026-11-25T23:00:00Z'), '11월 23일(월)')
})
