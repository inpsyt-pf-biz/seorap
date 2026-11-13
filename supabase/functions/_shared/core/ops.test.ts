import { assertEquals } from '@std/assert'
import { linkSendBlock, openDuringMaintenance } from './ops.ts'

Deno.test('링크 발송: 비상 발송함에 든 주문은 정지를 풀어도 보내지 않는다', () => {
  assertEquals(linkSendBlock({ paused: false, linkSentAt: null, emergencySentAt: '2026-11-11T01:00:00Z' }), 'emergency_sent')
  assertEquals(linkSendBlock({ paused: true, linkSentAt: null, emergencySentAt: '2026-11-11T01:00:00Z' }), 'emergency_sent')
})

Deno.test('링크 발송: 이미 보냈으면 다시 보내지 않고, 정지 중이면 대기, 아니면 보낸다', () => {
  assertEquals(linkSendBlock({ paused: false, linkSentAt: '2026-11-11T01:00:00Z', emergencySentAt: null }), 'already_sent')
  assertEquals(linkSendBlock({ paused: true, linkSentAt: null, emergencySentAt: null }), 'paused')
  assertEquals(linkSendBlock({ paused: false, linkSentAt: null, emergencySentAt: null }), null)
})

Deno.test('점검 중: 운영 화면·개발용 발신함·도움말만 열어 둔다', () => {
  assertEquals(openDuringMaintenance('help'), true)
  assertEquals(openDuringMaintenance('terms/privacy'), true)
  assertEquals(openDuringMaintenance('ops/state'), true)
  assertEquals(openDuringMaintenance('dev/outbox'), true)
  assertEquals(openDuringMaintenance('entry'), false)
  assertEquals(openDuringMaintenance('box'), false)
})
