// 센터에 보낸 예약 요청이 지금 어떻게 되고 있는지. 인싸이트 화면은 상담 기록(session_events)을 읽어 여기서 계산하고,
// 센터 화면은 같은 규칙의 DB 함수(_center_request_event, _center_note, _missed_calls, _first_contact)가 계산해 보낸다. tests/centerAccount.test.ts 가 두 답을 견준다
import { DEFAULT_DURATION, callWhen, contactBy, isoDayText, preferredMethodText, splitSchedule, testDue } from './booking.ts'
import { REGIONS, type Center } from './centers.ts'
import { t, type CopyKey } from './copy.ko.ts'
import { examSummary } from './exams.ts'
import type { SessionStatus, SessionSummary } from './purchases.ts'
import { shownEvents, type SessionEvent } from './sessions.ts'

export type RequestSession = { id: string; seq: number; status: SessionStatus; center_id: string | null; scheduled_at: string | null; duration_min: number | null }
// by_center: 그 센터 계정이 남긴 기록인지(인싸이트가 대신 확정하거나 상담 불가로 바꾼 것과 가른다)
export type RequestEvent = Pick<SessionEvent, 'id' | 'session_id' | 'at' | 'kind' | 'to_status' | 'to_center' | 'undo_of' | 'note'> & { by_center: boolean }

export type RequestState = {
  requestedAt: string | null
  // 센터에 남긴 말. 다시 남기면 새 말로 바뀐다
  note: string | null
  missedCalls: number
  missedAt: string | null
  // 고객에게 처음 연락하는 건인지. 연락 기한은 이때만 있다
  firstContact: boolean
  // 일정을 확정했거나 마지막으로 바꾼 기록
  booked: { id: number; at: string; byCenter: boolean; moved: boolean } | null
  // 상담 불가나 취소로 멈춘 때와 이유
  stopped: { at: string; reason: string | null; byCenter: boolean } | null
}

export function requestState(s: RequestSession, all: RequestEvent[]): RequestState {
  const events = all.filter((e) => e.session_id === s.id).sort((a, b) => a.id - b.id)
  const sent = events.findLast((e) => (e.kind === 'assigned' || e.kind === 'reassigned') && e.to_center === s.center_id)
  const since = sent ? shownEvents(events).filter((e) => e.id >= sent.id) : []
  const missed = since.filter((e) => e.kind === 'missed_call')
  const booked = s.status === 'confirmed' || s.status === 'completed' ? events.findLast((e) => e.kind === 'rescheduled' || (e.kind === 'status_changed' && e.to_status === 'confirmed')) : undefined
  const stopped = s.status === 'unable' || s.status === 'cancelled' ? events.findLast((e) => e.to_status === s.status) : undefined
  return {
    requestedAt: sent?.at ?? null,
    note: since.findLast((e) => e.id === sent?.id || e.kind === 'center_note')?.note ?? null,
    missedCalls: missed.length,
    missedAt: missed.at(-1)?.at ?? null,
    firstContact: s.seq === 1 && !events.some((e) => e.to_status === 'confirmed'),
    booked: booked ? { id: booked.id, at: booked.at, byCenter: booked.by_center, moved: booked.kind === 'rescheduled' } : null,
    stopped: stopped ? { at: stopped.at, reason: stopped.note, byCenter: stopped.by_center } : null,
  }
}

// 고객에게 연락하기로 한 마지막 날. 신청한 날을 모르면(신청서가 없으면) 없다
export const requestDue = (r: RequestState, submittedAt: string | null, now: Date) =>
  submittedAt ? contactBy({ first_contact: r.firstContact, submitted_at: submittedAt }, now) : null

// '1번 전화했는데 안 받으셨어요. 오늘 오후 3시' / '아직 전화한 기록이 없어요'
export const callsText = (r: Pick<RequestState, 'missedCalls' | 'missedAt'>, now: Date): string =>
  r.missedCalls && r.missedAt ? `${t('call.count', { n: r.missedCalls })}. ${callWhen(r.missedAt, now)}` : t('request.noCall')

// 상담 시간이 끝나 상담 완료를 눌러야 하는 건. 길이를 남기지 않던 때의 예약은 한 시간으로 본다
export const isOver = (s: Pick<RequestSession, 'status' | 'scheduled_at' | 'duration_min'>, now: Date): boolean =>
  s.status === 'confirmed' && !!s.scheduled_at && Date.parse(s.scheduled_at) + (s.duration_min ?? DEFAULT_DURATION) * 60_000 <= now.getTime()

// 센터가 확정하거나 바꾼 일정을 아직 아무도 열어 보지 않은 건. seen 은 열어 본 마지막 확정·변경 기록의 번호
export const isFresh = (s: Pick<RequestSession, 'status'> & { seen: number | null }, r: Pick<RequestState, 'booked'>): boolean =>
  s.status === 'confirmed' && !!r.booked?.byCenter && r.booked.id > (s.seen ?? 0)

// 진행 다섯 단계. 끝난 것은 done, 지금 할 것은 now, 나머지는 todo. 검사는 예약보다 먼저 마칠 수 있어 순서를 따지지 않는다
export const STEPS = ['application', 'request', 'confirm', 'exam', 'session'] as const
export type Step = { key: (typeof STEPS)[number]; state: 'done' | 'now' | 'todo'; note: string }

export function bookingSteps(x: {
  session: RequestSession; request: RequestState; submittedAt: string | null; tests: { exam_status: string; exam_completed_at: string | null }[]
}, now: Date): Step[] {
  const { session: s, request: r } = x
  const sent = s.status === 'requested' || s.status === 'confirmed' || s.status === 'completed'
  const booked = s.status === 'confirmed' || s.status === 'completed'
  const exams = examSummary(x.tests)
  const examDone = exams.total > 0 && exams.completed === exams.total
  const examAt = x.tests.map((e) => e.exam_completed_at).filter((v): v is string => !!v).sort().at(-1)
  const due = s.status === 'confirmed' && s.scheduled_at ? testDue(s.scheduled_at, now) : null
  const left = t('todo.testsLeft', { total: exams.total, left: exams.total - exams.completed })
  const day = (iso: string | null | undefined) => (iso ? isoDayText(iso) : '')
  const done: Record<Step['key'], boolean> = { application: !!x.submittedAt, request: sent, confirm: booked, exam: examDone, session: s.status === 'completed' }
  const notes: Record<Step['key'], string> = {
    application: x.submittedAt ? day(x.submittedAt) : t('step.applicationNone'),
    request: sent ? day(r.requestedAt) : s.status === 'unable' ? t('step.requestAgain') : '',
    confirm: booked ? day(r.booked?.at) : s.status === 'requested' ? t('step.calling') : '',
    exam: exams.total === 0 ? '' : examDone ? day(examAt) : due ? t('step.examDue', { date: due }) : left,
    session: booked && s.scheduled_at ? day(s.scheduled_at) : '',
  }
  // 앞 단계가 비어 있어도(신청서 없이 등록한 지난 건) 이미 지난 단계를 지금 할 일로 세우지 않는다
  const last = STEPS.findLastIndex((k) => k !== 'exam' && done[k])
  const current = s.status === 'cancelled' ? undefined : STEPS.find((k, i) => i > last && !done[k] && (k !== 'exam' || exams.total > 0))
  return STEPS.map((key) => ({ key, state: done[key] ? 'done' : key === current ? 'now' : 'todo', note: notes[key] }))
}

// 고객이 사는 곳과 센터가 얼마나 가까운지: 2 같은 구·시, 1 같은 시·도, 0 멀거나 알 수 없음. 신청서의 사는 곳은 '서울 강남구', '경기도 수원시'처럼 자유롭게 적힌다
const LONG: Record<string, string> = { 충청북도: '충북', 충청남도: '충남', 전라북도: '전북', 전북특별자치도: '전북', 전라남도: '전남', 경상북도: '경북', 경상남도: '경남' }
export function nearness(residence: string | null, c: Pick<Center, 'location_sido' | 'location_sigungu'>): 0 | 1 | 2 {
  const text = Object.entries(LONG).reduce((s, [long, short]) => s.replace(long, short), residence?.trim() ?? '')
  const sido = REGIONS.find((r) => text.startsWith(r))
  if (!sido || sido !== c.location_sido) return 0
  const rest = text.slice(sido.length)
  return c.location_sigungu && new RegExp(`(^|[\\s시도])${c.location_sigungu}`).test(rest) ? 2 : 1
}

// 요청할 센터를 보이는 순서: 가까운 곳, 그다음 진행 중인 상담이 적은 곳
export function byNearness<T extends Pick<Center, 'name' | 'location_sido' | 'location_sigungu' | 'open_count'>>(centers: T[], residence: string | null): T[] {
  return [...centers].sort((a, b) => nearness(residence, b) - nearness(residence, a) || (a.open_count ?? 0) - (b.open_count ?? 0) || a.name.localeCompare(b.name, 'ko'))
}

// 고객이 원하는 때 한 줄: '1월 6일(수), 평일 저녁, 토요일 오전, 대면'
export function wishText(a: { preferred_schedule: string | null; preferred_method: string | null }, seq: number): string | null {
  const { available, wish } = splitSchedule(a.preferred_schedule, a.preferred_method, seq)
  return [wish, available === '상관없음' ? t('booking.anyTime') : available, preferredMethodText(a.preferred_method)].filter(Boolean).join(', ') || null
}

// 요청하기 전에 알려 주는, 센터가 보게 되는 내용. columns 는 센터에 보내는 칸(rpc_center_session)이고 tests/centerAccount.test.ts 가 빠진 칸이 없는지 본다
type Sees = { key: CopyKey; columns: string[] }
export const CENTER_SEES: Sees[] = [
  { key: 'request.sees.contact', columns: ['client_name', 'client_phone', 'client_birth'] },
  { key: 'request.sees.guardian', columns: ['guardian_name', 'guardian_phone'] },
  { key: 'request.sees.call', columns: ['preferred_schedule'] },
  { key: 'request.sees.wish', columns: ['preferred_schedule', 'preferred_method', 'availability'] },
]
export const CENTER_SEES_LATER: Sees[] = [
  { key: 'request.sees.reason', columns: ['reason', 'counsel_field'] },
  { key: 'request.sees.together', columns: ['together'] },
  { key: 'request.sees.expectation', columns: ['expectation'] },
  { key: 'request.sees.tests', columns: ['tests'] },
]
// 보호자는 신청서에 있을 때만, 희망 상담일은 첫 상담일 때만 보인다
export const centerSees = (x: { seq: number; guardian: boolean }): string[] =>
  CENTER_SEES.filter((r) => x.guardian || r.key !== 'request.sees.guardian').map((r) => t(r.key === 'request.sees.wish' && x.seq > 1 ? 'request.sees.free' : r.key))

// 두레이나 문자로 센터에 알릴 글. 고객 이름은 넣지 않는다
export const noticeText = (due: { date: string; late: boolean } | null, url: string): string =>
  `${t('request.notice')} ${due && !due.late ? t('request.noticeDue', { date: due.date }) : t('request.noticeSoon')} ${url}`

export const stepLabel = (k: Step['key']): string => t(`step.${k}` as CopyKey)

// 상세를 열 때 먼저 보일 회차: 다시 요청해야 하는 것, 상담 시간이 끝난 것, 아직 끝나지 않은 첫 회차, 마지막에 마친 회차, 모두 취소했으면 첫 회차
export function focusSession<T extends SessionSummary>(sessions: T[], now: Date): T | null {
  const list = [...sessions].sort((a, b) => a.seq - b.seq)
  return list.find((s) => s.status === 'unable') ?? list.find((s) => isOver(s, now))
    ?? list.find((s) => s.status !== 'completed' && s.status !== 'cancelled')
    ?? list.findLast((s) => s.status === 'completed') ?? list[0] ?? null
}
