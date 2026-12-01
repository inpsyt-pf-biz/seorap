import { assert, assertEquals } from '@std/assert'
import { adminDb, Client, fastOtp, login } from './helpers.ts'

await fastOtp()

// 서랍 검사 설정 (12-01, Works-archive 01-plan §0 11-17 · 12-01).
// 시드 SV(정약용, 010-6060-6060): 실시를 끈 가상 검사 2매(손대지 않은 줄 · 코드를 본 옛 줄), 전달을 끈 STS 영유아 2매(손대지 않은 줄 · 전달한 옛 줄)
// 설정을 바꾸는 시험은 끝나면 되돌린다
const HQ = 'mock-hq-admin'
const as = (token?: string) => {
  const c = new Client()
  if (token) c.headers = { 'x-counsel-token': token }
  return c
}
type Buyer = Awaited<ReturnType<typeof login>>
const rid = () => crypto.randomUUID()
const lines = async (c: Buyer) => (await c.call('box')).body.groups.flatMap((g: any) => g.lines)
const svLines = async (c: Buyer) => {
  const all = await lines(c)
  const of = (id: string) => all.filter((l: any) => l.testItemId === id).sort((a: any, b: any) => a.unitNo - b.unitNo)
  return { noLaunch: of('PSY-SV-NOLAUNCH'), infant: of('PSY-STS-INFANT') }
}
const settingOf = async (id: string) =>
  (await adminDb().from('test_settings').select('allow_launch, allow_forward, recipient_labels').eq('test_item_id', id).single()).data!
const setRaw = async (id: string, patch: Record<string, unknown>) =>
  assertEquals((await adminDb().from('test_settings').update(patch).eq('test_item_id', id)).error, null)

Deno.test('검사 설정: 토큰이 없거나 본사 관리자가 아니면 목록 · 저장이 닫혀 있다', async () => {
  const before = await settingOf('PSY-GOLDEN')
  for (const token of [undefined, 'nope', 'mock-center']) {
    const list = await as(token).call('ops/tests')
    assertEquals([list.status, list.body.error?.code], [403, 'FORBIDDEN'], `${token} list`)
    const save = await as(token).call('ops/tests/save', { testItemId: 'PSY-GOLDEN', allowLaunch: true, allowForward: false, recipientLabels: [] })
    assertEquals([save.status, save.body.error?.code], [403, 'FORBIDDEN'], `${token} save`)
  }
  assertEquals(await settingOf('PSY-GOLDEN'), before)
})

Deno.test('검사 설정: 목록은 발송권이 있는 검사 전부, 시드 값과 쓰지 않은 발송권 수', async () => {
  const r = await as(HQ).call('ops/tests')
  assertEquals(r.status, 200, JSON.stringify(r.body))
  const of = (id: string) => r.body.tests.find((t: any) => t.testItemId === id)
  for (const id of ['PSY-GOLDEN', 'PSY-STS-ADULT', 'PSY-STS-INFANT', 'PSY-SV-NOLAUNCH']) assert(of(id), id)
  assertEquals([of('PSY-STS-INFANT').allowLaunch, of('PSY-STS-INFANT').allowForward], [true, false])
  assertEquals([of('PSY-SV-NOLAUNCH').allowLaunch, of('PSY-SV-NOLAUNCH').allowForward], [false, true])
  assertEquals(of('PSY-STS-ADULT').recipientLabels, ['연인', '배우자'])
  assertEquals(of('PSY-SV-NOLAUNCH').testName, '실시를 끈 가상 검사')
  // 2매 가운데 코드를 본 옛 줄은 쓴 것으로 센다
  assertEquals(of('PSY-SV-NOLAUNCH').unusedCount, 1)
})

Deno.test('검사 설정: 둘 다 끄기 · 없는 검사 · 틀린 모양은 거부하고 값은 그대로', async () => {
  const before = await settingOf('PSY-GOLDEN')
  const both = await as(HQ).call('ops/tests/save', { testItemId: 'PSY-GOLDEN', allowLaunch: false, allowForward: false, recipientLabels: [] })
  assertEquals([both.status, both.body.error?.extra?.reason], [422, 'both_off'])
  const unknown = await as(HQ).call('ops/tests/save', { testItemId: 'PSY-NOPE', allowLaunch: true, allowForward: true, recipientLabels: [] })
  assertEquals([unknown.status, unknown.body.error?.extra?.reason], [422, 'unknown_test'])
  const bad = await as(HQ).call('ops/tests/save', { testItemId: 'PSY-GOLDEN', allowLaunch: 'yes', allowForward: true, recipientLabels: [] })
  assertEquals([bad.status, bad.body.error?.extra?.reason], [422, 'invalid'])
  assertEquals(await settingOf('PSY-GOLDEN'), before)
})

Deno.test('검사 설정: 저장하면 값이 바뀌고 누가 무엇을 바꿨는지 기록이 남는다', async () => {
  const before = await settingOf('PSY-GOLDEN')
  try {
    const r = await as(HQ).call('ops/tests/save', { testItemId: 'PSY-GOLDEN', allowLaunch: true, allowForward: false, recipientLabels: [' 친구 ', '친구', '가족'] })
    assertEquals(r.status, 200, JSON.stringify(r.body))
    const row = r.body.tests.find((t: any) => t.testItemId === 'PSY-GOLDEN')
    assertEquals([row.allowForward, row.recipientLabels, row.updatedBy], [false, ['친구', '가족'], '가짜 본사 관리자'])
    const { data: log } = await adminDb().from('test_setting_logs').select('before, after, changed_by')
      .eq('test_item_id', 'PSY-GOLDEN').order('changed_at', { ascending: false }).limit(1).single()
    assertEquals(log!.before.allowForward, before.allow_forward)
    assertEquals([log!.after.allowForward, log!.after.recipientLabels, log!.changed_by], [false, ['친구', '가족'], '가짜 본사 관리자'])
  } finally {
    await setRaw('PSY-GOLDEN', before)
  }
})

Deno.test('검사 설정: 고객 서랍은 켠 버튼만 보인다 (옛 줄의 다시 보내기 · 문의하기 포함)', async () => {
  const c = await login('SV', '6060')
  const { noLaunch, infant } = await svLines(c)
  assertEquals(noLaunch.map((l: any) => l.status.actions), [['forward'], ['contact']])
  assertEquals(infant.map((l: any) => l.status.actions), [['launch'], ['resend']])
  assertEquals(infant[1].status.label, '정약전님께 전달')
})

Deno.test('검사 설정: 서버도 끈 버튼의 요청을 거부하고, 이미 전달한 줄의 다시 보내기는 받아 준다', async () => {
  const c = await login('SV', '6060')
  const { noLaunch, infant } = await svLines(c)
  const launch = await c.call('voucher/launch', { voucherId: noLaunch[0].voucherId })
  assertEquals([launch.status, launch.body.error?.extra?.reason], [409, 'not_launchable'])
  const fwd = await c.call('forward/create', { voucherId: infant[0].voucherId, name: '이몽룡', phone: '01098761111', clientRequestId: rid() })
  assertEquals([fwd.status, fwd.body.error?.extra?.reason], [409, 'not_forwardable'])
  const direct = await c.call('forward/direct', { voucherId: infant[0].voucherId, clientRequestId: rid() })
  assertEquals([direct.status, direct.body.error?.extra?.reason], [409, 'not_forwardable'])
  const resend = await c.call('forward/resend', { voucherId: infant[1].voucherId, clientRequestId: rid() })
  assertEquals(resend.status, 200, JSON.stringify(resend.body))
  // 거부한 줄은 손대지 않은 그대로다
  const after = await svLines(c)
  assertEquals([after.noLaunch[0].status.actions, after.infant[0].status.actions], [['forward'], ['launch']])
})

Deno.test('검사 설정: 바꾸면 이미 산 고객의 서랍에도 바로 적용된다', async () => {
  const c = await login('SV', '6060')
  const before = await settingOf('PSY-STS-INFANT')
  try {
    const on = await as(HQ).call('ops/tests/save', { testItemId: 'PSY-STS-INFANT', allowLaunch: true, allowForward: true, recipientLabels: [] })
    assertEquals(on.status, 200, JSON.stringify(on.body))
    const { infant } = await svLines(c)
    assertEquals(infant.map((l: any) => l.status.actions), [['launch', 'forward'], ['resend', 'reforward']])
  } finally {
    await setRaw('PSY-STS-INFANT', before)
  }
})

Deno.test('검사 설정: 받는 분의 실시하기는 설정과 무관하다 (전달받은 사람은 실시해야 한다)', async () => {
  const before = await settingOf('PSY-GOLDEN')
  const buyer = await login('SR', '2020')
  const target = (await lines(buyer)).find((l: any) => l.status.actions.includes('forward'))
  assert(target, '전달할 수 있는 줄이 없다 (SR, db:reset 필요)')
  const last4 = String(1000 + Math.floor(Math.random() * 8000))
  const r = await buyer.call('forward/create', { voucherId: target.voucherId, name: '이몽룡', phone: `0109875${last4}`, clientRequestId: rid() })
  assertEquals(r.status, 200, JSON.stringify(r.body))
  const { data } = await adminDb().from('dev_outbox').select('body').eq('kind', 'alimtalk').eq('to_phone_last4', last4)
    .order('created_at', { ascending: false }).limit(1).single()
  const token = data!.body.match(/\/f\/([A-Za-z0-9]{32})/)![1]
  try {
    await setRaw('PSY-GOLDEN', { allow_launch: false, allow_forward: true })
    const launch = await new Client().call('forward/launch', { token })
    assertEquals(launch.status, 200, JSON.stringify(launch.body))
  } finally {
    await setRaw('PSY-GOLDEN', before)
  }
})

Deno.test('검사 설정: 처음 보는 검사의 발송권이 생기면 목록에 둘 다 켠 줄이 저절로 생긴다', async () => {
  const { data: v } = await adminDb().from('vouchers').select('order_item_id, order_id, issuance_id, amount')
    .eq('test_item_id', 'PSY-SV-NOLAUNCH').limit(1).single()
  const id = `PSY-NEW-${Date.now()}`
  const { data: created, error } = await adminDb().from('vouchers').insert({
    ...v!, test_item_id: id, test_name: '새로 들어온 검사', unit_no: 1, issue_status: 'pending',
  }).select('id').single()
  assertEquals(error, null)
  try {
    const r = await as(HQ).call('ops/tests')
    const row = r.body.tests.find((t: any) => t.testItemId === id)
    assertEquals([row?.testName, row?.allowLaunch, row?.allowForward, row?.recipientLabels, row?.updatedAt], ['새로 들어온 검사', true, true, [], null])
  } finally {
    await adminDb().from('vouchers').delete().eq('id', created!.id)
    await adminDb().from('test_settings').delete().eq('test_item_id', id)
  }
})
