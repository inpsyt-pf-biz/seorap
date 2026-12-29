import { assertEquals } from '@std/assert'
import { GROUPS, board, boardItem, boardText, type BoardItem } from './board.ts'
import type { ListedSession, NaverSummary, PurchaseRow, SessionStatus } from './purchases.ts'
import type { RequestEvent } from './request.ts'

const NOW = new Date('2026-12-29T10:00:00+09:00')
let id = 0
const ev = (kind: RequestEvent['kind'], over: Partial<RequestEvent> = {}): RequestEvent =>
  ({ id: ++id, session_id: 's', at: '2026-12-28T10:00:00+09:00', kind, to_status: null, to_center: 'c1', undo_of: null, note: null, by_center: false, ...over })
const sent = (over: Partial<RequestEvent> = {}) => ev('assigned', { to_status: 'requested', ...over })
const booked = (over: Partial<RequestEvent> = {}) => ev('status_changed', { to_status: 'confirmed', by_center: true, ...over })
const ses = (status: SessionStatus, over: Partial<ListedSession> = {}): ListedSession =>
  ({ id: 's', seq: 1, status, center_id: status === 'unassigned' ? null : 'c1', scheduled_at: status === 'confirmed' || status === 'completed' ? '2027-01-06T19:00:00+09:00' : null, duration_min: null, events: [], seen: null, ...over })
type Over = Partial<{ id: string; app: boolean; submitted: string; consent: boolean; paid: string | null; tests: string[]; naver: Partial<NaverSummary>; name: string }>
const row = (sessions: ListedSession[], o: Over = {}): PurchaseRow => ({
  id: o.id ?? 'p', purchase_type: 'test_main', product_name: 'STS', paid_at: o.paid === undefined ? '2026-12-20T10:00:00+09:00' : o.paid, source: 'manual', created_at: '2026-12-20T10:00:00+09:00', sessions,
  applications: o.app === false ? null : { client_name: '김예시', client_phone: '010-0000-0001', guardian_name: null, guardian_phone: null, test_name: null, submitted_at: o.submitted ?? '2026-12-28T10:00:00+09:00', residence: null, preferred_method: null, preferred_schedule: null, consent_third_party: o.consent ?? true },
  naver_product_orders: o.naver ? { naver_product_order_id: '1', product_order_status: 'PAYED', claim_status: null, option_name: null, needs_review: false, ...o.naver } : null,
  naver_orderers: null, purchase_tests: (o.tests ?? []).map((exam_status, i) => ({ test_name: 'STS', unit_no: i + 1, exam_status })),
})
const at = (r: PurchaseRow) => { const x = boardItem(r, NOW); return x.todo ?? x.group }
const text = (r: PurchaseRow) => boardText(boardItem(r, NOW), (c) => ({ c1: '마음숲', c2: '온담' })[c], NOW)

Deno.test('묶음: 회차의 상태마다 한 곳에 들어간다', () => {
  assertEquals(at(row([ses('unassigned')])), 'assign')
  assertEquals(at(row([ses('unassigned')], { consent: false })), 'blocked')
  assertEquals(at(row([ses('requested', { events: [sent()] })])), 'calling')
  assertEquals(at(row([ses('unable')])), 'reassign')
  assertEquals(at(row([ses('completed')])), 'completed')
  assertEquals(at(row([ses('cancelled')])), 'cancelled')
  assertEquals(at(row([])), 'testOnly')
  // 신청서가 없으면 사흘째부터 독촉한다(한국 날짜)
  assertEquals([at(row([ses('unassigned')], { app: false, paid: '2026-12-26T00:30:00+09:00' })), at(row([ses('unassigned')], { app: false, paid: '2026-12-27T00:30:00+09:00' }))], ['application', 'waiting'])
})

Deno.test('묶음: 센터가 확정하거나 바꾸면 새로 확정된 일정에, 열어 보면 예약 확정에', () => {
  const ok = booked()
  assertEquals(at(row([ses('confirmed', { events: [sent(), ok] })])), 'fresh')
  assertEquals(at(row([ses('confirmed', { events: [sent(), ok], seen: ok.id })])), 'booked')
  const moved = ev('rescheduled', { to_status: 'confirmed', by_center: true })
  const again = row([ses('confirmed', { events: [sent(), ok, moved], seen: ok.id })])
  assertEquals([at(again), text(again).main], ['fresh', '센터가 일정을 바꿨어요'])
  // 인싸이트가 대신 확정하거나 바꾼 것은 새 일정이 아니다
  assertEquals(at(row([ses('confirmed', { events: [sent(), booked({ by_center: false })] })])), 'booked')
  // 상담일이 지났으면 상담 완료를 누를 차례다
  assertEquals(at(row([ses('confirmed', { scheduled_at: '2026-12-29T09:00:00+09:00', events: [sent(), ok] })])), 'over')
})

Deno.test('할 일: 상담이 가까운데 검사가 남았으면 새 일정을 열어 본 뒤에 올라온다', () => {
  const ok = booked()
  const near = (seen: number | null, tests: string[]) => row([ses('confirmed', { scheduled_at: '2027-01-01T19:00:00+09:00', events: [ok], seen })], { tests })
  assertEquals([at(near(null, ['unused'])), at(near(ok.id, ['unused'])), at(near(ok.id, ['completed', 'deleted']))], ['fresh', 'exam', 'booked'])
})

Deno.test('할 일: 주문이 취소되거나 바뀐 건은 상담 상태와 상관없이 올라온다', () => {
  const claim = { claim_status: 'CANCEL_REQUEST' }
  for (const s of [ses('requested'), ses('confirmed', { events: [booked()] }), ses('completed')]) assertEquals(at(row([s], { naver: claim })), 'claim')
  assertEquals([at(row([], { naver: claim })), at(row([ses('confirmed')], { naver: { needs_review: true } }))], ['claim', 'review'])
  assertEquals(at(row([ses('confirmed', { scheduled_at: '2027-01-01T19:00:00+09:00' })], { naver: claim, tests: ['unused'] })), 'exam')
})

Deno.test('회차가 여럿이면 회차마다 따져 먼저 손대야 하는 회차를 대표로 삼는다', () => {
  const pick = (...list: ListedSession[]) => { const x = boardItem(row(list.map((s, i) => ({ ...s, id: `s${i + 1}`, seq: i + 1, events: s.events.map((e) => ({ ...e, session_id: `s${i + 1}` })) }))), NOW); return [x.todo ?? x.group, x.session?.id, x.alsoFresh] }
  for (const first of ['requested', 'confirmed', 'completed'] as const) assertEquals(pick(ses(first), ses('unable')), ['reassign', 's2', false], first)
  assertEquals(pick(ses('confirmed', { events: [booked()] }), ses('unassigned')), ['assign', 's2', true])
  assertEquals(pick(ses('requested'), ses('confirmed', { events: [booked()] })), ['fresh', 's2', false])
  assertEquals(pick(ses('completed'), ses('confirmed')), ['booked', 's2', false])
  assertEquals(pick(ses('completed'), ses('cancelled')), ['completed', 's1', false])
})

Deno.test('묶음 안의 순서', () => {
  const ids = (list: PurchaseRow[]) => { const b = board(list, NOW); return Object.fromEntries(GROUPS.filter((g) => b[g].length).map((g) => [g, b[g].map((x) => x.row.id).join(' ')])) }
  const ok1 = booked(), ok2 = booked()
  assertEquals(ids([
    row([ses('unassigned')], { id: 'nudge', app: false }), row([ses('unassigned')], { id: 'new' }), row([ses('unassigned')], { id: 'old', submitted: '2026-12-22T10:00:00+09:00' }), row([ses('unable')], { id: 'back' }),
    row([ses('requested', { events: [sent()] })], { id: 'later' }), row([ses('requested', { events: [sent()] })], { id: 'sooner', submitted: '2026-12-23T10:00:00+09:00' }), row([ses('requested', { seq: 2, events: [sent()] })], { id: 'nodue', submitted: '2026-12-01T10:00:00+09:00' }),
    row([ses('confirmed', { events: [ok1] })], { id: 'first' }), row([ses('confirmed', { events: [ok2] })], { id: 'latest' }),
    row([ses('confirmed', { scheduled_at: '2027-01-09T10:00:00+09:00' })], { id: 'far' }), row([ses('confirmed')], { id: 'near' }),
  ]), { todo: 'back old new nudge', calling: 'sooner later nodue', fresh: 'latest first', booked: 'near far' })
})

Deno.test('한 줄에 적는 글', () => {
  const pick = (r: PurchaseRow) => { const x = text(r); return [x.tag?.label ?? null, x.main, x.sub, x.side, x.sideSub, x.late] }
  assertEquals(pick(row([ses('unassigned')])), ['미배정', '센터에 예약을 요청해 주세요', null, '1월 7일(목)까지 연락', '아직 센터를 정하지 않았어요', false])
  assertEquals(pick(row([ses('unassigned')], { submitted: '2026-12-10T10:00:00+09:00' })).slice(3), ['연락 기한이 지났어요', '아직 센터를 정하지 않았어요', true])
  assertEquals(pick(row([ses('unassigned')], { app: false })), ['미배정', '신청서를 독촉해 주세요. 9일째예요', null, null, '신청서를 아직 안 냈어요', false])
  const no = ses('unable', { events: [sent(), ev('status_changed', { to_status: 'unable', by_center: true })] })
  assertEquals(pick(row([no])), ['상담 불가', '다른 센터에 요청해 주세요', null, '1월 7일(목)까지 연락', '마음숲에서 맡기 어렵다고 했어요', false])
  assertEquals(pick(row([ses('requested', { events: [sent()] })])), [null, '아직 전화한 기록이 없어요', '12월 28일(월)에 요청했어요', '1월 7일(목)까지 연락', '마음숲', false])
  assertEquals(pick(row([ses('requested', { events: [sent(), ev('missed_call', { at: '2026-12-29T09:00:00+09:00', by_center: true })] })])).slice(1, 3), ['1번 전화했는데 안 받으셨어요', '마지막 전화 오늘 오전 9시'])
  assertEquals(pick(row([ses('confirmed', { events: [booked()] })])), ['예약 확정', '센터가 일정을 공유했어요', null, '1월 6일(수) 오후 7시', '마음숲', false])
  assertEquals(pick(row([ses('confirmed')], { tests: ['completed', 'unused'] })), [null, '검사 2개 중 1개 남았어요', null, '1월 6일(수) 오후 7시', '마음숲', false])
  assertEquals(pick(row([ses('confirmed')], { naver: { claim_status: 'CANCEL_REQUEST' } })), ['취소 요청', '취소·반품 요청을 확인해 주세요', null, '1월 6일(수) 오후 7시', '예약 확정 · 마음숲', false])
  assertEquals(pick(row([ses('completed'), ses('confirmed', { id: 's2', seq: 2, center_id: 'c2' })])).slice(3, 5), ['1월 6일(수) 오후 7시', '2회차 · 온담'])
  assertEquals(pick(row([ses('cancelled', { events: [ev('status_changed', { to_status: 'cancelled', note: '고객 사정' })] })])).slice(1, 3), ['취소했어요', '고객 사정'])
  // 어떤 건도 빈 줄이 되지 않는다
  const all: BoardItem[] = Object.values(board([row([]), row([ses('confirmed')]), row([ses('unassigned')], { app: false, paid: null })], NOW)).flat()
  assertEquals(all.length, 3)
})
