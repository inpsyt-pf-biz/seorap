// 화면이 DB를 부르는 곳은 이 파일 하나다. 나중에 서랍 어드민의 호출 방식이 달라져도 이 파일만 바꾼다.
import { CENTER_COLUMNS, type Center, type CenterInput } from '@counsel-core/centers.ts'
import { CounselError, toCounselError } from '@counsel-core/errors.ts'
import { NAVER_ORDER_COLUMNS, type NaverOrderInfo, type NaverOrdererMasked, type NaverSettlement } from '@counsel-core/naverOrder.ts'
import { PURCHASE_TEST_COLUMNS, type PurchaseTest } from '@counsel-core/exams.ts'
import type { FormLink, FormTemplateDetail, FormTemplateRow } from '@counsel-core/forms.ts'
import { INBOX_COLUMNS, type InboxItem } from '@counsel-core/inbox.ts'
import type { FormDefinition, LedgerAvailability } from '@seorap-core/counselForm.ts'
import { PURCHASE_LIST_COLUMNS, type ListedSession, type PurchaseInput, type PurchaseRow, type PurchaseType, type RequestBlock, type SessionStatus } from '@counsel-core/purchases.ts'
import { SESSION_EVENT_COLUMNS, type SessionAction, type SessionEvent, type SessionMethod } from '@counsel-core/sessions.ts'
import type { MyContext } from '../shell/session'
import { supabase } from '../shell/supabaseClient'

async function run<T>(request: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> {
  const { data, error } = await request
  if (error) throw toCounselError(error)
  return data as T
}

export function getMyContext(): Promise<MyContext> {
  return run<MyContext>(supabase.rpc('my_context'))
}

// 본사 행은 센터 목록에 보이지 않는다. 상담 건수는 장부에서 센 값(center_stats)을 붙인다.
export async function listCenters(): Promise<Center[]> {
  const [centers, stats] = await Promise.all([
    run<Center[]>(supabase.from('centers').select(CENTER_COLUMNS).eq('is_headquarters', false).order('name')),
    run<{ center_id: string; assigned_count: number; completed_count: number; open_count: number }[]>(
      supabase.from('center_stats').select('center_id, assigned_count, completed_count, open_count'),
    ),
  ])
  const byId = new Map(stats.map(({ center_id, ...counts }) => [center_id, counts]))
  return centers.map((c) => ({ ...c, ...byId.get(c.id) }))
}

type ReadSession = Omit<ListedSession, 'events' | 'seen'> & { session_seen: { event_id: number } | null; session_events: (Omit<ListedSession['events'][number], 'by_center'> & { actor: string | null })[] }
export async function listPurchases(): Promise<PurchaseRow[]> {
  const [rows, members] = await Promise.all([
    run<(Omit<PurchaseRow, 'sessions'> & { sessions: ReadSession[] })[]>(supabase.from('purchases').select(PURCHASE_LIST_COLUMNS).order('created_at', { ascending: false })),
    listCenterMembers(),
  ])
  return rows.map((r) => ({
    ...r,
    sessions: r.sessions.map(({ session_seen, session_events, ...s }) => ({ ...s, seen: session_seen?.event_id ?? null, events: session_events.map((e) => ({ ...e, by_center: isCenter(members, e) })) })),
  }))
}

export type PurchaseDetail = {
  purchase: {
    purchase_type: PurchaseType | null; source: string; product_name: string | null; test_option: string | null; counsel_option: string | null
    paid_at: string | null; purchase_memo: string | null; admin_memo: string | null; version: number; created_at: string
  }
  application: Record<string, string | boolean | null> | null
  sensitive: { medication_diagnosis: string | null; result_file_url: string | null; extra: AnswerItem[] } | null
  marketing: { referral_source: string | null } | null
  // 서랍에서 낸 신청서의 템플릿·판, 원장 칸에 연결되지 않은 답(서랍 B2), 고객이 고른 가능한 때
  answers: { template_id: string; template_name: string; template_version: number; extra: AnswerItem[]; availability: LedgerAvailability | null } | null
  naver: NaverOrderInfo | null
  orderer: NaverOrdererMasked | null
  // 관리자가 아니면 DB가 0행을 돌려준다
  settlement: NaverSettlement | null
  sessions: SessionDetail[]
  events: LoggedEvent[]
  notes: PurchaseNote[]
  // 구매자 아래 검사들(실시 상태·응시자·결과지)
  tests: PurchaseTest[]
  // 기록·메모를 남긴 사람의 이름(user id → 이름)
  names: Record<string, string>
}

export type SessionDetail = {
  id: string
  seq: number
  status: SessionStatus
  center_id: string | null
  scheduled_at: string | null
  duration_min: number | null
  method: string | null
  assigned_at: string | null
  version: number
  // 인싸이트가 열어 본 마지막 확정·변경 기록의 번호
  seen: number | null
}

// by_center: 그 센터 계정이 남긴 기록인지
export type LoggedEvent = SessionEvent & { by_center: boolean }
export type PurchaseNote = { id: number; body: string; author: string | null; created_at: string }
export type AnswerItem = { id: string; label: string; value: string }

// 어느 계정이 어느 센터 소속인지('계정|센터'). 상담 기록을 센터가 남겼는지 인싸이트가 남겼는지 가를 때 쓴다.
// 그만둔 계정도 넣어야 예전 기록이 바뀌지 않는다
async function listCenterMembers(): Promise<Set<string>> {
  const rows = await run<{ user_id: string; center_id: string }[]>(supabase.from('center_members').select('user_id, center_id'))
  return new Set(rows.map((m) => `${m.user_id}|${m.center_id}`))
}
const isCenter = (members: Set<string>, e: { actor: string | null; to_center: string | null }) => members.has(`${e.actor}|${e.to_center}`)

// 구매 건 상세 페이지용. 민감정보·마케팅·주문자·정산은 표를 나눠 두고 따로 읽는다(볼 수 있는 사람이 다르다).
export async function getPurchaseDetail(purchaseId: string): Promise<PurchaseDetail> {
  const [purchase, application, sensitive, marketing, naver, orderer, settlement, sessionRows, notes, tests, answerRow] = await Promise.all([
    run<PurchaseDetail['purchase']>(supabase.from('purchases')
      .select('purchase_type, source, product_name, test_option, counsel_option, paid_at, purchase_memo, admin_memo, version, created_at').eq('id', purchaseId).single()),
    run<PurchaseDetail['application']>(supabase.from('applications').select('*').eq('purchase_id', purchaseId).maybeSingle()),
    run<PurchaseDetail['sensitive']>(supabase.from('application_sensitive').select('medication_diagnosis, result_file_url, extra').eq('purchase_id', purchaseId).maybeSingle()),
    run<PurchaseDetail['marketing']>(supabase.from('application_marketing').select('referral_source').eq('purchase_id', purchaseId).maybeSingle()),
    run<PurchaseDetail['naver']>(supabase.from('naver_product_orders').select(NAVER_ORDER_COLUMNS).eq('purchase_id', purchaseId).maybeSingle()),
    run<PurchaseDetail['orderer']>(supabase.from('naver_orderers').select('name_masked, tel_masked').eq('purchase_id', purchaseId).maybeSingle()),
    run<PurchaseDetail['settlement']>(supabase.from('naver_settlements')
      .select('expected_settlement_amount, payment_commission, channel_commission, sale_commission, shopping_interlock_commission').eq('purchase_id', purchaseId).maybeSingle()),
    // 회차와 그 기록은 한 번에 읽는다. 따로 읽으면 그사이 센터가 바꿨을 때 옛 일시를 보이면서 새 기록까지 본 것이 된다
    run<(Omit<SessionDetail, 'seen'> & { session_seen: { event_id: number } | null; session_events: SessionEvent[] })[]>(supabase.from('sessions')
      .select(`id, seq, status, center_id, scheduled_at, duration_min, method, assigned_at, version, session_seen(event_id), session_events(${SESSION_EVENT_COLUMNS})`).eq('purchase_id', purchaseId).order('seq')),
    run<PurchaseNote[]>(supabase.from('purchase_notes').select('id, body, author, created_at').eq('purchase_id', purchaseId).order('created_at', { ascending: false })),
    run<PurchaseTest[]>(supabase.from('purchase_tests').select(PURCHASE_TEST_COLUMNS).eq('purchase_id', purchaseId).order('unit_no').order('created_at')),
    run<{ template_id: string; template_version: number; extra: AnswerItem[]; availability: LedgerAvailability | null; form_templates: { name: string } } | null>(
      supabase.from('application_answers').select('template_id, template_version, extra, availability, form_templates(name)').eq('purchase_id', purchaseId).maybeSingle(),
    ),
  ])
  const answers = answerRow
    ? { template_id: answerRow.template_id, template_name: answerRow.form_templates.name, template_version: answerRow.template_version, extra: answerRow.extra, availability: answerRow.availability }
    : null
  const sessions = sessionRows.map(({ session_seen, session_events: _events, ...s }) => ({ ...s, seen: session_seen?.event_id ?? null }))
  const members = await listCenterMembers()
  const events = sessionRows.flatMap((s) => s.session_events)
    .sort((x, y) => Date.parse(y.at) - Date.parse(x.at) || y.id - x.id)
    .map((e) => ({ ...e, by_center: isCenter(members, e) }))
  const people = [...new Set([...events.map((e) => e.actor), ...notes.map((n) => n.author)].filter((x): x is string => !!x))]
  const profiles = people.length === 0 ? [] : await run<{ user_id: string; display_name: string }[]>(
    supabase.from('profiles').select('user_id, display_name').in('user_id', people),
  )
  const names = Object.fromEntries(profiles.map((x) => [x.user_id, x.display_name]))
  return { purchase, application, sensitive, marketing, answers, naver, orderer, settlement, sessions, events, notes, tests, names }
}

// 신청서 템플릿 (서랍 B2). 쓰기는 DB 함수로만, 판은 고칠 수 없다
export async function listFormTemplates(): Promise<FormTemplateRow[]> {
  const [templates, links] = await Promise.all([
    run<Omit<FormTemplateRow, 'link_count'>[]>(supabase.from('form_templates').select('id, name, published_version, version, updated_at').order('name')),
    run<{ template_id: string }[]>(supabase.from('form_product_links').select('template_id')),
  ])
  return templates.map((x) => ({ ...x, link_count: links.filter((l) => l.template_id === x.id).length }))
}

export function getFormTemplate(id: string): Promise<FormTemplateDetail> {
  return run<FormTemplateDetail>(supabase.from('form_templates').select('id, name, draft, published_version, version').eq('id', id).single())
}

export function createFormTemplate(name: string, draft: FormDefinition): Promise<string> {
  return run<string>(supabase.rpc('rpc_create_form_template', { p_name: name, p_draft: draft }))
}

export function duplicateFormTemplate(id: string, name: string): Promise<string> {
  return run<string>(supabase.rpc('rpc_duplicate_form_template', { p_id: id, p_name: name }))
}

export function saveFormDraft(id: string, version: number, name: string | null, draft: FormDefinition): Promise<number> {
  return run<number>(supabase.rpc('rpc_save_form_draft', { p_id: id, p_version: version, p_name: name, p_draft: draft }))
}

export function publishFormTemplate(id: string, version: number): Promise<number> {
  return run<number>(supabase.rpc('rpc_publish_form_template', { p_id: id, p_version: version }))
}

export function listFormLinks(): Promise<FormLink[]> {
  return run<FormLink[]>(supabase.from('form_product_links').select('manage_code, template_id, purchase_type, flow, enabled, label').order('manage_code'))
}

export async function setFormLink(l: Omit<FormLink, 'flow'>): Promise<void> {
  await run(supabase.rpc('rpc_set_form_link', {
    p_manage_code: l.manage_code, p_template_id: l.template_id, p_purchase_type: l.purchase_type, p_enabled: l.enabled, p_label: l.label,
  }))
}

export function updateSession(
  sessionId: string, version: number, action: SessionAction, scheduledAt: string | null, duration: number | null, method: string | null, reason: string,
): Promise<number> {
  return run<number>(supabase.rpc('rpc_update_session', {
    p_session_id: sessionId, p_version: version, p_action: action, p_scheduled_at: scheduledAt, p_duration_min: duration, p_method: method, p_reason: reason,
  }))
}

// 센터가 확정하거나 바꾼 일정을 열어 봤다고 남긴다. 목록의 '새로 확정된 일정'에서 내려간다
export async function markSessionSeen(sessionId: string, eventId: number): Promise<void> {
  await run(supabase.rpc('rpc_mark_session_seen', { p_session_id: sessionId, p_event_id: eventId }))
}

// 요청을 보낸 뒤 센터에 남기는 말. 화면이 보던 센터가 그사이 바뀌었으면 남기지 않는다. 비우면 지운 것이 된다
export function setCenterNote(sessionId: string, centerId: string, note: string): Promise<number> {
  return run<number>(supabase.rpc('rpc_set_center_note', { p_session_id: sessionId, p_center_id: centerId, p_note: note }))
}

export function addPurchaseNote(purchaseId: string, body: string): Promise<number> {
  return run<number>(supabase.rpc('rpc_add_purchase_note', { p_purchase_id: purchaseId, p_body: body }))
}

export function listInbox(): Promise<InboxItem[]> {
  return run<InboxItem[]>(supabase.from('application_inbox').select(INBOX_COLUMNS).eq('status', 'waiting').order('created_at'))
}

export async function countInbox(): Promise<number> {
  const { count, error } = await supabase.from('application_inbox').select('id', { count: 'exact', head: true }).eq('status', 'waiting')
  if (error) throw toCounselError(error)
  return count ?? 0
}

export async function attachInbox(inboxId: string, purchaseId: string): Promise<void> {
  await run(supabase.rpc('rpc_attach_inbox', { p_inbox_id: inboxId, p_purchase_id: purchaseId }))
}

export function createFromInbox(inboxIds: string[]): Promise<number> {
  return run<number>(supabase.rpc('rpc_create_from_inbox', { p_inbox_ids: inboxIds }))
}

export function dismissInbox(inboxIds: string[]): Promise<number> {
  return run<number>(supabase.rpc('rpc_dismiss_inbox', { p_inbox_ids: inboxIds }))
}

// 상품주문번호로 신청서가 아직 없는 구매 건을 찾는다(대기함에서 붙일 건 찾기)
export async function findPurchaseByOrderId(orderId: string): Promise<string | null> {
  const rows = await run<{ purchase_id: string; purchases: { applications: unknown } | null }[]>(supabase.from('naver_product_orders')
    .select('purchase_id, purchases(applications(purchase_id))').eq('naver_product_order_id', orderId.replace(/[\s-]/g, '')))
  const hit = rows.find((r) => !r.purchases?.applications)
  return hit?.purchase_id ?? null
}

export type CenterSession = {
  id: string
  seq: number
  status: SessionStatus
  scheduled_at: string | null
  duration_min: number | null
  assigned_at: string | null
  purchase_id: string
  purchases: {
    purchase_type: PurchaseType | null
    applications: { client_name: string | null; guardian_name: string | null } | null
    naver_orderers: { name_masked: string | null } | null
  } | null
}

export function listCenterSessions(centerId: string): Promise<CenterSession[]> {
  return run<CenterSession[]>(supabase.from('sessions')
    .select('id, seq, status, scheduled_at, duration_min, assigned_at, purchase_id, purchases(purchase_type, applications(client_name, guardian_name), naver_orderers(name_masked))')
    .eq('center_id', centerId).order('assigned_at', { ascending: false }))
}

export type Counselor = { id: string; name: string; memo: string | null; active: boolean; version: number }

export function listCounselors(centerId: string): Promise<Counselor[]> {
  return run<Counselor[]>(supabase.from('center_counselors').select('id, name, memo, active, version').eq('center_id', centerId).order('name'))
}

export function saveCounselor(centerId: string, c: { id: string | null; version: number; name: string; memo: string; active: boolean }): Promise<string> {
  return run<string>(supabase.rpc('rpc_save_counselor', {
    p_id: c.id, p_version: c.version, p_center_id: centerId, p_name: c.name, p_memo: c.memo, p_active: c.active,
  }))
}

export function setPurchaseType(purchaseId: string, version: number, type: PurchaseType): Promise<number> {
  return run<number>(supabase.rpc('rpc_set_purchase_type', { p_purchase_id: purchaseId, p_version: version, p_purchase_type: type }))
}

export async function resolveNaverReview(purchaseId: string): Promise<void> {
  await run(supabase.rpc('rpc_resolve_naver_review', { p_purchase_id: purchaseId }))
}

export function createPurchase(v: PurchaseInput): Promise<string> {
  return run<string>(supabase.rpc('rpc_create_purchase', {
    p_purchase_type: v.purchase_type,
    p_naver_product_order_id: v.naver_product_order_id,
    p_product_name: v.product_name,
    p_test_option: v.test_option,
    p_counsel_option: v.counsel_option,
    // 결제일만 고르면 그날 0시(한국 시각)로 둔다
    p_paid_at: v.paid_on ? `${v.paid_on}T00:00:00+09:00` : null,
    p_purchase_memo: v.purchase_memo,
    p_admin_memo: v.admin_memo,
    p_application: v.with_application ? v.application : null,
  }))
}

export function importApplications(type: PurchaseType, rows: Record<string, unknown>[]): Promise<{ attached: number; waiting: number; duplicates: number }> {
  return run(supabase.rpc('rpc_import_applications', { p_purchase_type: type, p_rows: rows }))
}

// blocked: 신청서·제3자 제공 동의·전화번호가 없어 요청하지 않은 회차
export type AssignResult = { assigned: number; skipped: number; blocked: { session_id: string; reason: RequestBlock }[] }
export function assignSessions(sessionIds: string[], centerId: string, note: string): Promise<AssignResult> {
  return run(supabase.rpc('rpc_assign_sessions', { p_session_ids: sessionIds, p_center_id: centerId, p_note: note }))
}

export async function getCenter(id: string): Promise<Center> {
  const c = await run<Center | null>(
    supabase.from('centers').select(CENTER_COLUMNS).eq('id', id).eq('is_headquarters', false).maybeSingle(),
  )
  if (!c) throw new CounselError('NOT_FOUND')
  return c
}

function centerParams(v: CenterInput) {
  return {
    p_name: v.name,
    p_status: v.status,
    p_location_sido: v.location_sido,
    p_location_sigungu: v.location_sigungu,
    p_latitude: v.latitude,
    p_longitude: v.longitude,
    p_target_groups: v.target_groups,
    p_specialties: v.specialties,
    p_regions: v.regions,
    p_delivery_modes: v.delivery_modes,
    p_phone: v.phone,
    p_address: v.address,
    p_operating_hours: v.operating_hours,
    p_contact_name: v.contact_name,
    p_contact_phone: v.contact_phone,
    p_contract_from: v.contract_from || null,
    p_contract_to: v.contract_to || null,
    p_memo: v.memo,
  }
}

export function createCenter(v: CenterInput): Promise<string> {
  return run<string>(supabase.rpc('rpc_create_center', centerParams(v)))
}

// 화면이 읽어 간 version 을 함께 보낸다. 그 사이 다른 사람이 고쳤으면 VERSION_CONFLICT 로 거부된다.
export function updateCenter(id: string, version: number, v: CenterInput): Promise<number> {
  return run<number>(supabase.rpc('rpc_update_center', { p_id: id, p_version: version, ...centerParams(v) }))
}

// 센터 공용 계정 (12-29). 센터는 표를 읽지 못하고, 정해진 칸만 돌려주는 아래 함수로만 본다.
// 상태에 따라 오는 칸이 다르다: 예약 요청에는 전화할 정보, 확정 뒤에는 신청 이유와 검사, 취소에는 이름과 일시만
export type CenterInfo = { name: string; phone: string | null; address: string | null; operating_hours: string | null }
type CenterItemBase = { id: string; seq: number; seq_count: number; client_name: string | null; scheduled_at: string | null; duration_min: number | null; method: string | null }
export type CenterContact = { client_phone: string | null; guardian_name: string | null; guardian_phone: string | null }
type CenterRequest = CenterContact & {
  submitted_at: string; product_name: string | null; preferred_schedule: string | null; preferred_method: string | null; note: string | null
}
// first_contact: 신청한 고객에게 처음 연락하는 건. 다음 회차와 한 번 확정했다가 다시 배정한 건은 아니다
// missed_calls: 이 요청을 받고 전화했는데 안 받으신 횟수, missed_at: 그 마지막 때
type CenterCalls = { first_contact: boolean; missed_calls: number; missed_at: string | null }
export type CenterRequested = CenterItemBase & CenterRequest & CenterCalls & { status: 'requested' }
export type CenterBooked = CenterItemBase & { status: 'confirmed' | 'completed'; tests_total: number; tests_left: number }
export type CenterItem = CenterRequested | CenterBooked | (CenterItemBase & { status: 'cancelled' })
export type CenterHome = { center: CenterInfo; hq_phone: string | null; sessions: CenterItem[] }

export type CenterEvent = { id: number; at: string; kind: SessionEvent['kind']; to_status: string | null; to_scheduled_at: string | null; to_duration_min: number | null; to_method: string | null; by_center: boolean }
type CenterVisitBase = CenterItemBase & CenterRequest & { version: number; client_birth: string | null; tests_pending: boolean; tests_locked: boolean; events: CenterEvent[] }
export type CenterRequestDetail = CenterVisitBase & CenterCalls & { status: 'requested'; availability: LedgerAvailability | null }
export type CenterBookedDetail = CenterVisitBase & {
  status: 'confirmed' | 'completed'; reason: string | null; expectation: string | null; counsel_field: string | null; together: string | null
  // 상담을 마친 건에는 없다
  availability?: LedgerAvailability | null
  tests: Pick<PurchaseTest, 'test_name' | 'unit_no' | 'exam_status'>[]
}
export type CenterCancelledDetail = CenterItemBase & { status: 'cancelled'; version: number }
export type CenterDetail = CenterRequestDetail | CenterBookedDetail | CenterCancelledDetail

export function getCenterHome(): Promise<CenterHome> {
  return run<CenterHome>(supabase.rpc('rpc_center_sessions'))
}

export function getCenterSession(id: string): Promise<CenterDetail> {
  return run<CenterDetail>(supabase.rpc('rpc_center_session', { p_session_id: id }))
}

type CenterPlan = { scheduledAt: string; duration: number; method: SessionMethod }
function updateCenterSession(id: string, version: number, action: 'confirm' | 'reschedule' | 'decline', plan: CenterPlan | null, reason: string | null): Promise<number> {
  return run<number>(supabase.rpc('rpc_center_update_session', {
    p_session_id: id, p_version: version, p_action: action, p_scheduled_at: plan?.scheduledAt ?? null, p_duration_min: plan?.duration ?? null, p_method: plan?.method ?? null, p_reason: reason,
  }))
}
export const confirmCenterSession = (id: string, version: number, scheduledAt: string, duration: number, method: SessionMethod) =>
  updateCenterSession(id, version, 'confirm', { scheduledAt, duration, method }, null)
export const rescheduleCenterSession = (id: string, version: number, plan: CenterPlan, reason: string) => updateCenterSession(id, version, 'reschedule', plan, reason)
export const declineCenterSession = (id: string, version: number, reason: string) => updateCenterSession(id, version, 'decline', null, reason)

// 전화했는데 안 받으셨다고 남긴다. 돌려받은 번호로 되돌린다
export function logMissedCall(id: string): Promise<number> {
  return run<number>(supabase.rpc('rpc_center_missed_call', { p_session_id: id }))
}
export async function undoMissedCall(id: string, eventId: number): Promise<void> {
  await run<null>(supabase.rpc('rpc_center_undo_missed_call', { p_session_id: id, p_event_id: eventId }))
}

// 서랍 도움말 (10-30)
export type HelpRow = {
  id: string; position: number; question: string; answer_md: string; buttons: { label: string; url: string }[]; hidden: boolean; updated_at: string
}
export async function listHelpItems(): Promise<HelpRow[]> {
  return run<HelpRow[]>(supabase.from('help_items').select('id, position, question, answer_md, buttons, hidden, updated_at').order('position'))
}
export async function getHelpContact(): Promise<string> {
  const rows = await run<{ contact_md: string }[]>(supabase.from('help_settings').select('contact_md'))
  return rows[0]?.contact_md ?? ''
}
export async function saveHelpItem(r: { id: string | null; question: string; answer_md: string; buttons: HelpRow['buttons']; hidden: boolean }): Promise<string> {
  return run<string>(supabase.rpc('rpc_save_help_item', {
    p_id: r.id, p_question: r.question, p_answer_md: r.answer_md, p_buttons: r.buttons, p_hidden: r.hidden,
  }))
}
export async function deleteHelpItem(id: string): Promise<void> {
  await run(supabase.rpc('rpc_delete_help_item', { p_id: id }))
}
// 끌어 놓은 뒤의 순서 전체. 그사이 다른 관리자가 질문을 더하거나 지웠으면 VERSION_CONFLICT
export async function reorderHelpItems(ids: string[]): Promise<void> {
  await run(supabase.rpc('rpc_reorder_help_items', { p_ids: ids }))
}
export async function saveHelpContact(md: string): Promise<void> {
  await run(supabase.rpc('rpc_save_help_contact', { p_contact_md: md }))
}
