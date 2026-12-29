import { assertEquals } from '@std/assert'
import { inboxCandidates, inboxTwins, maskedNameMatches, sameClient, type InboxItem } from './inbox.ts'
import type { PurchaseRow } from './purchases.ts'

const purchase = (id: string, opts: { name?: string; tel?: string; type?: PurchaseRow['purchase_type']; paid?: string; hasApp?: boolean }): PurchaseRow => ({
  id, purchase_type: opts.type === undefined ? 'test_main' : opts.type, product_name: null, paid_at: opts.paid ?? null, source: 'naver',
  created_at: '2026-10-01T00:00:00Z',
  applications: opts.hasApp ? { client_name: 'x', client_phone: null, guardian_name: null, guardian_phone: null, test_name: null, submitted_at: null, residence: null, preferred_method: null, preferred_schedule: null, consent_third_party: true } : null,
  naver_product_orders: null,
  naver_orderers: { name_masked: opts.name ?? null, tel_masked: opts.tel ?? null },
  purchase_tests: [],
  sessions: [],
})

const item: InboxItem = {
  id: 'i1', purchase_type: 'test_main', submitted_at: '2026-10-05T10:00:00+09:00', client_name: '거너더', guardian_name: '거보호',
  client_phone: '010-0000-1999', guardian_phone: '010-0000-2116', test_name: null, naver_product_order_id: null, created_at: '2026-10-05T00:00:00Z',
}

Deno.test('가린 이름 맞추기: 길이·첫 글자·끝 글자', () => {
  assertEquals(maskedNameMatches('거*호', '거보호'), true)
  assertEquals(maskedNameMatches('거*호', '거보'), false)
  assertEquals(maskedNameMatches('이*', '이샘'), true)
  assertEquals(maskedNameMatches(null, '이샘'), false)
})

Deno.test('같은 고객: 이름이 같고 본인이나 보호자의 번호가 하나라도 같을 때', () => {
  const c = (client_name: string | null, client_phone: string | null, guardian_name: string | null = null, guardian_phone: string | null = null) => ({ client_name, client_phone, guardian_name, guardian_phone })
  assertEquals(sameClient(c('김예시', '010-0000-0001'), c('김 예시', '01000000001')), true)
  assertEquals(sameClient(c('김예시', null, '김보호', '010-0000-0002'), c('김예시', '010-0000-0002')), true)
  // 시트에서 맨 앞 0이 빠졌거나 +82로 적은 번호
  for (const tel of ['1000003307', '+82 10-0000-3307', '010 0000 3307']) assertEquals(sameClient(c('김예시', tel), c('김예시', '010-0000-3307')), true, tel)
  // 한 보호자가 두 자녀를 신청한 경우, 이름만 같은 경우, 비어 있는 경우
  assertEquals(sameClient(c('김첫째', null, '김보호', '010-0000-0002'), c('김둘째', null, '김보호', '010-0000-0002')), false)
  assertEquals(sameClient(c('김예시', '010-0000-0001'), c('김예시', '010-0000-0009')), false)
  assertEquals([sameClient(c(null, null), c(null, null)), sameClient(c('김예시', null), c('김예시', null))], [false, false])
})

Deno.test('대기함의 신청서와 같은 고객이 이미 신청한 건을 최근 순으로 찾는다', () => {
  const applied = (id: string, submitted_at: string, client_name = '거너더') => {
    const p = purchase(id, { hasApp: true })
    return { ...p, applications: { ...p.applications!, client_name, client_phone: '01000001999', submitted_at } }
  }
  assertEquals(inboxTwins(item, [applied('old', '2026-09-01T00:00:00Z'), applied('new', '2026-10-04T00:00:00Z'), applied('other', '2026-10-04T00:00:00Z', '노도로'), purchase('none', { tel: '010-****-1999' })]).map((p) => p.id), ['new', 'old'])
})

Deno.test('후보: 연락처 끝 4자리·이름이 맞는 건만, 점수 순, 신청서가 이미 있으면 뺀다', () => {
  const rows = [
    purchase('phone+name+type+date', { name: '거*호', tel: '010-****-2116', paid: '2026-10-04T09:00:00+09:00' }),
    purchase('phone-only', { name: '김*시', tel: '***-****-1999', type: 'group_buy' }),
    purchase('name-only', { name: '거*호', tel: '010-****-0000', type: 'group_buy' }),
    purchase('nothing', { name: '박*수', tel: '010-****-5555' }),
    purchase('has-app', { name: '거*호', tel: '010-****-2116', hasApp: true }),
  ]
  const c = inboxCandidates(item, rows)
  assertEquals(c.map((x) => [x.purchase.id, x.score]), [['phone+name+type+date', 7], ['phone-only', 3], ['name-only', 2]])
  assertEquals(c[0].reasons, ['phone', 'name', 'type', 'date'])
})
