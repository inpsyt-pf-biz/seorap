// 상담 예약 상태 (11-04, 시나리오 §5-1). 검사는 신청서 제출이 아니라 센터의 예약 확정 뒤에 열린다.
// 서랍 서버가 상담 어드민의 회차 줄(rpc_seorap_counsel_status)을 받아 이 규칙으로 판정하고, 서랍 화면이 문구를 만든다.
import { dayLabel } from './counselForm.ts'
import { addDays, formatKstDate } from './time.ts'

export type CounselSessionRow = {
  purchase_id: string
  seq: number
  status: string
  scheduled_at: string | null
  center_name: string | null
  // 예약이 잡힌 회차에만 온다
  duration_min?: number | null
  method?: string | null
  center_address?: string | null
  center_phone?: string | null
  // 아직 잡히지 않은 회차에만 온다. 신청서에 적은 가능한 때 한 줄(counselForm.summarizeAvailability)
  preferred_schedule?: string | null
}
export type BookingState = 'waiting' | 'confirmed' | 'completed'
export type Booking = {
  state: BookingState
  scheduledAt: string | null
  durationMin: number | null
  method: 'online' | 'offline' | null
  centerName: string | null
  address: string | null
  phone: string | null
  // 기다리는 동안 보일, 신청서에 적은 가능한 때
  schedule: string | null
}

export const WAITING: Booking = { state: 'waiting', scheduledAt: null, durationMin: null, method: null, centerName: null, address: null, phone: null, schedule: null }
const booked = (state: BookingState, r: CounselSessionRow): Booking => ({
  ...WAITING, state, scheduledAt: r.scheduled_at, durationMin: r.duration_min ?? null,
  method: r.method === 'online' || r.method === 'offline' ? r.method : null,
  centerName: r.center_name, address: r.center_address ?? null, phone: r.center_phone ?? null,
})
const time = (iso: string | null) => (iso ? Date.parse(iso) : Number.POSITIVE_INFINITY)

// 확정된 회차가 있으면 확정(가장 이른 일시), 남은 회차 없이 마쳤으면 완료(마지막 회차), 그 밖(배정 전·요청·불가·취소)은 대기.
// 센터 배정(예약 요청)만으로는 고객에게 센터 이름을 보이지 않는다. 센터가 아직 연락하지 않았을 수 있다
export function bookingOf(rows: CounselSessionRow[]): Booking {
  const confirmed = rows.filter((r) => r.status === 'confirmed').sort((a, b) => time(a.scheduled_at) - time(b.scheduled_at))
  if (confirmed.length) return booked('confirmed', confirmed[0])
  const completed = rows.filter((r) => r.status === 'completed').sort((a, b) => b.seq - a.seq)
  if (completed.length && !rows.some((r) => ['unassigned', 'requested'].includes(r.status))) return booked('completed', completed[0])
  return { ...WAITING, schedule: rows.find((r) => r.preferred_schedule)?.preferred_schedule ?? null }
}

// 한 번이라도 예약이 잡혔으면 검사를 연다. 첫 상담을 마치고 다음 회차를 기다리는 때도 마찬가지다
export const opensTests = (rows: CounselSessionRow[]) => rows.some((r) => r.status === 'confirmed' || r.status === 'completed')

const KST_MS = 9 * 60 * 60 * 1000
const DAYS = ['일', '월', '화', '수', '목', '금', '토']
function kst(iso: string) {
  const k = new Date(Date.parse(iso) + KST_MS)
  return { m: k.getUTCMonth() + 1, d: k.getUTCDate(), w: k.getUTCDay(), h: k.getUTCHours(), mi: k.getUTCMinutes(), date: k }
}
const dayText = (x: { m: number; d: number; w: number }) => `${x.m}월 ${x.d}일(${DAYS[x.w]})`

// "11월 26일(목) 오후 2시", 분이 있으면 "오후 2시 30분"
export function bookingWhen(iso: string): string {
  const x = kst(iso)
  const half = x.h < 12 ? '오전' : '오후'
  const h12 = x.h % 12 === 0 ? 12 : x.h % 12
  return `${dayText(x)} ${half} ${h12}시${x.mi ? ` ${x.mi}분` : ''}`
}

// 30 → '30분', 90 → '1시간 30분'
export const durationText = (min: number) => [min >= 60 && `${Math.floor(min / 60)}시간`, min % 60 && `${min % 60}분`].filter(Boolean).join(' ')

// 검사 완료 권장일: 상담일(한국 날짜) 3일 전. 상담사가 결과를 보고 해석을 준비할 시간 (시나리오 목표 D-3)
const dueDay = (iso: string) => addDays(formatKstDate(iso), -3)
export const testDueDay = (iso: string): string => dayLabel(dueDay(iso))
// 이미 지났으면 null
export const testDue = (iso: string, now: Date): string | null =>
  dueDay(iso) < formatKstDate(now.toISOString()) ? null : testDueDay(iso)

// 고객이 날짜를 바꿀 수 있는 마지막 때(상담 전날 오후 4시). 이미 지났으면 null
export function changeUntil(iso: string, now: Date): string | null {
  const at = `${addDays(formatKstDate(iso), -1)}T16:00:00+09:00`
  return Date.parse(at) <= now.getTime() ? null : bookingWhen(at)
}
