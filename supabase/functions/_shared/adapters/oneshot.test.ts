import { assert, assertEquals, assertRejects, assertThrows } from '@std/assert'
import { oneshotOtp, oneshotReport, otpRoute, renderOtp, type OneshotConfig } from './oneshot.ts'

// 실제 원샷을 부르지 않는다. fetch 와 DB 를 가짜로 넣어 보내는 값과 남기는 기록을 본다
const CFG: OneshotConfig = { id: 'acct', callback: '0200000000', senderKey: 'KEY', otpTemplateCode: 'TPL', otpTemplate: '[서랍] 인증번호는 #{PIN}입니다.\n\n3분 이내에 인증해주세요.' }
const REQ = { messageId: 'm1', toPhone: '01012345678', code: '482913' }
// deno-lint-ignore no-explicit-any
type Any = any
function fakeDb() {
  const updates: Any[] = []
  return { updates, db: { from: (t: string) => ({ update: (v: Any) => ({ eq: (_: string, id: string) => { updates.push({ t, id, ...v }); return Promise.resolve({ error: null }) } }) }) } as Any }
}
function fakeFetch(answer: () => Response | Promise<Response>) {
  const calls: { url: string; form: Record<string, string> }[] = []
  const f = ((url: string, init: RequestInit) => {
    calls.push({ url, form: Object.fromEntries(init.body as unknown as Iterable<[string, string]>) })
    return Promise.resolve(answer())
  }) as unknown as typeof fetch
  return { calls, f }
}
const ok = (body: unknown) => () => new Response(JSON.stringify(body), { status: 200 })

Deno.test('원샷: 승인된 템플릿에 인증번호만 바꿔 알림톡으로 보내고, 받은 메시지 번호를 남긴다', async () => {
  const { db, updates } = fakeDb()
  const { f, calls } = fakeFetch(ok({ result_code: 0, cmid: 12345 }))
  assertEquals(await oneshotOtp(db, CFG, f).sendOtp(REQ), { accepted: true })
  assertEquals(calls, [{
    url: 'https://api2.msgagent.com/api/webshot/send/kakao/AT/acct',
    // 문자 대체발송은 연동 전이라 켜지 않는다(N)
    form: {
      id: 'acct', PHONE: '01012345678', CALLBACK: '0200000000', MSG: '[서랍] 인증번호는 482913입니다.\n\n3분 이내에 인증해주세요.',
      SENDER_KEY: 'KEY', TEMPLATE_CODE: 'TPL', FAILED_TYPE: 'N',
    },
  }])
  const u = updates[0]
  assertEquals([u.t, u.id, u.requested_channel, u.template_code, u.final_status, u.accept_code, u.vendor_message_key], ['messages', 'm1', 'alimtalk', 'TPL', 'accepted', '0', '12345'])
  assert(u.accepted_at)
})

Deno.test('원샷: HTTP 200 이어도 result_code 가 0 이 아니면 실패로 남기고 알린다', async () => {
  const { db, updates } = fakeDb()
  await assertRejects(() => oneshotOtp(db, CFG, fakeFetch(ok({ result_code: 101 })).f).sendOtp(REQ), Error, '101')
  assertEquals([updates[0].final_status, updates[0].accept_code], ['failed', '101'])
})

Deno.test('원샷: 답이 JSON 이 아니거나 연결이 끊기면 결과를 모르는 것으로 남긴다', async () => {
  for (const answer of [() => new Response('<html>', { status: 200 }), () => Promise.reject(new Error('net'))]) {
    const { db, updates } = fakeDb()
    await assertRejects(() => oneshotOtp(db, CFG, fakeFetch(answer).f).sendOtp(REQ))
    assertEquals(updates[0].final_status, 'unknown')
  }
})

Deno.test('원샷: 오류 글에 번호·인증번호·키가 들어가지 않는다', async () => {
  const e = await assertRejects(() => oneshotOtp(fakeDb().db, CFG, fakeFetch(ok({ result_code: 300, msg: '01012345678 482913 KEY' })).f).sendOtp(REQ), Error)
  for (const s of [REQ.toPhone, REQ.code, 'KEY']) assert(!e.message.includes(s))
})

Deno.test('원샷: 템플릿에 인증번호 자리가 정확히 하나 있어야 한다', () => {
  assertThrows(() => renderOtp('인증번호 안내', '123456'))
  assertThrows(() => renderOtp('#{PIN} #{PIN}', '123456'))
  assertThrows(() => renderOtp('#{이름}님 #{PIN}', '123456'))
})

Deno.test('발송 길: 로컬·미리보기는 허용한 번호만 실제로 보내고 나머지는 가짜 발신함으로', () => {
  const real = { sender: 'oneshot', allow: '010-1111-2222, 01033334444' }
  assertEquals(otpRoute({ dev: true, sender: undefined, allow: undefined }, '01011112222'), 'mock')
  assertEquals(otpRoute({ dev: true, ...real }, '01011112222'), 'oneshot')
  assertEquals(otpRoute({ dev: true, ...real }, '01033334444'), 'oneshot')
  assertEquals(otpRoute({ dev: true, ...real }, '01099998888'), 'mock')
  assertEquals(otpRoute({ dev: true, sender: 'oneshot', allow: '' }, '01011112222'), 'mock')
})

Deno.test('발송 길: 운영은 언제나 실제 발송이고, 켜지 않았으면 가짜로 넘기지 않고 멈춘다', () => {
  assertEquals(otpRoute({ dev: false, sender: 'oneshot', allow: '' }, '01099998888'), 'oneshot')
  assertThrows(() => otpRoute({ dev: false, sender: undefined, allow: undefined }, '01099998888'))
})

Deno.test('원샷 결과 조회: 메시지 번호로 묻고 도착 여부만 돌려준다', async () => {
  const { f, calls } = fakeFetch(ok({ result_code: 0, PHONE: '01012345678', statusName: '완료', result: '0' }))
  assertEquals(await oneshotReport(CFG, '12345', f), { resultCode: '0', status: '완료', result: '0' })
  assertEquals(calls, [{ url: 'https://api2.msgagent.com/api/webshot/report/kakao/acct', form: { id: 'acct', cmid: '12345' } }])
})
