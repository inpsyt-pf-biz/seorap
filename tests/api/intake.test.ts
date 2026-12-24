import { assert, assertEquals, assertNotEquals } from '@std/assert'
import { signIntake } from '../../supabase/functions/_shared/intakeAuth.ts'
import { adminDb, BASE, Client, fastOtp, latestOtp, MOBILE_UA } from './helpers.ts'

await fastOtp()

// 주문 받기 (mvp-build-plan 조각 1). 주문번호·번호·코드는 실행할 때마다 새로 만들어 되풀이해 돌릴 수 있다
const keys = await Deno.readTextFile(Deno.env.get('SEED_KEYS_FILE') ?? 'supabase/functions/.env')
const SECRET = keys.match(/^SEORAP_INTAKE_SECRET=(\S+)/m)?.[1] ?? ''

let seq = 0
const run = String(Date.now())
const uniq = () => `${run}${String(++seq).padStart(4, '0')}`
const newPhone = () => `010${String(crypto.getRandomValues(new Uint32Array(1))[0] % 100_000_000).padStart(8, '0')}`
const code = () => uniq().replace(/(.{4})(?=.)/g, '$1-')
// deno-lint-ignore no-explicit-any
type Any = any
const item = (p: Any = {}): Any => ({
  productOrderNo: uniq(), productName: 'STS 성인 기질검사', optionName: '2매', manageCode: 'STS_CO_SG_Adu2', quantity: 1, paymentAmount: 24000,
  codes: [1, 2].map(() => ({ code: code(), testItemId: 'STS_CO_SG_Adu2', testName: 'STS 6요인 기질검사 - 성인용(확장형)' })), ...p,
})
const order = (p: Any = {}): Any => ({
  orderNo: uniq(), paidAt: '2026-12-24 10:32', recipient: { name: '김민지', phone: newPhone() }, ordererName: '김민지', items: [item()], ...p,
})

async function send(body: unknown, o: { secret?: string; ts?: number; sig?: string | null } = {}) {
  const raw = JSON.stringify(body)
  const ts = String(o.ts ?? Math.floor(Date.now() / 1000))
  const sig = o.sig === undefined ? await signIntake(o.secret ?? SECRET, ts, raw) : o.sig
  const res = await fetch(`${BASE}/intake/order`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Seorap-Timestamp': ts, ...(sig ? { 'X-Seorap-Signature': sig } : {}) },
    body: raw,
  })
  return { status: res.status, body: await res.json() as Any }
}
const orderRow = async (no: string): Promise<Any> =>
  (await adminDb().from('orders').select('*, order_items(*), vouchers(*)').eq('external_order_id', no).maybeSingle()).data
// 고객에게 간 링크: 가짜 발신함의 알림톡 본문에서 꺼낸다 (최근 것부터)
async function sentLinks(phone: string): Promise<string[]> {
  const { data } = await adminDb().from('dev_outbox').select('body').eq('kind', 'alimtalk').eq('to_phone_last4', phone.slice(-4)).order('created_at', { ascending: false })
  return (data ?? []).filter((r) => r.body.includes('t1_box')).map((r) => r.body.match(/\/([A-Za-z0-9]{32})$/)?.[1] ?? '')
}
async function enter(token: string, phone: string): Promise<Client> {
  const c = new Client()
  c.ua = MOBILE_UA
  const e = await c.call('entry', { token })
  assertEquals(e.status, 200, JSON.stringify(e.body))
  const req = await c.call('otp/request', { token, ...(e.body.consentNeeded ? { consentVersion: e.body.consent.version } : {}) })
  assertEquals(req.status, 200, JSON.stringify(req.body))
  const v = await c.call('otp/verify', { token, code: await latestOtp(phone.slice(-4)) })
  assertEquals(v.status, 200, JSON.stringify(v.body))
  return c
}

Deno.test('주문 받기: 서명이 없거나 틀리거나 오래된 요청은 받지 않는다', async () => {
  assert(SECRET.length >= 32, '.env 에 SEORAP_INTAKE_SECRET 이 필요하다')
  const o = order()
  for (const opt of [{ sig: null }, { secret: 'x'.repeat(64) }, { ts: Math.floor(Date.now() / 1000) - 600 }]) {
    const r = await send(o, opt)
    assertEquals([r.status, r.body.error?.code], [403, 'FORBIDDEN'], JSON.stringify(opt))
  }
  assertEquals(await orderRow(o.orderNo), null)
})

Deno.test('주문 받기: 받은 주문의 링크로 들어가 실시하고 전달한다 (처음부터 끝까지)', async () => {
  const o = order()
  const phone = o.recipient.phone
  const r = await send(o)
  assertEquals([r.status, r.body], [200, { received: true, orderNo: o.orderNo }])
  const links = await sentLinks(phone)
  assertEquals(links.length, 1)
  assert((await orderRow(o.orderNo)).link_sent_at)
  const c = await enter(links[0], phone)
  const box = (await c.call('box')).body
  assertEquals([box.ownerName, box.groups.length, box.groups[0].productName], ['김민지', 1, 'STS 성인 기질검사'])
  const lines = box.groups[0].lines
  assertEquals(lines.map((l: Any) => [l.testName, l.unitNo, l.unitsOfTest]), [1, 2].map((n) => ['STS 6요인 기질검사 - 성인용(확장형)', n, 2]))
  const launch = await c.call('voucher/launch', { voucherId: lines[0].voucherId })
  assertEquals(launch.status, 200, JSON.stringify(launch.body))
  assert(JSON.stringify(launch.body).includes(o.items[0].codes[0].code))
  const fwd = await c.call('forward/direct', { voucherId: lines[1].voucherId, clientRequestId: crypto.randomUUID() })
  assertEquals(fwd.status, 200, JSON.stringify(fwd.body))
})

Deno.test('주문 받기: 상담 코드가 있으면 검사를 잠그고 그 코드의 신청서를 띄운다', async () => {
  const o = order({ items: [item({ productName: 'STS 커플상담 패키지', manageCode: 'STS-CPL-R', counselCodes: ['CS-STS-12'] })] })
  assertEquals((await send(o)).status, 200)
  const c = await enter((await sentLinks(o.recipient.phone))[0], o.recipient.phone)
  const box = (await c.call('box')).body
  assertEquals([box.counsel.length, box.counsel[0].submitted, box.counsel[0].testsOpen], [1, false, false])
  assert(box.groups[0].lines.every((l: Any) => !l.status.actions.includes('launch')))
  const f = await c.call('counsel/form', { orderId: box.groups[0].orderId })
  assertEquals(f.status, 200, JSON.stringify(f.body))
})

Deno.test('엣지 1·4: 같은 주문을 다시 보내면 받았다고 답하고 하나만 남는다. 링크도 다시 보내지 않는다', async () => {
  const o = order()
  for (let i = 0; i < 3; i++) assertEquals((await send(o)).body.received, true)
  const row = await orderRow(o.orderNo)
  assertEquals([row.order_items.length, row.vouchers.length, (await sentLinks(o.recipient.phone)).length], [1, 2, 1])
})

Deno.test('엣지 1: 같은 주문이 동시에 다섯 번 와도 하나만 만든다', async () => {
  const o = order()
  const rs = await Promise.all(Array.from({ length: 5 }, () => send(o)))
  assertEquals(rs.map((r) => r.status), [200, 200, 200, 200, 200], JSON.stringify(rs))
  const row = await orderRow(o.orderNo)
  assertEquals([row.order_items.length, row.vouchers.length, (await sentLinks(o.recipient.phone)).length], [1, 2, 1])
})

Deno.test('엣지 2: 같은 상품주문번호인데 코드·수취인이 다르면 거절하고 처음 것을 그대로 둔다', async () => {
  const o = order()
  await send(o)
  const before = await orderRow(o.orderNo)
  const changed = structuredClone(o)
  changed.items[0].codes[0].code = code()
  const other = structuredClone(o)
  other.recipient.phone = newPhone()
  for (const b of [changed, other]) {
    const r = await send(b)
    assertEquals([r.status, r.body.error?.code, r.body.error?.extra?.reason], [409, 'CONFLICT', 'content_differs'])
  }
  assertEquals(await orderRow(o.orderNo), before)
  const { data } = await adminDb().from('events').select('props').eq('name', 'intake_rejected').eq('props->>orderNo', o.orderNo)
  assertEquals(data!.map((d) => d.props.reason), ['content_differs', 'content_differs'])
  assert(!JSON.stringify(data).includes(o.recipient.phone))
})

Deno.test('엣지 3: 상품주문 하나라도 저장하지 못하면 주문 전체를 되돌린다', async () => {
  const first = order()
  await send(first)
  const o = order({ items: [item(), item({ codes: first.items[0].codes })] }) // 두 번째 상품주문의 코드가 이미 다른 주문에 있다
  const r = await send(o)
  assertEquals([r.status, r.body.error?.extra?.reason], [409, 'code_in_use'])
  assertEquals(await orderRow(o.orderNo), null)
  assertEquals(await sentLinks(o.recipient.phone), [])
})

Deno.test('엣지 5: 새 링크 발송을 멈추면 새 주문을 받지 않는다. 이미 받은 주문은 받았다고 답한다', async () => {
  const known = order()
  await send(known)
  await adminDb().from('settings').upsert({ key: 'link_send_paused', value: true })
  try {
    const o = order()
    const r = await send(o)
    assertEquals([r.status, r.body.error?.code, r.body.error?.extra?.reason], [503, 'MAINTENANCE', 'link_send_paused'])
    assertEquals(await orderRow(o.orderNo), null)
    assertEquals((await send(known)).status, 200)
  } finally {
    await adminDb().from('settings').delete().eq('key', 'link_send_paused')
  }
})

Deno.test('엣지 6·7: 같은 번호와 이름의 두 번째 주문은 같은 링크를 다시 보내고, 이름이 다르면 다른 서랍이다', async () => {
  const phone = newPhone()
  await send(order({ recipient: { name: '김민지', phone } }))
  await send(order({ recipient: { name: '김 민지', phone } }))
  const same = await sentLinks(phone)
  assertEquals([same.length, new Set(same).size], [2, 1])
  await send(order({ recipient: { name: '박서준', phone } }))
  const three = await sentLinks(phone)
  assertEquals(three.length, 3)
  assertNotEquals(three[0], same[0])
  const c = await enter(same[0], phone)
  assertEquals((await c.call('box')).body.groups.length, 2)
})

Deno.test('엣지 6: 같은 고객의 서로 다른 주문이 동시에 와도 서랍과 링크는 하나다', async () => {
  const recipient = { name: '김민지', phone: newPhone() }
  const rs = await Promise.all(Array.from({ length: 4 }, () => send(order({ recipient }))))
  assertEquals(rs.map((r) => r.status), [200, 200, 200, 200], JSON.stringify(rs))
  const links = await sentLinks(recipient.phone)
  assertEquals([links.length, new Set(links).size], [4, 1])
})

Deno.test('엣지 8: 같은 주문의 상품주문이 나중에 따로 오면 이어 붙이고 링크를 다시 보낸다', async () => {
  const o = order()
  await send(o)
  const later = { ...o, items: [item({ productName: 'GOLDEN 성격유형검사' })] }
  assertEquals((await send(later)).status, 200)
  const row = await orderRow(o.orderNo)
  assertEquals([row.order_items.length, row.vouchers.length], [2, 4])
  const links = await sentLinks(o.recipient.phone)
  assertEquals([links.length, new Set(links).size], [2, 1])
  // 같은 주문번호인데 수취인이 다르면 섞지 않는다
  const wrong = await send({ ...o, recipient: { name: '박서준', phone: newPhone() }, items: [item()] })
  assertEquals([wrong.status, wrong.body.error?.extra?.reason], [409, 'recipient_differs'])
})

Deno.test('주문 받기: 비상 발송함으로 표시한 주문에는 새 상품주문을 받지 않는다 (서랍이 링크를 보내지 않으므로)', async () => {
  const o = order()
  await send(o)
  await adminDb().from('orders').update({ emergency_sent_at: new Date().toISOString() }).eq('external_order_id', o.orderNo)
  const r = await send({ ...o, items: [item()] })
  assertEquals([r.status, r.body.error?.extra?.reason], [409, 'emergency_sent'])
  assertEquals((await send(o)).status, 200)
})

Deno.test('주문 받기: 막힌 서랍의 주문은 받지 않는다 (링크가 열리지 않으므로)', async () => {
  const o = order()
  await send(o)
  await adminDb().from('recipients').update({ status: 'blocked' }).eq('id', (await orderRow(o.orderNo)).recipient_id)
  const r = await send(order({ recipient: o.recipient }))
  assertEquals([r.status, r.body.error?.extra?.reason], [409, 'recipient_blocked'])
})

Deno.test('주문 받기: 틀린 칸은 이름만 알려 주고, 받은 값은 답에 싣지 않는다', async () => {
  const r = await send(order({ recipient: { name: '김민지', phone: '02-330-5133' } }))
  assertEquals([r.status, r.body.error], [422, { code: 'VALIDATION', extra: { field: 'recipient.phone' } }])
})

Deno.test('주문 받기: DB 에는 이름·번호·코드·링크 원문이 남지 않는다', async () => {
  const o = order({ ordererName: '이몽룡' })
  await send(o)
  const row = await orderRow(o.orderNo)
  const { data: rec } = await adminDb().from('recipients').select('*, access_links(*)').eq('id', row.recipient_id).single()
  const text = JSON.stringify([row, rec])
  const [token] = await sentLinks(o.recipient.phone)
  for (const secret of ['김민지', '이몽룡', o.recipient.phone, o.items[0].codes[0].code, token]) assert(!text.includes(secret), secret)
  assertEquals([row.orderer_differs, row.orderer_name_masked], [true, '이*룡'])
})

Deno.test('주문 받기: 링크를 보내지 못한 주문은 발송 대기로 돌아가고, 같은 주문이 다시 오면 그때 보낸다', async () => {
  const o = order()
  await send(o)
  const row = await orderRow(o.orderNo)
  const { data: msg } = await adminDb().from('messages').select('id').eq('recipient_id', row.recipient_id).eq('purpose', 't1_box').single()
  assertEquals((await adminDb().rpc('link_send_release', { p_order_id: row.id, p_message_id: msg!.id })).error, null)
  const waiting = await orderRow(o.orderNo)
  assertEquals([waiting.link_sent_at, waiting.order_items[0].process_status], [null, 'link_queued'])
  const { data: list } = await adminDb().rpc('ops_emergency_list')
  assertEquals(list.find((x: Any) => x.external_order_id === o.orderNo)?.state, 'unsent')
  await send(o)
  const links = await sentLinks(o.recipient.phone)
  assertEquals([links.length, new Set(links).size], [2, 1])
  assertEquals((await orderRow(o.orderNo)).order_items[0].process_status, 'link_sent')
})

Deno.test('주문 받기: 예약이 확정된 주문에 상담 상품이 더 와도 검사를 다시 잠그지 않는다', async () => {
  const counsel = () => item({ counselCodes: ['CS-STS-12'] })
  const o = order({ items: [counsel()] })
  await send(o)
  const row = await orderRow(o.orderNo)
  assertEquals(row.vouchers.map((v: Any) => v.lock_reasons), [['counsel_pending'], ['counsel_pending']])
  const ins = await adminDb().from('counsel_submissions').insert({
    order_id: row.id, order_item_id: row.order_items[0].id, template_id: crypto.randomUUID(), template_version: 1,
    counsel_purchase_id: crypto.randomUUID(), client_request_id: crypto.randomUUID(),
  })
  assertEquals(ins.error, null)
  assertEquals((await adminDb().rpc('counsel_unlock', { p_order_id: row.id })).data, true)
  assertEquals((await send({ ...o, items: [counsel()] })).status, 200)
  assert((await orderRow(o.orderNo)).vouchers.every((v: Any) => v.lock_reasons.length === 0))
})

Deno.test('주문 받기: 실제 발송기가 없는 운영에서는 서명이 맞아도 받지 않는다', async () => {
  const { intakeOrder } = await import('../../supabase/functions/api/handlers/intake.ts')
  const before = { env: Deno.env.get('SEORAP_ENV'), secret: Deno.env.get('SEORAP_INTAKE_SECRET') }
  Deno.env.set('SEORAP_ENV', 'production')
  Deno.env.set('SEORAP_INTAKE_SECRET', SECRET)
  try {
    const raw = JSON.stringify(order())
    const ts = String(Math.floor(Date.now() / 1000))
    const req = new Request('http://x/api/intake/order', {
      method: 'POST', headers: { 'X-Seorap-Timestamp': ts, 'X-Seorap-Signature': await signIntake(SECRET, ts, raw) }, body: raw,
    })
    const e: Any = await intakeOrder(req).then(() => null, (x) => x)
    assertEquals([e?.code, e?.extra?.reason], ['MAINTENANCE', 'sender_not_ready'])
  } finally {
    for (const [k, v] of [['SEORAP_ENV', before.env], ['SEORAP_INTAKE_SECRET', before.secret]] as const) v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v)
  }
})
