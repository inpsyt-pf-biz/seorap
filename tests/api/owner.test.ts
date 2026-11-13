import { assert, assertEquals } from '@std/assert'
import { adminDb, Client, fastOtp, forwardTokenHash, latestOtp, login, ownerTermsNow, tokenFor } from './helpers.ts'

await fastOtp()

// 11-11: 서랍 열쇠(번호 + 이름) · 서랍 이용 동의 · 안 쓴 코드는 늘 보이기
// 시드 SN 신사임당(동의 전)과 SP 이율곡은 같은 번호(010-4040-4040)를 쓰는 서로 다른 서랍이다
const PHONE = '010-4040-4040'
const LAST4 = '4040'
// 지금 게시되어 있는 판 (약관 시험이 판을 늘렸을 수 있어 번호를 박지 않는다). 11-13 부터 판은 숫자다
const { current: VERSION, required: REQUIRED } = await ownerTermsNow()
const PIN_OFF = { pin_hash: null, pin_set_at: null, pin_failed_count: 0, pin_locked_at: null }

const idOf = async (scenario: string) => {
  await forwardTokenHash('x') // 키 파일에서 HMAC 키를 읽어 둔다
  const { hmac } = await import('../../supabase/functions/_shared/crypto.ts')
  const { data } = await adminDb().from('access_links').select('recipient_id').eq('token_hash', await hmac(`box:${tokenFor(scenario)}`)).single()
  return data!.recipient_id as string
}
// SN 을 "아직 들어온 적 없는 서랍"으로 되돌린다
const freshSN = async () => {
  const id = await idOf('SN')
  await adminDb().from('recipient_consents').delete().eq('recipient_id', id)
  await adminDb().from('recipients').update({ consent_version: null, consent_at: null, ...PIN_OFF }).eq('id', id)
  return id
}
const smsCount = async () =>
  (await adminDb().from('dev_outbox').select('id', { count: 'exact', head: true }).eq('to_phone_last4', LAST4)).count
const ipClient = () => {
  const c = new Client()
  c.headers = { 'x-forwarded-for': `198.51.100.${Math.floor(Math.random() * 250) + 1}, 10.0.0.1` }
  return c
}
// 동의하고 문자 인증으로 들어온다
const consentLogin = async (scenario: string) => {
  const c = new Client()
  const req = await c.call('otp/request', { token: tokenFor(scenario), consentVersion: VERSION })
  assertEquals(req.status, 200, JSON.stringify(req.body))
  const v = await c.call('otp/verify', { token: tokenFor(scenario), code: await latestOtp(LAST4) })
  assertEquals(v.status, 200, JSON.stringify(v.body))
  return c
}

Deno.test('이름 정형화: 띄어 넣은 이름(" 신 사임당 ")은 붙여서 저장된다', async () => {
  await freshSN()
  const r = await new Client().call('entry', { token: tokenFor('SN') })
  assertEquals(r.body.nameMasked, '신**당')
})

Deno.test('동의: 처음 들어오는 서랍은 동의가 필요하다고 알려 주고, 동의한 서랍은 묻지 않는다', async () => {
  await freshSN()
  const fresh = await new Client().call('entry', { token: tokenFor('SN') })
  assertEquals([fresh.body.consentNeeded, fresh.body.consent.version], [true, VERSION])
  assert(fresh.body.consent.title && fresh.body.consent.body)
  await adminDb().from('recipients').update({ consent_version: VERSION }).eq('id', await idOf('S1'))
  const old = await new Client().call('entry', { token: tokenFor('S1') })
  assertEquals([old.body.consentNeeded, old.body.consent], [false, null])
})

Deno.test('동의: 동의 없이는 인증번호를 보내지 않는다 (옛 판 동의도 받지 않는다)', async () => {
  await freshSN()
  const before = await smsCount()
  for (const extra of [{}, { consentVersion: VERSION - 1 }, { consentVersion: String(VERSION) }, { consentVersion: true }]) {
    const r = await new Client().call('otp/request', { token: tokenFor('SN'), ...extra })
    assertEquals([r.status, r.body.error?.code], [428, 'CONSENT_REQUIRED'], JSON.stringify(extra))
  }
  assertEquals(await smsCount(), before)
})

Deno.test('동의: 동의하고 인증하면 판·시각·경로가 남고, 인증번호만 받고 끝내면 남지 않는다', async () => {
  const id = await freshSN()
  const c = new Client()
  assertEquals((await c.call('otp/request', { token: tokenFor('SN'), consentVersion: VERSION })).status, 200)
  const mid = (await adminDb().from('recipients').select('consent_version').eq('id', id).single()).data
  assertEquals(mid?.consent_version, null)
  assertEquals((await c.call('otp/verify', { token: tokenFor('SN'), code: await latestOtp(LAST4) })).status, 200)
  const row = (await adminDb().from('recipients').select('consent_version, consent_at').eq('id', id).single()).data
  assertEquals(row?.consent_version, VERSION)
  assert(row?.consent_at)
  const log = (await adminDb().from('recipient_consents').select('version, via').eq('recipient_id', id)).data
  assertEquals(log, [{ version: VERSION, via: 'otp' }])
  // 다음부터는 묻지 않고, 동의 없이도 인증번호를 받는다. 동의 기록이 또 생기지 않는다
  assertEquals((await new Client().call('entry', { token: tokenFor('SN') })).body.consentNeeded, false)
  await login('SN', LAST4)
  assertEquals((await adminDb().from('recipient_consents').select('id', { count: 'exact', head: true }).eq('recipient_id', id)).count, 1)
  await freshSN()
})

Deno.test('동의: 문구 판이 바뀐 서랍은 비밀번호가 맞아도 동의를 다시 받는다 (링크 입장 · 로그인)', async () => {
  const id = await freshSN()
  const c = await consentLogin('SN')
  assertEquals((await c.call('pin/set', { pin: '135792' })).status, 200)
  const oldVersion = () => adminDb().from('recipients').update({ consent_version: REQUIRED - 1 }).eq('id', id)

  await oldVersion()
  const viaLink = new Client()
  const need = await viaLink.call('pin/verify', { token: tokenFor('SN'), pin: '135792' })
  assertEquals([need.status, need.body.error?.code, viaLink.cookie], [428, 'CONSENT_REQUIRED', ''])
  assertEquals((await viaLink.call('pin/verify', { token: tokenFor('SN'), pin: '135792', consentVersion: VERSION })).status, 200)
  assertEquals((await viaLink.call('box')).status, 200)

  await oldVersion()
  const viaLogin = ipClient()
  const need2 = await viaLogin.call('login', { name: '신사임당', phone: PHONE, pin: '135792' })
  assertEquals([need2.status, need2.body.error?.code, viaLogin.cookie], [428, 'CONSENT_REQUIRED', ''])
  // 틀린 비밀번호에는 동의가 필요한지도 말하지 않는다
  assertEquals((await ipClient().call('login', { name: '신사임당', phone: PHONE, pin: '246810' })).body.error?.code, 'LOGIN_FAILED')
  assertEquals((await viaLogin.call('login', { name: '신사임당', phone: PHONE, pin: '135792', consentVersion: VERSION })).status, 200)
  const vias = ((await adminDb().from('recipient_consents').select('via').eq('recipient_id', id).order('agreed_at')).data ?? []).map((r) => r.via)
  assertEquals(vias, ['otp', 'pin', 'login'])
  await freshSN()
})

Deno.test('서랍 열쇠: 같은 번호라도 이름이 다르면 다른 서랍이고, 로그인은 이름으로 서랍을 고른다', async () => {
  await freshSN()
  const sn = await consentLogin('SN')
  assertEquals((await sn.call('pin/set', { pin: '135792' })).status, 200)
  const sp = await login('SP', LAST4)
  assertEquals((await sp.call('pin/set', { pin: '864209' })).status, 200)

  const a = ipClient()
  assertEquals((await a.call('login', { name: '신 사임당', phone: PHONE, pin: '135792' })).status, 200)
  assertEquals((await a.call('box')).body.ownerName, '신사임당')
  const b = ipClient()
  assertEquals((await b.call('login', { name: '이율곡', phone: PHONE, pin: '864209' })).status, 200)
  assertEquals((await b.call('box')).body.ownerName, '이율곡')
  // 남의 비밀번호로는 열리지 않는다
  assertEquals((await ipClient().call('login', { name: '이율곡', phone: PHONE, pin: '135792' })).body.error?.code, 'LOGIN_FAILED')

  await adminDb().from('recipients').update(PIN_OFF).eq('id', await idOf('SP'))
  await freshSN()
})

Deno.test('서랍 열쇠: 열쇠가 비어 있는 옛 서랍도 이름으로 찾고, 찾으면서 열쇠를 채운다', async () => {
  const id = await idOf('SP')
  const c = await login('SP', LAST4)
  assertEquals((await c.call('pin/set', { pin: '864209' })).status, 200)
  await adminDb().from('recipients').update({ name_key_hash: null }).eq('id', id)
  assertEquals((await ipClient().call('login', { name: '이율곡', phone: PHONE, pin: '864209' })).status, 200)
  assert((await adminDb().from('recipients').select('name_key_hash').eq('id', id).single()).data?.name_key_hash)
  await adminDb().from('recipients').update(PIN_OFF).eq('id', id)
})

Deno.test('서랍: 다 쓴 오래된 묶음은 숨고, 안 쓴 코드가 남은 묶음은 언제 샀든 보인다 (SO)', async () => {
  const c = await login('SO', '5050')
  const groups = (await c.call('box')).body.groups
  assertEquals(groups.length, 1)
  assertEquals([groups[0].productName, groups[0].done], ['STS 성인 기질검사', false])
  assert(groups[0].purchasedAt.startsWith('2015-06-10'))
})
