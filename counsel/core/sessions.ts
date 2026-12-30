// 상담 진행 바꾸기 규칙. DB 함수 counsel_private._change_session(20261229000001)과 같아야 하고 sessions.test.ts 가 대조한다.
import { t, type CopyKey } from './copy.ko.ts'
import type { SessionStatus } from './purchases.ts'

export const SESSION_ACTIONS = ['confirm', 'reschedule', 'complete', 'unable', 'cancel'] as const
export type SessionAction = (typeof SESSION_ACTIONS)[number]

// 상태마다 할 수 있는 일(센터에 요청하는 일은 따로: rpc_assign_sessions)
export const ACTIONS_BY_STATUS: Record<SessionStatus, readonly SessionAction[]> = {
  unassigned: ['cancel'],
  requested: ['confirm', 'unable', 'cancel'],
  confirmed: ['reschedule', 'complete', 'unable', 'cancel'],
  completed: [],
  unable: ['cancel'],
  cancelled: [],
}

export function allowedActions(status: SessionStatus): readonly SessionAction[] {
  return ACTIONS_BY_STATUS[status] ?? []
}

// 예약 일시를 받아야 하는 일, 사유를 받아야 하는 일
export const NEEDS_SCHEDULE: readonly SessionAction[] = ['confirm', 'reschedule']
export const NEEDS_REASON: readonly SessionAction[] = ['reschedule', 'unable', 'cancel']

// 센터에 말을 남길 수 있는 때. 센터가 고객을 맡고 있는 동안이다(DB 함수 rpc_set_center_note 와 같다)
export const takesCenterNote = (status: SessionStatus) => status === 'requested' || status === 'confirmed'

export function actionLabel(a: SessionAction): string {
  return t(`session.action.${a}` as CopyKey)
}

export const SESSION_METHODS = ['offline', 'online'] as const
export type SessionMethod = (typeof SESSION_METHODS)[number]

export function methodLabel(m: string | null): string | null {
  return m === 'offline' || m === 'online' ? t(`center.mode.${m}` as CopyKey) : null
}

export type SessionActionInput = { action: SessionAction; scheduledAt: string; duration: number; method: SessionMethod | ''; reason: string }
export type SessionActionErrors = Partial<Record<'scheduledAt' | 'duration' | 'reason', CopyKey>>

export function validateSessionAction(v: SessionActionInput): SessionActionErrors {
  const e: SessionActionErrors = {}
  if (NEEDS_SCHEDULE.includes(v.action)) {
    const [h, m] = v.scheduledAt.slice(11).split(':').map(Number)
    // 일시 칸은 연도를 한 자씩 칠 때마다 0002년 같은 값을 준다
    if (!/^20\d\d-/.test(v.scheduledAt)) e.scheduledAt = 'session.error.scheduleRequired'
    else if (h * 60 + m + v.duration > 24 * 60) e.duration = 'session.error.pastMidnight'
  }
  if (NEEDS_REASON.includes(v.action) && !v.reason.trim()) e.reason = 'session.error.reasonRequired'
  if (v.reason.trim().length > 500) e.reason = 'session.error.reasonLength'
  return e
}

// 화면의 datetime-local 값('2026-10-15T17:00')을 한국 시각으로 읽는다
export function kstLocalToIso(local: string): string {
  return `${local}:00+09:00`
}

// 상담 기록 한 줄의 글. 배정·다시 배정·상태 바꾸기·예약 변경을 사람이 읽는 문장으로 만든다
export type SessionEvent = {
  id: number
  session_id: string
  at: string
  actor: string | null
  kind: 'created' | 'imported' | 'assigned' | 'reassigned' | 'status_changed' | 'rescheduled' | 'missed_call' | 'call_undone' | 'center_note'
  from_status: string | null
  to_status: string | null
  from_center: string | null
  to_center: string | null
  from_scheduled_at: string | null
  to_scheduled_at: string | null
  from_duration_min: number | null
  to_duration_min: number | null
  from_method: string | null
  to_method: string | null
  undo_of: number | null
  note: string | null
}

export const SESSION_EVENT_COLUMNS =
  'id, session_id, at, actor, kind, from_status, to_status, from_center, to_center, from_scheduled_at, to_scheduled_at, from_duration_min, to_duration_min, from_method, to_method, undo_of, note'

// 잘못 눌러 되돌린 전화 기록은 되돌린 줄과 함께 뺀다
export function shownEvents<T extends { id: number; undo_of: number | null }>(events: T[]): T[] {
  const undone = new Set(events.map((e) => e.undo_of))
  return events.filter((e) => e.undo_of === null && !undone.has(e.id))
}
