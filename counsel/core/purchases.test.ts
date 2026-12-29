import { assertEquals } from '@std/assert'
import { LEDGER_MAX } from '../../supabase/functions/_shared/core/counselForm.ts'
import {
  EMPTY_APPLICATION, EMPTY_PURCHASE_INPUT, PURCHASE_TYPES, SESSION_STATUSES, clientLabel, contactLabel, examDeadline, requestBlock, validatePurchaseInput,
  type ApplicationSummary,
} from './purchases.ts'

const sql = Deno.readTextFileSync(new URL('../supabase/migrations/20261012000003_purchases_sessions.sql', import.meta.url))
function checkList(column: string): string[] {
  const m = new RegExp(`${column} [^\\n]*check \\(${column} in \\(([^)]*)`, 's').exec(sql)
    ?? new RegExp(`check \\(${column} in \\(([^)]*)`, 's').exec(sql)
  if (!m) throw new Error(`CHECK for ${column} not found`)
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1])
}

Deno.test('구매 구분·상담 상태가 DB CHECK 와 같다', () => {
  assertEquals(checkList('purchase_type'), [...PURCHASE_TYPES])
  assertEquals(checkList('status'), [...SESSION_STATUSES])
})

Deno.test('신청서 답의 길이 한도가 원장 칸과 같다', () => {
  for (const [column, max] of Object.entries(LEDGER_MAX)) {
    assertEquals([column, Number(new RegExp(`^  ${column} text check \\(char_length\\(${column}\\) <= (\\d+)\\)`, 'm').exec(sql)?.[1])], [column, max])
  }
})

const app = (over: Partial<ApplicationSummary> = {}): ApplicationSummary => ({
  client_name: '김예시', client_phone: '010-0000-0001', guardian_name: null, guardian_phone: null, test_name: null, submitted_at: null, residence: null, preferred_method: null, preferred_schedule: null, consent_third_party: true, ...over,
})

Deno.test('이름 칸: 고객, 보호자, 네이버 주문자(가린 이름) 순', () => {
  assertEquals(clientLabel({ applications: app(), naver_orderers: null }), '김예시')
  assertEquals(clientLabel({ applications: app({ client_name: null, guardian_name: '박보호' }), naver_orderers: null }), '박보호')
  assertEquals(clientLabel({ applications: null, naver_orderers: { name_masked: '하*호', tel_masked: null } }), '하*호')
  assertEquals(clientLabel({ applications: null, naver_orderers: null }), '-')
})

Deno.test('예약을 요청할 수 없는 이유', () => {
  assertEquals([null, app({ consent_third_party: false }), app({ client_phone: ' ' }), app({ client_phone: null, guardian_phone: '010-0000-0002' }), app()].map(requestBlock), ['no_application', 'no_consent', 'no_phone', null, null])
})

Deno.test('등록 입력 검사', () => {
  assertEquals(validatePurchaseInput(EMPTY_PURCHASE_INPUT), { client_name: 'purchase.error.nameRequired' })
  assertEquals(validatePurchaseInput({ ...EMPTY_PURCHASE_INPUT, with_application: false }), {})
  const app = { ...EMPTY_APPLICATION, guardian_name: '박보호', reason: '가'.repeat(2001) }
  assertEquals(validatePurchaseInput({ ...EMPTY_PURCHASE_INPUT, application: app }), { application: 'purchase.error.tooLong' })
  const bad = (naver_product_order_id: string) => validatePurchaseInput({ ...EMPTY_PURCHASE_INPUT, with_application: false, naver_product_order_id })
  assertEquals(bad('1'.repeat(41)), { naver_product_order_id: 'purchase.error.orderNoFormat' })
  assertEquals(bad('DEMO-1'), { naver_product_order_id: 'purchase.error.orderNoFormat' })
  assertEquals(bad(' 2026101200000001 '), {})
})

Deno.test('연락처 표시', () => {
  const r = { applications: app({ client_phone: '010-1234-5678' }), naver_orderers: null }
  assertEquals(contactLabel(r), '010-1234-5678')
  assertEquals(contactLabel({ applications: null, naver_orderers: { name_masked: null, tel_masked: '010-****-5678' } }), '010-****-5678')
  assertEquals(contactLabel({ applications: null, naver_orderers: null }), null)
})

Deno.test('응시 기한: 상담 3일 전부터 상담일까지, 안 끝난 검사가 있으면 늦음', () => {
  const s = { status: 'confirmed' as const, scheduled_at: '2026-11-02T05:00:00Z' } // 한국 11-02 14:00
  assertEquals(examDeadline(s, [{ exam_status: 'completed' }, { exam_status: 'unused' }], '2026-10-29'),
    { session: '2026-11-02', due: '2026-10-30', daysLeft: 4, missing: 1, late: false })
  assertEquals(examDeadline(s, [{ exam_status: 'completed' }, { exam_status: 'unused' }], '2026-10-30')?.late, true)
  assertEquals(examDeadline(s, [{ exam_status: 'completed' }, { exam_status: 'deleted' }], '2026-10-31')?.late, false)
  assertEquals(examDeadline({ status: 'requested', scheduled_at: null }, [], '2026-10-30'), null)
})
