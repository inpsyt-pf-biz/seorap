import { assertEquals } from '@std/assert'
import { OWNER_CONSENT_VERSION, consentGiven, consentNeeded } from './consent.ts'

Deno.test('서랍 이용 동의: 동의하지 않았거나 옛 판에 동의했으면 다시 묻는다', () => {
  assertEquals(consentNeeded(null), true)
  assertEquals(consentNeeded('2026-01-01'), true)
  assertEquals(consentNeeded(OWNER_CONSENT_VERSION), false)
})

Deno.test('서랍 이용 동의: 요청에 실린 판이 지금 판일 때만 동의로 본다', () => {
  assertEquals(consentGiven(OWNER_CONSENT_VERSION), true)
  assertEquals(consentGiven('2026-01-01'), false)
  assertEquals(consentGiven(true), false)
  assertEquals(consentGiven(undefined), false)
})
