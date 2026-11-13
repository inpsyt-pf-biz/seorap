import { assert, assertEquals } from '@std/assert'
import { adminDb, Client, fastOtp, forwardTokenHash, latestOtp, ownerTermsNow, tokenFor } from './helpers.ts'

await fastOtp()

// 서랍 약관 (11-13): 상담 어드민에서 게시한 판이 고객 동의 화면·처리방침이 된다.
// 게시한 판은 지울 수 없어 돌릴 때마다 판이 늘어난다 → 시험은 "지금 판 + 1"처럼 상대적으로 본다.
// 직원은 가짜 상담 원장(counsel_mode = mock)의 토큰 둘, 고객은 시드 SN(신사임당, 010-4040-4040)을 쓴다
const as = (token?: string) => {
  const c = new Client()
  if (token) c.headers = { 'x-counsel-token': token }
  return c
}
const HQ = 'mock-hq-admin'
const LAST4 = '4040'
const stamp = () => `${Date.now()}-${Math.floor(Math.random() * 1e6)}`
const snId = async () => {
  await forwardTokenHash('x')
  const { hmac } = await import('../../supabase/functions/_shared/crypto.ts')
  const { data } = await adminDb().from('access_links').select('recipient_id').eq('token_hash', await hmac(`box:${tokenFor('SN')}`)).single()
  return data!.recipient_id as string
}
// SN 이 n 판에 동의한 상태 (null 이면 동의한 적 없음)
const snAgreed = async (version: number | null) => {
  await adminDb().from('recipients').update({ consent_version: version, consent_at: version ? new Date().toISOString() : null }).eq('id', await snId())
}
const publishConsent = async (reconsent: boolean, note: string) => {
  const mark = stamp()
  const r = await as(HQ).call('ops/terms/publish', {
    doc: 'owner_consent', title: `서랍 이용 동의 ${mark}`, body: `본문 ${mark}`, reconsent, changeNote: note,
  })
  assertEquals(r.status, 200, JSON.stringify(r.body))
  return { mark, version: r.body.versions[0].version as number }
}

Deno.test('약관: 토큰이 없거나 본사 관리자가 아니면 목록·초안·게시가 모두 닫혀 있다', async () => {
  const before = await ownerTermsNow()
  for (const token of [undefined, 'nope', 'mock-center']) {
    for (const [path, body] of [
      ['ops/terms', undefined], ['ops/terms/get', { doc: 'owner_consent' }],
      ['ops/terms/draft', { doc: 'owner_consent', title: '몰래', body: '고침' }],
      ['ops/terms/publish', { doc: 'owner_consent', title: '몰래', body: '게시', reconsent: true, changeNote: '몰래' }],
    ] as const) {
      const r = await as(token).call(path, body)
      assertEquals([r.status, r.body.error?.code], [403, 'FORBIDDEN'], `${token} ${path}`)
    }
  }
  assertEquals(await ownerTermsNow(), before)
})

Deno.test('약관: 목록은 문서 두 가지, 서랍 이용 동의는 처음부터 게시한 판이 있다', async () => {
  const r = await as(HQ).call('ops/terms')
  assertEquals(r.status, 200, JSON.stringify(r.body))
  assertEquals(r.body.docs.map((d: { doc: string }) => d.doc), ['owner_consent', 'privacy_policy'])
  assert(r.body.docs[0].published.version >= 1)
  const doc = await as(HQ).call('ops/terms/get', { doc: 'owner_consent' })
  const first = doc.body.versions[doc.body.versions.length - 1]
  assertEquals([first.version, first.reconsent, first.title], [1, true, '서랍 이용을 위한 개인정보 수집·이용 동의'])
  assertEquals((await as(HQ).call('ops/terms/get', { doc: 'terms_of_service' })).status, 422)
})

Deno.test('약관: 초안 저장은 고객 화면을 바꾸지 않고, 게시하면 초안이 사라지고 새 판이 된다', async () => {
  await snAgreed(null)
  const before = await ownerTermsNow()
  const mark = stamp()
  const saved = await as(HQ).call('ops/terms/draft', { doc: 'owner_consent', title: `초안 ${mark}`, body: ` 초안 본문 ${mark} ` })
  assertEquals(saved.status, 200, JSON.stringify(saved.body))
  assertEquals([saved.body.draft.title, saved.body.draft.body, saved.body.draft.updatedBy], [`초안 ${mark}`, `초안 본문 ${mark}`, '가짜 본사 관리자'])
  assertEquals(await ownerTermsNow(), before)
  const seen = await new Client().call('entry', { token: tokenFor('SN') })
  assert(!seen.body.consent.title.includes(mark))

  const pub = await as(HQ).call('ops/terms/publish', {
    doc: 'owner_consent', title: `초안 ${mark}`, body: `초안 본문 ${mark}`, reconsent: false, changeNote: '표기만 고침',
  })
  assertEquals(pub.status, 200, JSON.stringify(pub.body))
  assertEquals(pub.body.draft, null)
  const top = pub.body.versions[0]
  assertEquals([top.version, top.reconsent, top.changeNote, top.publishedBy], [before.current + 1, false, '표기만 고침', '가짜 본사 관리자'])
  // 게시는 누르는 즉시 고객 화면에 보인다
  const after = await new Client().call('entry', { token: tokenFor('SN') })
  assertEquals([after.body.consent.version, after.body.consent.title], [before.current + 1, `초안 ${mark}`])
})

Deno.test('약관 게시 검사: 바뀐 점·다시 동의받기 선택·본문이 없거나, 지난 판과 똑같으면 게시하지 않는다', async () => {
  const before = await ownerTermsNow()
  const latest = (await as(HQ).call('ops/terms/get', { doc: 'owner_consent' })).body.versions[0]
  const ok = { doc: 'owner_consent', title: `검사 ${stamp()}`, body: '본문', reconsent: true, changeNote: '바뀐 점' }
  for (const [bad, problem] of [
    [{ ...ok, changeNote: ' ' }, 'changeNote'], [{ ...ok, reconsent: undefined }, 'reconsent'], [{ ...ok, body: '' }, 'body'],
    [{ ...ok, title: 'ㄱ'.repeat(61) }, 'title'], [{ ...ok, title: latest.title, body: latest.body }, 'same'],
  ] as const) {
    const r = await as(HQ).call('ops/terms/publish', bad)
    assertEquals([r.status, r.body.error?.extra?.problems], [422, [problem]], problem)
  }
  assertEquals(await ownerTermsNow(), before)
})

Deno.test('약관: "표기만 고쳤어요"로 게시하면 이미 동의한 고객에게 다시 묻지 않고, 새 고객은 새 판에 동의한다', async () => {
  const before = await ownerTermsNow()
  await snAgreed(before.required)
  const { version } = await publishConsent(false, '오탈자')
  assertEquals(await ownerTermsNow(), { current: version, required: before.required })
  assertEquals((await new Client().call('entry', { token: tokenFor('SN') })).body.consentNeeded, false)
  assertEquals((await new Client().call('otp/request', { token: tokenFor('SN') })).status, 200)

  // 동의한 적 없는 고객은 새 판 본문을 보고 그 판에 동의한다
  await snAgreed(null)
  const c = new Client()
  const entry = await c.call('entry', { token: tokenFor('SN') })
  assertEquals(entry.body.consent.version, version)
  assertEquals((await c.call('otp/request', { token: tokenFor('SN'), consentVersion: version })).status, 200)
  assertEquals((await c.call('otp/verify', { token: tokenFor('SN'), code: await latestOtp(LAST4) })).status, 200)
  const row = (await adminDb().from('recipients').select('consent_version').eq('id', await snId()).single()).data
  assertEquals(row?.consent_version, version)
})

Deno.test('약관: "내용이 바뀌었어요"로 게시하면 이미 동의한 고객도 다음 입장 때 한 번 다시 동의한다', async () => {
  const before = await ownerTermsNow()
  await snAgreed(before.current)
  assertEquals((await new Client().call('entry', { token: tokenFor('SN') })).body.consentNeeded, false)

  const { mark, version } = await publishConsent(true, '보관 기간 추가')
  assertEquals(await ownerTermsNow(), { current: version, required: version })
  const c = new Client()
  const entry = await c.call('entry', { token: tokenFor('SN') })
  assertEquals([entry.body.consentNeeded, entry.body.consent.version, entry.body.consent.body], [true, version, `본문 ${mark}`])
  // 지난 판을 띄워 둔 화면에서 보낸 동의는 받지 않고, 새 본문을 돌려준다
  const stale = await c.call('otp/request', { token: tokenFor('SN'), consentVersion: before.current })
  assertEquals([stale.status, stale.body.error?.code, stale.body.error?.extra?.version, stale.body.error?.extra?.body], [428, 'CONSENT_REQUIRED', version, `본문 ${mark}`])
  assertEquals((await c.call('otp/request', { token: tokenFor('SN'), consentVersion: version })).status, 200)
  assertEquals((await c.call('otp/verify', { token: tokenFor('SN'), code: await latestOtp(LAST4) })).status, 200)
  assertEquals((await new Client().call('entry', { token: tokenFor('SN') })).body.consentNeeded, false)
  await snAgreed(null)
  await adminDb().from('recipient_consents').delete().eq('recipient_id', await snId())
})

Deno.test('약관: 게시한 판은 고치거나 지울 수 없다', async () => {
  const db = adminDb()
  const upd = await db.from('terms_versions').update({ body: '몰래 고침' }).eq('doc', 'owner_consent').eq('version', 1)
  assert(upd.error, 'update 가 막혀야 한다')
  const del = await db.from('terms_versions').delete().eq('doc', 'owner_consent').eq('version', 1)
  assert(del.error, 'delete 가 막혀야 한다')
  const row = (await db.from('terms_versions').select('title').eq('doc', 'owner_consent').eq('version', 1).single()).data
  assertEquals(row?.title, '서랍 이용을 위한 개인정보 수집·이용 동의')
})

Deno.test('처리방침: 게시하면 고객 화면에 링크가 생기고, 지난 판도 볼 수 있다. 다시 동의받기와는 무관하다', async () => {
  const consentBefore = await ownerTermsNow()
  const mark = stamp()
  const bad = await as(HQ).call('ops/terms/publish', { doc: 'privacy_policy', title: '개인정보 처리방침', body: `## 1판 ${mark}`, changeNote: '처음' })
  assertEquals([bad.status, bad.body.error?.extra?.problems], [422, ['effectiveOn']])

  const one = await as(HQ).call('ops/terms/publish', {
    doc: 'privacy_policy', title: '개인정보 처리방침', body: `## 처리 목적 ${mark}\n\n| 구분 | 기간 |\n| --- | --- |\n| 접속 기록 | 2년 |`, changeNote: '처음', effectiveOn: '2026-12-01',
  })
  assertEquals(one.status, 200, JSON.stringify(one.body))
  const v1 = one.body.versions[0].version as number
  const two = await as(HQ).call('ops/terms/publish', {
    doc: 'privacy_policy', title: '개인정보 처리방침', body: `## 처리 목적 ${mark} 고침`, changeNote: '위탁 업체 추가', effectiveOn: '2027-01-01',
  })
  assertEquals(two.body.versions[0].version, v1 + 1)

  // 고객 화면은 세션 없이 본다
  assertEquals((await new Client().call('entry', { token: tokenFor('SN') })).body.hasPrivacy, true)
  assertEquals((await new Client().call('help')).body.hasPrivacy, true)
  const now = await new Client().call('terms/privacy')
  assertEquals([now.status, now.body.latest, now.body.doc.version, now.body.doc.effectiveOn, now.body.doc.bodyMd], [200, v1 + 1, v1 + 1, '2027-01-01', `## 처리 목적 ${mark} 고침`])
  assertEquals(now.body.history.slice(0, 2).map((h: { version: number; effectiveOn: string }) => [h.version, h.effectiveOn]), [[v1 + 1, '2027-01-01'], [v1, '2026-12-01']])
  const old = await new Client().call(`terms/privacy?v=${v1}`)
  assert(old.body.doc.bodyMd.includes('| 접속 기록 | 2년 |'))
  assertEquals((await new Client().call('terms/privacy?v=999999')).body.doc, null)
  assertEquals((await new Client().call('terms/privacy?v=abc')).status, 422)
  // 응답에 누가 게시했는지·바뀐 점 같은 내부 기록은 없다
  assertEquals(Object.keys(now.body.doc).sort(), ['bodyMd', 'effectiveOn', 'publishedAt', 'title', 'version'])
  assertEquals(await ownerTermsNow(), consentBefore)
})
