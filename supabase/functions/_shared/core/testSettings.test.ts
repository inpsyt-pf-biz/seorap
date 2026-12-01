import { assertEquals } from '@std/assert'
import { parseTestSetting } from './testSettings.ts'

// 서랍 검사 설정 저장 입력 (12-01). 호칭은 앞뒤 공백을 지우고, 빈 칸 · 같은 호칭은 한 번만 남긴다
const ok = { testItemId: 'PSY-STS-ADULT', allowLaunch: true, allowForward: true, recipientLabels: ['연인', '배우자'] }
Deno.test('검사 설정 입력: 정상', () => {
  assertEquals(parseTestSetting(ok), { ok: true, value: ok })
})
Deno.test('검사 설정 입력: 둘 다 끄면 거부', () => {
  assertEquals(parseTestSetting({ ...ok, allowLaunch: false, allowForward: false }), { ok: false, problem: 'both_off' })
})
Deno.test('검사 설정 입력: 호칭 정리 (공백 · 빈 칸 · 중복)', () => {
  const r = parseTestSetting({ ...ok, recipientLabels: [' 연인 ', '', '연인', '배우자'] })
  assertEquals(r, { ok: true, value: { ...ok, recipientLabels: ['연인', '배우자'] } })
})
Deno.test('검사 설정 입력: 호칭은 12개 · 20자까지', () => {
  assertEquals(parseTestSetting({ ...ok, recipientLabels: Array.from({ length: 13 }, (_, i) => `호칭${i}`) }), { ok: false, problem: 'labels_too_many' })
  assertEquals(parseTestSetting({ ...ok, recipientLabels: ['가'.repeat(21)] }), { ok: false, problem: 'label_too_long' })
})
Deno.test('검사 설정 입력: 모양이 틀리면 거부', () => {
  assertEquals(parseTestSetting({ ...ok, testItemId: '' }), { ok: false, problem: 'invalid' })
  assertEquals(parseTestSetting({ ...ok, allowLaunch: 'yes' }), { ok: false, problem: 'invalid' })
  assertEquals(parseTestSetting({ ...ok, recipientLabels: '연인' }), { ok: false, problem: 'invalid' })
  assertEquals(parseTestSetting(null), { ok: false, problem: 'invalid' })
})
