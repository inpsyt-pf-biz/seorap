// 구매 건·상담 상태 규칙. 허용값은 DB CHECK(20261012000003_purchases_sessions.sql)와 같아야 하고 purchases.test.ts 가 대조한다.
import { EXAM_DUE_DAYS } from '../../supabase/functions/_shared/core/counselBooking.ts'
import { formatKstDate } from '../../supabase/functions/_shared/core/time.ts'
import { addDays, dayDiff } from './dateRange.ts'
import { t, type CopyKey } from './copy.ko.ts'
import type { RequestEvent } from './request.ts'

// 구매 구분: 현행 구글폼 신청서 4종
export const PURCHASE_TYPES = ['test_main', 'counsel_main', 'sponsored', 'group_buy'] as const
export type PurchaseType = (typeof PURCHASE_TYPES)[number]

// 상담 상태(기획 문서 Step 3의 상태별 건수와 같은 이름)
// 미배정 → 예약 요청(센터에 배정되어 예약을 기다림) → 예약 확정 → 상담 완료. 이탈: 상담 불가, 취소
export const SESSION_STATUSES = ['unassigned', 'requested', 'confirmed', 'completed', 'unable', 'cancelled'] as const
export type SessionStatus = (typeof SESSION_STATUSES)[number]

// 네이버 상품 목록표에 없는 상품으로 들어온 구매 건은 구분이 비어 있다(미분류)
export function purchaseTypeLabel(v: string | null): string {
  if (v === null) return t('purchase.type.unclassified')
  return (PURCHASE_TYPES as readonly string[]).includes(v) ? t(`purchase.type.${v}` as CopyKey) : v
}

export function sessionStatusLabel(v: string): string {
  return (SESSION_STATUSES as readonly string[]).includes(v) ? t(`session.status.${v}` as CopyKey) : v
}

export type SessionSummary = { id: string; seq: number; status: SessionStatus; center_id: string | null; scheduled_at: string | null; duration_min: number | null }
// 목록에서 읽는 회차. seen 은 인싸이트가 열어 본 마지막 확정·변경 기록의 번호
export type ListedSession = SessionSummary & { events: RequestEvent[]; seen: number | null }

export type ApplicationSummary = {
  client_name: string | null
  client_phone: string | null
  guardian_name: string | null
  guardian_phone: string | null
  test_name: string | null
  submitted_at: string | null
  residence: string | null
  preferred_method: string | null
  preferred_schedule: string | null
  consent_third_party: boolean
}

export type NaverSummary = {
  naver_product_order_id: string
  product_order_status: string | null
  claim_status: string | null
  option_name: string | null
  needs_review: boolean
}

export type PurchaseRow = {
  id: string
  purchase_type: PurchaseType | null
  product_name: string | null
  paid_at: string | null
  source: 'manual' | 'sheet_import' | 'naver'
  created_at: string
  applications: ApplicationSummary | null
  naver_product_orders: NaverSummary | null
  // 주문자 가린 이름·연락처(본사만 읽는다). 신청서가 아직 없는 네이버 건의 이름 칸과 대기함 후보 찾기에 쓴다
  naver_orderers: { name_masked: string | null; tel_masked: string | null } | null
  purchase_tests: { test_name: string; unit_no: number | null; exam_status: string }[]
  sessions: ListedSession[]
}

export const PURCHASE_LIST_COLUMNS =
  'id, purchase_type, product_name, paid_at, source, created_at, '
  + 'applications(client_name, client_phone, guardian_name, guardian_phone, test_name, submitted_at, residence, preferred_method, preferred_schedule, consent_third_party), '
  + 'naver_product_orders(naver_product_order_id, product_order_status, claim_status, option_name, needs_review), naver_orderers(name_masked, tel_masked), '
  + 'purchase_tests(test_name, unit_no, exam_status), '
  + 'sessions(id, seq, status, center_id, scheduled_at, duration_min, session_seen(event_id), session_events(id, session_id, at, actor, kind, to_status, to_center, undo_of, note))'

// 센터에 예약을 요청할 수 없는 이유. 센터가 전화하려면 신청서·개인정보 제3자 제공 동의·전화번호가 모두 있어야 한다.
// DB 함수 counsel_private._request_block(20261229000001)과 같은 규칙이고, 최종 판정은 DB가 한다
export const REQUEST_BLOCKS = ['no_application', 'no_consent', 'no_phone'] as const
export type RequestBlock = (typeof REQUEST_BLOCKS)[number]

export function requestBlock(a: Pick<ApplicationSummary, 'client_phone' | 'guardian_phone' | 'consent_third_party'> | null): RequestBlock | null {
  if (!a) return 'no_application'
  if (!a.consent_third_party) return 'no_consent'
  return a.client_phone?.trim() || a.guardian_phone?.trim() ? null : 'no_phone'
}

export function requestBlockText(b: RequestBlock): string {
  return t(`assign.block.${b}` as CopyKey)
}

// 이름 칸: 내담자 이름, 없으면 보호자 이름, 신청서가 아직 없으면 네이버 주문자(가린 이름)
export function clientLabel(p: Pick<PurchaseRow, 'applications' | 'naver_orderers'>): string {
  return p.applications?.client_name ?? p.applications?.guardian_name ?? p.naver_orderers?.name_masked ?? t('center.empty')
}

// 이름 아래 연락처: 신청서의 내담자 번호, 없으면 보호자 번호, 신청서가 없으면 네이버 주문자(가린 번호)
export function contactLabel(p: Pick<PurchaseRow, 'applications' | 'naver_orderers'>): string | null {
  return p.applications?.client_phone || p.applications?.guardian_phone || p.naver_orderers?.tel_masked || null
}

// 신청서 독촉: 구매(결제) 뒤 이 날수가 지나도 신청서가 없으면 할 일에 올린다
export const APPLICATION_NUDGE_DAYS = 3

export type ExamDeadline = { session: string; due: string; daysLeft: number; missing: number; late: boolean }

// 예약이 확정된 회차의 응시 기한(STS 커플 P0 지표 "상담 3일 전까지 2매 모두 완료"). 날짜는 모두 한국 날짜. late = 오늘이 기한이거나 지났는데 아직 안 끝난 검사가 있음
export function examDeadline(s: { status: SessionStatus; scheduled_at: string | null }, tests: { exam_status: string }[], today: string): ExamDeadline | null {
  if (s.status !== 'confirmed' || !s.scheduled_at) return null
  const session = formatKstDate(s.scheduled_at)
  const due = addDays(session, -EXAM_DUE_DAYS)
  const missing = tests.filter((x) => x.exam_status !== 'completed' && x.exam_status !== 'deleted').length
  return { session, due, daysLeft: dayDiff(today, session), missing, late: missing > 0 && today >= due && today <= session }
}

// 신청서 칸. 직접 등록과 시트 가져오기가 같은 모양을 쓴다(DB 함수 _insert_application 의 jsonb 키와 같다).
export type ApplicationInput = {
  submitted_at: string | null
  client_name: string
  client_phone: string
  client_birth: string
  residence: string
  school: string
  guardian_name: string
  guardian_phone: string
  test_name: string
  counsel_field: string
  reason: string
  preferred_schedule: string
  preferred_method: string
  counseling_experience: string
  expectation: string
  request_note: string
  consent_third_party: boolean
  refund_policy_checked: boolean
  medication_diagnosis: string
  result_file_url: string
  referral_source: string
}

export const EMPTY_APPLICATION: ApplicationInput = {
  submitted_at: null, client_name: '', client_phone: '', client_birth: '', residence: '', school: '',
  guardian_name: '', guardian_phone: '', test_name: '', counsel_field: '', reason: '', preferred_schedule: '',
  preferred_method: '', counseling_experience: '', expectation: '', request_note: '',
  consent_third_party: false, refund_policy_checked: false, medication_diagnosis: '', result_file_url: '', referral_source: '',
}

// 칸별 최대 글자 수. DB CHECK 와 같다.
export const APPLICATION_LIMITS: Partial<Record<keyof ApplicationInput, number>> = {
  client_name: 50, client_phone: 30, client_birth: 30, residence: 100, school: 100, guardian_name: 50, guardian_phone: 30,
  test_name: 100, counsel_field: 200, reason: 2000, preferred_schedule: 500, preferred_method: 50, counseling_experience: 500,
  expectation: 2000, request_note: 2000, medication_diagnosis: 1000, result_file_url: 1000, referral_source: 500,
}

export function overLimitFields(a: ApplicationInput): (keyof ApplicationInput)[] {
  return (Object.keys(APPLICATION_LIMITS) as (keyof ApplicationInput)[])
    .filter((k) => String(a[k] ?? '').trim().length > (APPLICATION_LIMITS[k] ?? Infinity))
}

export type PurchaseInput = {
  purchase_type: PurchaseType
  naver_product_order_id: string
  product_name: string
  test_option: string
  counsel_option: string
  paid_on: string
  purchase_memo: string
  admin_memo: string
  with_application: boolean
  application: ApplicationInput
}

export const EMPTY_PURCHASE_INPUT: PurchaseInput = {
  purchase_type: 'test_main', naver_product_order_id: '', product_name: '', test_option: '', counsel_option: '', paid_on: '',
  purchase_memo: '', admin_memo: '', with_application: true, application: EMPTY_APPLICATION,
}

export type PurchaseInputErrors = Partial<Record<'naver_product_order_id' | 'client_name' | 'application', CopyKey>>

export function validatePurchaseInput(v: PurchaseInput): PurchaseInputErrors {
  const e: PurchaseInputErrors = {}
  const order = v.naver_product_order_id.trim()
  if (order && !/^[0-9]{1,40}$/.test(order)) e.naver_product_order_id = 'purchase.error.orderNoFormat'
  if (v.with_application) {
    if (!v.application.client_name.trim() && !v.application.guardian_name.trim()) e.client_name = 'purchase.error.nameRequired'
    if (overLimitFields(v.application).length > 0) e.application = 'purchase.error.tooLong'
  }
  return e
}
