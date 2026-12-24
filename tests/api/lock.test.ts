import { assert, assertEquals } from '@std/assert'
import { signIntake } from '../../supabase/functions/_shared/intakeAuth.ts'
import { LOCK_CONSENT } from '../../supabase/functions/_shared/core/lockConsent.ts'
import { adminDb, BASE, Client, fastOtp, latestOtp } from './helpers.ts'

await fastOtp()

// 받는 분의 [바로 시작하기] / [나만 볼 수 있게 시작하기] (01-plan §0 12-24, mvp-build-plan 조각 2)
// 시험마다 새 주문을 넣어 전달한다. 되풀이해 돌릴 수 있다
// deno-lint-ignore no-explicit-any
type Any = any
const SECRET = (await Deno.readTextFile(Deno.env.get('SEED_KEYS_FILE') ?? 'supabase/functions/.env')).match(/^SEORAP_INTAKE_SECRET=(\S+)/m)?.[1] ?? ''
let seq = 0
const run = String(Date.now())
const uniq = () => `${run}${String(++seq).padStart(4, '0')}`
const newPhone = () => `010${String(crypto.getRandomValues(new Uint32Array(1))[0] % 100_000_000).padStart(8, '0')}`
const rid = () => crypto.randomUUID()
const alimtalk = async (phone: string): Promise<string> =>
  (await adminDb().from('dev_outbox').select('body').eq('kind', 'alimtalk').eq('to_phone_last4', phone.slice(-4)).order('created_at', { ascending: false }).limit(1).single()).data!.body

async function forwarded(o: { byPhone?: string } = {}) {
  const phone = newPhone()
  const code = uniq().replace(/(.{4})(?=.)/g, '$1-')
  const raw = JSON.stringify({
    orderNo: uniq(), paidAt: '2026-12-24 10:32', recipient: { name: '김민지', phone }, ordererName: null,
    items: [{ productOrderNo: uniq(), productName: 'STS 성인', optionName: null, manageCode: 'STS', quantity: 1, paymentAmount: 12000, codes: [{ code, testItemId: 'STS_CO_SG_Adu2', testName: 'STS 성인용' }] }],
  })
  const ts = String(Math.floor(Date.now() / 1000))
  const res = await fetch(`${BASE}/intake/order`, { method: 'POST', headers: { 'X-Seorap-Timestamp': ts, 'X-Seorap-Signature': await signIntake(SECRET, ts, raw) }, body: raw })
  assertEquals(res.status, 200, await res.text())
  const boxToken = (await alimtalk(phone)).match(/([A-Za-z0-9]{32})$/)![1]
  const buyer = new Client()
  const e = await buyer.call('entry', { token: boxToken })
  await buyer.call('otp/request', { token: boxToken, ...(e.body.consentNeeded ? { consentVersion: e.body.consent.version } : {}) })
  assertEquals((await buyer.call('otp/verify', { token: boxToken, code: await latestOtp(phone.slice(-4)) })).status, 200)
  const voucherId = (await buyer.call('box')).body.groups[0].lines[0].voucherId as string
  let token: string
  if (o.byPhone) {
    assertEquals((await buyer.call('forward/create', { voucherId, name: '이몽룡', phone: o.byPhone, clientRequestId: rid() })).status, 200)
    token = (await alimtalk(o.byPhone)).match(/\/f\/([A-Za-z0-9]{32})/)![1]
  } else {
    token = (await buyer.call('forward/direct', { voucherId, clientRequestId: rid() })).body.url.match(/\/f\/([A-Za-z0-9]{32})/)[1]
  }
  return { buyer, phone, code, voucherId, token }
}
const line = async (c: Client) => (await c.call('box')).body.groups[0].lines[0]
const ask = (c: Client, token: string, phone: string, consentVersion: unknown = LOCK_CONSENT.version) => c.call('forward/lock/request', { token, phone, consentVersion })
async function lock(token: string, phone: string): Promise<Client> {
  const c = new Client()
  const r = await ask(c, token, phone)
  assertEquals(r.status, 200, JSON.stringify(r.body))
  const v = await c.call('forward/lock/verify', { token, phone, code: await latestOtp(phone.slice(-4)) })
  assertEquals(v.status, 200, JSON.stringify(v.body))
  return c
}
const page = async (c: Client, token: string) => (await c.call('forward/page', { token })).body
const denied = async (c: Client, token: string) => {
  for (const path of ['forward/launch', 'forward/code']) {
    const r = await c.call(path, { token })
    assertEquals([r.status, r.body.error?.code, r.body.url, r.body.code], [401, 'REAUTH_REQUIRED', undefined, undefined], path)
  }
}
const linkRow = async (voucherId: string): Promise<Any> =>
  (await adminDb().from('access_links').select('*').eq('voucher_id', voucherId).is('revoked_at', null).single()).data

Deno.test('시작 화면: 처음에는 고르기, 바로 시작하면 인증 없이 열리고 그 뒤에는 잠글 수 없다', async () => {
  const f = await forwarded()
  const c = new Client()
  assertEquals([(await page(c, f.token)).mode, (await page(c, f.token)).verified], ['choose', false])
  assert((await c.call('forward/launch', { token: f.token })).body.url.includes(f.code))
  assertEquals((await page(new Client(), f.token)).mode, 'open')
  const r = await ask(new Client(), f.token, newPhone())
  assertEquals([r.status, r.body.error?.extra?.reason], [409, 'already_started'])
})

Deno.test('잠그기: 인증한 기기에서만 열리고, 링크만 가진 사람에게는 코드도 주소도 나가지 않는다', async () => {
  const f = await forwarded()
  const c = await lock(f.token, newPhone())
  assertEquals([(await page(c, f.token)).mode, (await page(c, f.token)).verified], ['locked', true])
  assert((await c.call('forward/launch', { token: f.token })).body.url.includes(f.code))
  assertEquals((await c.call('forward/code', { token: f.token })).body.code, f.code)
  const other = new Client()
  assertEquals([(await page(other, f.token)).mode, (await page(other, f.token)).verified], ['locked', false])
  await denied(other, f.token)
  await denied(f.buyer, f.token) // 구매자의 서랍 세션으로도 열리지 않는다
})

Deno.test('잠긴 링크를 다른 기기에서 다시 열 때: 번호를 묻지 않고 잠근 번호로만 인증번호를 보낸다', async () => {
  const f = await forwarded()
  const phone = newPhone()
  await lock(f.token, phone)
  const again = new Client()
  const attacker = newPhone()
  const r = await again.call('forward/lock/request', { token: f.token, phone: attacker }) // 다른 번호를 적어 보내도 무시한다
  assertEquals(r.status, 200, JSON.stringify(r.body))
  assert(!JSON.stringify(r.body).includes(phone.slice(-4)))
  const { data } = await adminDb().from('dev_outbox').select('id').eq('kind', 'sms').eq('to_phone_last4', attacker.slice(-4))
  assertEquals(data, [])
  assertEquals((await again.call('forward/lock/verify', { token: f.token, code: await latestOtp(phone.slice(-4)) })).status, 200)
  assertEquals((await again.call('forward/launch', { token: f.token })).status, 200)
})

Deno.test('잠그기: 틀린 인증번호, 다른 번호로 받은 인증번호로는 잠기지 않는다', async () => {
  const f = await forwarded()
  const phone = newPhone()
  const c = new Client()
  await ask(c, f.token, phone)
  const code = await latestOtp(phone.slice(-4))
  const wrong = await c.call('forward/lock/verify', { token: f.token, phone, code: code === '000000' ? '000001' : '000000' })
  assertEquals(wrong.body.error?.code, 'OTP_WRONG')
  const swapped = await c.call('forward/lock/verify', { token: f.token, phone: newPhone(), code })
  assertEquals([swapped.status, swapped.body.error?.extra?.field], [422, 'phone'])
  assertEquals((await page(c, f.token)).mode, 'choose')
})

Deno.test('엣지 10: 서랍 주인의 번호로는 잠글 수 없다', async () => {
  const f = await forwarded()
  const r = await ask(f.buyer, f.token, f.phone)
  assertEquals([r.status, r.body.error?.extra?.reason], [409, 'owner_phone'])
  assertEquals((await page(new Client(), f.token)).mode, 'choose')
})

Deno.test('잠그기: 동의하지 않았거나 휴대폰 번호가 아니면 인증번호를 보내지 않는다', async () => {
  const f = await forwarded()
  const phone = newPhone()
  assertEquals((await ask(new Client(), f.token, phone, null)).body.error?.code, 'CONSENT_REQUIRED')
  assertEquals((await ask(new Client(), f.token, '02-330-5133')).body.error?.extra?.field, 'phone')
  assertEquals((await adminDb().from('dev_outbox').select('id').eq('kind', 'sms').eq('to_phone_last4', phone.slice(-4))).data, [])
})

Deno.test('구매자: 잠근 검사는 취소도, 다른 분께도, 실시도 할 수 없고 잠갔다는 표시는 보이지 않는다', async () => {
  const started = await forwarded()
  await new Client().call('forward/launch', { token: started.token })
  const f = await forwarded()
  await lock(f.token, newPhone())
  for (const [path, body] of [['voucher/launch', {}], ['voucher/code', {}], ['forward/cancel', { clientRequestId: rid() }], ['forward/direct', { clientRequestId: rid() }]] as const) {
    assertEquals((await f.buyer.call(path, { voucherId: f.voucherId, ...body })).status, 409, path)
  }
  // 바로 시작한 줄과 똑같이 보인다
  assertEquals((await line(f.buyer)).status, (await line(started.buyer)).status)
  assert(!JSON.stringify((await f.buyer.call('box')).body).includes('lock'))
})

Deno.test('구매자: 번호로 보낸 전달을 [다시 보내기] 해도 새 링크가 잠금을 이어받는다', async () => {
  const toPhone = newPhone()
  const f = await forwarded({ byPhone: toPhone })
  const mine = newPhone()
  await lock(f.token, mine)
  assertEquals((await f.buyer.call('forward/resend', { voucherId: f.voucherId, clientRequestId: rid() })).status, 200)
  const next = (await alimtalk(toPhone)).match(/\/f\/([A-Za-z0-9]{32})/)![1]
  assertEquals((await page(new Client(), next)).mode, 'locked')
  await denied(new Client(), next)
  const again = new Client()
  await again.call('forward/lock/request', { token: next })
  assertEquals((await again.call('forward/lock/verify', { token: next, code: await latestOtp(mine.slice(-4)) })).status, 200)
  assert((await again.call('forward/launch', { token: next })).body.url.includes(f.code))
})

Deno.test('세션: 받는 분 인증은 그 링크에만 통하고, 서랍을 여는 데 쓸 수 없다', async () => {
  const phone = newPhone()
  const a = await forwarded()
  const b = await forwarded()
  const c = await lock(a.token, phone)
  await lock(b.token, phone)
  await denied(c, b.token)
  assertEquals((await c.call('box')).body.error?.code, 'SESSION_EXPIRED')
  c.cookie = c.cookie.replace(/^[^=]+=/, 'seorap_sid=') // 쿠키 이름을 바꿔 보내도 서랍이 열리지 않는다
  assertEquals((await c.call('box')).body.error?.code, 'SESSION_EXPIRED')
})

Deno.test('엣지 14: 잠근 링크는 180일이 지나도 열리고, 고르지 않은 링크는 닫힌다', async () => {
  const f = await forwarded()
  const c = await lock(f.token, newPhone())
  const g = await forwarded()
  for (const x of [f, g]) await adminDb().from('access_links').update({ expires_at: '2026-01-01T00:00:00Z' }).eq('id', (await linkRow(x.voucherId)).id)
  assertEquals((await c.call('forward/launch', { token: f.token })).status, 200)
  assertEquals((await new Client().call('forward/page', { token: g.token })).body.error?.extra?.reason, 'expired')
})

Deno.test('동시에: 한쪽이 바로 시작하고 한쪽이 잠그면 하나만 이긴다', async () => {
  for (let i = 0; i < 4; i++) {
    const f = await forwarded()
    const phone = newPhone()
    const c = new Client()
    await ask(c, f.token, phone)
    const code = await latestOtp(phone.slice(-4))
    const [v, l] = await Promise.all([c.call('forward/lock/verify', { token: f.token, phone, code }), new Client().call('forward/launch', { token: f.token })])
    assert((v.status === 200) !== (l.status === 200), `lock ${v.status} launch ${l.status}`)
    assertEquals((await page(new Client(), f.token)).mode, v.status === 200 ? 'locked' : 'open')
  }
})

Deno.test('한도: 링크 하나로 하루 10번까지만 인증번호를 보낸다 (번호를 바꿔 가며 보내도)', async () => {
  const f = await forwarded()
  const c = new Client()
  for (let i = 0; i < 10; i++) assertEquals((await ask(c, f.token, newPhone())).status, 200, String(i))
  assertEquals((await ask(c, f.token, newPhone())).body.error?.code, 'RATE_LIMITED')
})

Deno.test('저장: 잠근 번호는 원문으로 남지 않고, 동의한 판이 남는다', async () => {
  const f = await forwarded()
  const phone = newPhone()
  await lock(f.token, phone)
  const row = await linkRow(f.voucherId)
  assert(!JSON.stringify(row).includes(phone))
  assert(row.locked_at && row.locked_phone_hash && row.locked_phone_enc)
  assertEquals(row.lock_consent_version, LOCK_CONSENT.version)
})
