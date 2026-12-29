import { assertEquals } from '@std/assert'
import { addWorkdays, contactDue } from './workdays.ts'

Deno.test('연락 기한: 신청한 다음 날부터 영업일 7일, 주말과 성탄절을 뺀다', () => {
  assertEquals(contactDue('2026-12-21T10:00:00+09:00'), '2026-12-31')
  // 금요일 밤에 신청하면 월요일이 1일째
  assertEquals(contactDue('2026-12-04T23:50:00+09:00'), '2026-12-15')
  // 한국 날짜로 센다: 세계 표준시로는 아직 20일
  assertEquals(contactDue('2026-12-20T16:00:00Z'), '2026-12-31')
})

Deno.test('영업일: 설 연휴와 대체공휴일을 건너뛰고, 해가 바뀌어도 이어진다', () => {
  assertEquals(addWorkdays('2027-02-05', 1), '2027-02-10')
  assertEquals(addWorkdays('2027-04-30', 1), '2027-05-04')
  assertEquals(addWorkdays('2026-12-31', 1), '2027-01-04')
})

Deno.test('영업일: 공휴일 목록이 아직 없는 해에 걸리면 알 수 없다', () => {
  assertEquals(addWorkdays('2027-12-30', 1), '2027-12-31')
  assertEquals(addWorkdays('2027-12-30', 2), null)
})
