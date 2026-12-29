import { assertEquals } from '@std/assert'
import { addDays, dayDiff } from './dateRange.ts'

Deno.test('날 옮기기와 날 수(해·달 경계)', () => {
  assertEquals([addDays('2026-12-30', 3), addDays('2027-03-01', -1)], ['2027-01-02', '2027-02-28'])
  assertEquals([dayDiff('2026-12-30', '2027-01-02'), dayDiff('2027-01-02', '2027-01-02'), dayDiff('2027-01-02', '2026-12-30')], [3, 0, -3])
})
