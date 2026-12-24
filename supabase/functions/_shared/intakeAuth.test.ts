import { assertEquals } from '@std/assert'
import { signIntake, verifyIntake } from './intakeAuth.ts'

const SECRET = 's'.repeat(64)
const NOW = Date.parse('2026-12-24T09:00:00Z')
const ts = String(NOW / 1000)
const body = '{"orderNo":"1"}'

Deno.test('verifyIntake: 맞는 서명만 통과한다. 본문·시각·비밀값이 하나라도 다르면 거절', async () => {
  const sig = await signIntake(SECRET, ts, body)
  assertEquals(await verifyIntake(SECRET, ts, sig, body, NOW), true)
  assertEquals(await verifyIntake(SECRET, ts, sig, body + ' ', NOW), false)
  assertEquals(await verifyIntake(SECRET, String(NOW / 1000 + 1), sig, body, NOW), false)
  assertEquals(await verifyIntake('x'.repeat(64), ts, sig, body, NOW), false)
  for (const bad of [null, '', 'zz', sig.slice(2)]) assertEquals(await verifyIntake(SECRET, ts, bad, body, NOW), false, String(bad))
})

Deno.test('verifyIntake: 5분보다 오래됐거나 앞선 요청은 서명이 맞아도 거절', async () => {
  const sig = await signIntake(SECRET, ts, body)
  assertEquals(await verifyIntake(SECRET, ts, sig, body, NOW + 299_000), true)
  assertEquals(await verifyIntake(SECRET, ts, sig, body, NOW + 301_000), false)
  assertEquals(await verifyIntake(SECRET, ts, sig, body, NOW - 301_000), false)
  for (const t of [null, '', 'abc', '1e9']) assertEquals(await verifyIntake(SECRET, t, sig, body, NOW), false, String(t))
})

Deno.test('verifyIntake: 비밀값이 없거나 짧으면 언제나 닫힌다', async () => {
  for (const secret of [undefined, '', 'short']) {
    assertEquals(await verifyIntake(secret, ts, await signIntake(secret || 'x', ts, body), body, NOW), false, String(secret))
  }
})

Deno.test('signIntake: 규격 = HMAC-SHA256(비밀값, "시각.본문")의 16진수 (IT가 같은 값을 만들 수 있어야 한다)', async () => {
  // 기대값은 openssl 로 따로 계산했다: printf '1790000000.{"orderNo":"1"}' | openssl dgst -sha256 -hmac <s 64개>
  assertEquals(await signIntake(SECRET, '1790000000', body), '0504759af04b43a2141791b9fc9434fb19673b654b02352a124f59a22de57fae')
})
