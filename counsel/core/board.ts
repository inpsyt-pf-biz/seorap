// 구매 건 목록을 할 일 순서로 묶는다. 한 건은 한 묶음에만 나오고, 회차가 여럿이면 회차마다 따져 가장 먼저 손대야 하는 회차를 대표로 삼는다
import { callWhen, isoDayText, sessionSpan } from './booking.ts'
import { t, type CopyKey } from './copy.ko.ts'
import { dayDiff } from './dateRange.ts'
import { examSummary } from './exams.ts'
import { orderStatusText, orderTone } from './naverOrder.ts'
import { sameClient } from './inbox.ts'
import { APPLICATION_NUDGE_DAYS, examDeadline, requestBlock, requestBlockText, sessionStatusLabel, type ApplicationSummary, type ListedSession, type NaverSummary, type PurchaseRow, type RequestBlock, type SessionStatus } from './purchases.ts'
import { isFresh, isOver, requestDue, requestState, type RequestState } from './request.ts'
import { formatKstDate } from '../../supabase/functions/_shared/core/time.ts'

// 화면에 나오는 순서. 끝난 것과 상담 없이 검사만 산 건은 접어 둔다
export const GROUPS = ['todo', 'calling', 'fresh', 'booked', 'waiting', 'completed', 'cancelled', 'testOnly'] as const
export type GroupKey = (typeof GROUPS)[number]
export const FOLDED: readonly GroupKey[] = ['completed', 'cancelled', 'testOnly']

// 내가 할 일의 까닭. 앞에 있을수록 급하다. 취소나 반품은 다른 할 일을 소용없게 만들 수 있어 맨 앞에 둔다
export const TODO_KINDS = ['claim', 'review', 'closed', 'exam', 'reassign', 'assign', 'blocked', 'application', 'over'] as const
export type TodoKind = (typeof TODO_KINDS)[number]

export type BoardItem = {
  row: PurchaseRow
  group: GroupKey
  todo: TodoKind | null
  // 대표 회차와 그 회차의 예약 요청 상황. 검사만 산 건은 없다
  session: ListedSession | null
  request: RequestState | null
  due: { date: string; late: boolean } | null
  block: RequestBlock | null
  // 구매한 지 며칠 됐는지
  waited: number
  // 할 일로 올라온 건의 다른 회차에, 아직 열어 보지 않은 새 일정이 있다
  alsoFresh: boolean
  // 연락 기한이 지난 다른 회차. 대표 회차에 가려 놓치지 않게 함께 알린다
  lateSeq: number | null
  // 아직 끝나지 않은 다른 구매 건에 같은 고객이 있다(구글폼과 서랍에 두 번 신청한 경우)
  twin: boolean
}

// 주문 때문에 상담이 어떤 상태든 먼저 손대야 하는 일. 목록과 상세가 함께 쓴다.
// 취소나 반품이 끝난 주문에 끝나지 않은 상담이 남아 있으면, 상담을 이어 가지 않고 상담도 취소하게 한다
export function orderTodo(n: Pick<NaverSummary, 'product_order_status' | 'claim_status' | 'needs_review'> | null, sessions: { status: SessionStatus }[]): 'claim' | 'review' | 'closed' | null {
  if (!n) return null
  const tone = orderTone(n.product_order_status, n.claim_status)
  if (tone === 'warning') return 'claim'
  if (n.needs_review) return 'review'
  return tone === 'closed' && sessions.some((s) => s.status !== 'completed' && s.status !== 'cancelled') ? 'closed' : null
}

// 한 건에 회차가 여럿일 때 대표를 고르는 순서. 묶음이 화면에 나오는 순서와는 다르다(새로 확정된 일정은 연락 중보다 먼저 알린다)
const PICK: GroupKey[] = ['todo', 'fresh', 'calling', 'booked', 'waiting', 'completed', 'cancelled']
// 고객이 아직 센터의 전화를 기다리는 상태
const AWAITING: SessionStatus[] = ['unassigned', 'requested', 'unable']
type Judged = Pick<BoardItem, 'group' | 'todo' | 'session' | 'request' | 'due'>
type Source = Pick<PurchaseRow, 'paid_at' | 'created_at' | 'sessions'> & {
  applications: Pick<ApplicationSummary, 'client_phone' | 'guardian_phone' | 'consent_third_party' | 'submitted_at'> | null
  purchase_tests: { exam_status: string }[]
}

const waitedDays = (row: Pick<PurchaseRow, 'paid_at' | 'created_at'>, now: Date) => dayDiff(formatKstDate(row.paid_at ?? row.created_at), formatKstDate(now.toISOString()))

// 회차마다 어느 묶음에 들어갈지 정하고, 먼저 손대야 하는 회차부터 늘어놓는다
function judged(row: Source, now: Date): Judged[] {
  const a = row.applications
  const block = requestBlock(a)
  const submittedAt = a ? a.submitted_at ?? row.created_at : null
  const today = formatKstDate(now.toISOString())
  const waited = waitedDays(row, now)

  const judge = (s: ListedSession): Judged => {
    const request = requestState(s, s.events)
    const as = (group: GroupKey, todo: TodoKind | null = null): Judged => ({ group, todo, session: s, request, due: requestDue(request, submittedAt, now) })
    switch (s.status) {
      case 'unassigned':
        if (!a) return waited >= APPLICATION_NUDGE_DAYS ? as('todo', 'application') : as('waiting')
        return as('todo', block ? 'blocked' : 'assign')
      case 'requested': return as('calling')
      case 'confirmed':
        if (isOver(s, now)) return as('todo', 'over')
        if (isFresh(s, request)) return as('fresh')
        return examDeadline(s, row.purchase_tests, today)?.late ? as('todo', 'exam') : as('booked')
      case 'unable': return as('todo', block ? 'blocked' : 'reassign')
      case 'completed':
      case 'cancelled': return as(s.status)
    }
  }

  const rank = (x: Judged) => PICK.indexOf(x.group) * 10 + (x.todo ? TODO_KINDS.indexOf(x.todo) : 0)
  // 같은 순위면 앞으로의 상담은 먼저 오는 것, 끝난 상담은 마지막 것을 고른다
  const tie = (x: Judged) => x.group === 'completed' ? -ms(x.session!.scheduled_at) : x.group === 'cancelled' ? -ms(x.request!.stopped?.at) : x.session!.status === 'confirmed' ? ms(x.session!.scheduled_at) : 0
  return [...row.sessions].sort((x, y) => x.seq - y.seq).map(judge).sort((x, y) => rank(x) - rank(y) || tie(x) - tie(y))
}

// 대표 회차. 상세를 회차 없이 열었을 때도 목록과 같은 회차가 먼저 보이게 함께 쓴다
export const leadSession = (row: Source, now: Date): ListedSession | null => judged(row, now)[0]?.session ?? null

export function boardItem(row: PurchaseRow, now: Date): BoardItem {
  const block = requestBlock(row.applications)
  const waited = waitedDays(row, now)
  const all = judged(row, now)
  const base: Judged = all[0] ?? { group: 'testOnly', todo: null, session: null, request: null, due: null }
  const order = orderTodo(row.naver_product_orders, row.sessions)
  const picked: Judged = order ? { ...base, group: 'todo', todo: order } : base
  return {
    row, block, waited, twin: false, ...picked,
    alsoFresh: picked.group === 'todo' && all.some((x) => x.group === 'fresh'),
    lateSeq: order === 'closed' ? null : all.find((x) => x.session !== picked.session && AWAITING.includes(x.session!.status) && x.due?.late)?.session?.seq ?? null,
  }
}

const ms = (iso: string | null | undefined) => (iso ? Date.parse(iso) : 0)

// 묶음 안의 순서. 작을수록 위에 온다
function sortKey(x: BoardItem): number[] {
  const { row, session: s, request: r } = x
  const submitted = ms(row.applications?.submitted_at ?? row.created_at)
  switch (x.group) {
    case 'todo': return [TODO_KINDS.indexOf(x.todo!), x.todo === 'exam' || x.todo === 'over' ? ms(s?.scheduled_at) : x.todo === 'application' ? ms(row.paid_at ?? row.created_at) : submitted]
    // 연락 기한은 신청한 날로 정해지므로 신청한 순서가 곧 기한 순서다. 기한이 없는 건(다음 회차 등)은 뒤에 요청한 순서로 둔다
    case 'calling': return x.due ? [0, submitted] : [1, ms(r?.requestedAt)]
    case 'fresh': return [-(r?.booked?.id ?? 0)]
    case 'booked': return [ms(s?.scheduled_at)]
    case 'completed': return [-ms(s?.scheduled_at)]
    case 'cancelled': return [-ms(r?.stopped?.at)]
    default: return [-ms(row.paid_at ?? row.created_at)]
  }
}

export type Board = Record<GroupKey, BoardItem[]>

export function board(rows: PurchaseRow[], now: Date): Board {
  const out = Object.fromEntries(GROUPS.map((g) => [g, [] as BoardItem[]])) as Board
  for (const r of rows) { const x = boardItem(r, now); out[x.group].push(x) }
  const live = GROUPS.filter((g) => !FOLDED.includes(g)).flatMap((g) => out[g]).filter((x) => x.row.applications)
  for (const x of live) x.twin = live.some((y) => y !== x && sameClient(x.row.applications!, y.row.applications!))
  for (const g of GROUPS) {
    const keys = new Map(out[g].map((x) => [x, sortKey(x)]))
    out[g].sort((x, y) => { const a = keys.get(x)!, b = keys.get(y)!; return a[0] - b[0] || (a[1] ?? 0) - (b[1] ?? 0) })
  }
  return out
}

export type BoardText = {
  tag: { label: string; tone: 'caution' | 'warm' | 'teal' } | null
  // 가운데 칸: 할 일이나 상황
  main: string
  sub: string | null
  // 오른쪽 칸: 연락 기한이나 상담 일시, 그 아래 센터
  side: string | null
  sideSub: string | null
  late: boolean
}

// 한 줄에 적는 글
export function boardText(x: BoardItem, centerName: (id: string) => string | undefined, now: Date): BoardText {
  const { row, session: s, request: r, due } = x
  const center = s?.center_id ? centerName(s.center_id) ?? t('history.unknownCenter') : null
  const seq = s && row.sessions.length > 1 ? t('session.seq', { n: s.seq }) : null
  const under = (...parts: (string | null)[]) => [seq, ...parts].filter(Boolean).join(' · ') || null
  const when = s?.scheduled_at && (s.status === 'confirmed' || s.status === 'completed') ? sessionSpan(s.scheduled_at, null, now) : null
  const exams = examSummary(row.purchase_tests)
  const examText = exams.total === 0 ? '' : exams.completed === exams.total ? t('todo.testsDone') : t('todo.testsLeft', { total: exams.total, left: exams.total - exams.completed })
  const dueText = due && (due.late ? t('todo.late') : t('todo.due', { date: due.date }))
  const status = s && { label: sessionStatusLabel(s.status), tone: s.status === 'unable' ? 'caution' as const : s.status === 'confirmed' || s.status === 'completed' ? 'teal' as const : 'warm' as const }
  const line = (main: string, o: Partial<BoardText> = {}): BoardText => ({ tag: null, main, sub: null, side: when, sideSub: under(center), late: false, ...o })
  const waiting = { side: dueText, late: !!due?.late }

  switch (x.group) {
    case 'todo': {
      const tag = status
      switch (x.todo!) {
        case 'exam': return line(t('board.exam'), { tag, sub: examText })
        case 'over': return line(t('board.over'), { tag })
        case 'assign': return line(t('board.assign'), { tag, ...waiting, sideSub: under(t('request.noneMain')) })
        case 'reassign': return line(t('request.again'), { tag, ...waiting, sideSub: under(t(r?.stopped?.byCenter ? 'request.declined' : 'request.unable', { center: center! })) })
        case 'blocked': return line(requestBlockText(x.block!), { tag, sideSub: seq })
        case 'application': return line(t('board.application', { n: x.waited }), { tag, sideSub: under(t('request.noApplication')) })
        case 'claim': case 'review': case 'closed': {
          const n = row.naver_product_orders!
          return line(t(`board.${x.todo as 'claim' | 'review' | 'closed'}`), {
            tag: { label: orderStatusText(n.product_order_status, n.claim_status) ?? t('naver.review'), tone: 'caution' },
            sideSub: under(s ? sessionStatusLabel(s.status) : null, center),
          })
        }
      }
      break
    }
    case 'calling': return line(r!.missedCalls ? t('call.count', { n: r!.missedCalls }) : t('request.noCall'), {
      sub: r!.missedAt ? t('board.lastCall', { when: callWhen(r!.missedAt, now) }) : r!.requestedAt && t('request.callingSince', { date: isoDayText(r!.requestedAt) }),
      ...waiting,
    })
    case 'fresh': return line(t(r!.booked!.moved ? 'board.freshMoved' : 'board.fresh'), { tag: status })
    case 'waiting': return line(t('board.waiting'))
    case 'completed': return line(t('request.completed'), { sub: row.sessions.length > 1 ? t('board.progress', { done: row.sessions.filter((y) => y.status === 'completed').length, total: row.sessions.filter((y) => y.status !== 'cancelled').length }) : null })
    case 'cancelled': return line(t('board.cancelled'), { sub: r?.stopped?.reason ?? null })
  }
  return line(examText)
}

export const groupLabel = (g: GroupKey): string => t(`board.group.${g}` as CopyKey)
