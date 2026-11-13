import { assert, assertEquals } from '@std/assert'
import { adminDb, Client, fastOtp, tokenFor } from './helpers.ts'

await fastOtp()

// 서랍 운영(퇴로) 화면의 서버 쪽 (11-11). 시험은 가짜 상담 원장(counsel_mode = mock)의 직원 토큰 둘을 쓴다
const as = (token?: string) => {
  const c = new Client()
  if (token) c.headers = { 'x-counsel-token': token }
  return c
}
const HQ = 'mock-hq-admin'
const SN_ORDER = '2026110500017' // 링크는 보냈지만 들어온 적 없는 서랍
const SP_ORDER = '2026110600018' // 링크 발송 전
const reset = async () => {
  await adminDb().from('settings').delete().in('key', ['link_send_paused', 'maintenance_mode'])
  await adminDb().from('orders').update({ emergency_sent_at: null, emergency_sent_by: null }).in('external_order_id', [SN_ORDER, SP_ORDER])
  // 다른 시험 파일이 SN 으로 들어왔을 수 있다 → "들어온 적 없음"으로 되돌린다
  const { data } = await adminDb().from('orders').select('recipient_id').eq('external_order_id', SN_ORDER).single()
  await adminDb().from('recipients').update({ last_login_at: null }).eq('id', data!.recipient_id)
}

Deno.test('운영: 토큰이 없거나, 모르는 토큰이거나, 본사 관리자가 아니면 아무것도 열리지 않는다', async () => {
  for (const token of [undefined, 'nope', 'mock-center']) {
    for (const [path, body] of [['ops/state', undefined], ['ops/switch', { key: 'link_send_paused', on: true }], ['ops/emergency/mark', { orderIds: [crypto.randomUUID()] }]] as const) {
      const r = await as(token).call(path, body)
      assertEquals([r.status, r.body.error?.code], [403, 'FORBIDDEN'], `${token} ${path}`)
    }
  }
  const rows = (await adminDb().from('settings').select('key').eq('key', 'link_send_paused')).data
  assertEquals(rows, [])
})

Deno.test('운영: 비상 발송 목록은 아직 코드에 닿지 못한 주문만, 고객 이름·번호 없이 준다', async () => {
  await reset()
  const r = await as(HQ).call('ops/state')
  assertEquals(r.status, 200, JSON.stringify(r.body))
  assertEquals([r.body.linkSendPaused.on, r.body.maintenanceMode.on], [false, false])
  const byNo = new Map(r.body.emergency.map((e: { orderNo: string }) => [e.orderNo, e]))
  assertEquals((byNo.get(SN_ORDER) as { state: string }).state, 'unopened')
  assertEquals((byNo.get(SP_ORDER) as { state: string }).state, 'unsent')
  const sp = byNo.get(SP_ORDER) as Record<string, unknown>
  assertEquals([sp.productOrderNos, sp.productNames, sp.quantity], [[`${SP_ORDER}01`], ['GOLDEN 성격유형검사'], 1])
  // 서랍에 들어온 적 있는 S1, 발급 실패뿐인 S7 은 대상이 아니다
  assertEquals([byNo.has('2026102200001'), byNo.has('2026102200012')], [false, false])
  // 줄에 든 칸은 이것뿐이다 (이름·번호 칸이 생기면 이 시험이 막는다)
  assertEquals(Object.keys(sp).sort(), ['isTest', 'orderId', 'orderNo', 'paidAt', 'productNames', 'productOrderNos', 'quantity', 'state'])
  const text = JSON.stringify(r.body)
  for (const pii of ['신사임당', '이율곡', '4040', '0104040']) assert(!text.includes(pii), pii)
})

Deno.test('운영: 발송 정지 스위치를 켜고 끄면 누가 언제 바꿨는지 남는다', async () => {
  await reset()
  const on = await as(HQ).call('ops/switch', { key: 'link_send_paused', on: true })
  assertEquals(on.status, 200, JSON.stringify(on.body))
  assertEquals([on.body.linkSendPaused.on, on.body.linkSendPaused.updatedBy], [true, '가짜 본사 관리자'])
  assert(on.body.linkSendPaused.updatedAt)
  // 발송 정지는 고객 화면을 막지 않는다
  assertEquals((await new Client().call('entry', { token: tokenFor('S1') })).status, 200)
  const off = await as(HQ).call('ops/switch', { key: 'link_send_paused', on: false })
  assertEquals(off.body.linkSendPaused.on, false)
  for (const body of [{ key: 'counsel_mode', on: true }, { key: 'link_send_paused', on: 'yes' }, { on: true }]) {
    assertEquals((await as(HQ).call('ops/switch', body)).status, 422, JSON.stringify(body))
  }
  await reset()
})

Deno.test('운영: 화면 점검을 켜면 고객 화면은 모두 MAINTENANCE, 운영 화면은 열려 있다', async () => {
  await reset()
  try {
    assertEquals((await as(HQ).call('ops/switch', { key: 'maintenance_mode', on: true })).status, 200)
    for (const [path, body] of [['entry', { token: tokenFor('S1') }], ['login', { name: '홍길동', phone: '010-1234-5678', pin: '135792' }], ['box', undefined]] as const) {
      const r = await new Client().call(path, body)
      assertEquals([r.status, r.body.error?.code], [503, 'MAINTENANCE'], path)
    }
    assertEquals((await as(HQ).call('ops/state')).body.maintenanceMode.on, true)
  } finally {
    await as(HQ).call('ops/switch', { key: 'maintenance_mode', on: false })
  }
  assertEquals((await new Client().call('entry', { token: tokenFor('S1') })).status, 200)
  await reset()
})

Deno.test('운영: 비상 발송함 표시를 하면 목록에서 빠지고, 두 번 표시해도 한 번만 남는다', async () => {
  await reset()
  const before = (await as(HQ).call('ops/state')).body.emergency as { orderId: string; orderNo: string }[]
  const sp = before.find((e) => e.orderNo === SP_ORDER)!
  const r = await as(HQ).call('ops/emergency/mark', { orderIds: [sp.orderId] })
  assertEquals([r.status, r.body.marked], [200, 1], JSON.stringify(r.body))
  assertEquals(r.body.emergency.some((e: { orderNo: string }) => e.orderNo === SP_ORDER), false)
  assertEquals(r.body.emergency.some((e: { orderNo: string }) => e.orderNo === SN_ORDER), true)
  const row = (await adminDb().from('orders').select('emergency_sent_at, emergency_sent_by').eq('id', sp.orderId).single()).data
  assert(row?.emergency_sent_at)
  assertEquals(row?.emergency_sent_by, '가짜 본사 관리자')
  assertEquals((await as(HQ).call('ops/emergency/mark', { orderIds: [sp.orderId] })).body.marked, 0)
  for (const body of [{ orderIds: [] }, { orderIds: ['not-a-uuid'] }, { orderIds: 'x' }, {}]) {
    assertEquals((await as(HQ).call('ops/emergency/mark', body)).status, 422, JSON.stringify(body))
  }
  await reset()
})
