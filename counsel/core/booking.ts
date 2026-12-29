// 센터가 고객과 통화하며 상담 일시를 정할 때 쓰는 규칙. 날짜는 한국 날짜 'YYYY-MM-DD' 글자, 시각은 0시부터 센 분으로 다룬다.
import { bookingWhen, testDueDay } from '../../supabase/functions/_shared/core/counselBooking.ts'
import { formatKstDate, formatKstDateTime } from '../../supabase/functions/_shared/core/time.ts'
import { t } from './copy.ko.ts'
import { addDays } from './dateRange.ts'
import { EXAM_DUE_DAYS } from './purchases.ts'
import type { SessionMethod } from './sessions.ts'

// 상담 한 번의 길이(분). 시간표에서 이미 잡힌 상담이 차지하는 칸을 그릴 때 쓴다
export const SESSION_MINUTES = 60
// 고르는 단위(분). DB 함수 rpc_center_update_session 도 정각과 30분만 받는다
export const SLOT_MINUTES = 30
// 시간표에 그리는 시각. 운영 시간은 글로만 적혀 있어 어느 센터든 고를 수 있게 넓게 잡는다(마지막 칸은 오후 9시 30분)
export const GRID_HOURS = Array.from({ length: 13 }, (_, i) => i + 9)
// 1년 뒤까지만 잡을 수 있다(DB 함수와 같다)
export const MAX_DAYS_AHEAD = 365

const CALL = '연락: '
const WD = ['일', '월', '화', '수', '목', '금', '토']
const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay()

export const kstToday = (now: Date) => formatKstDate(now.toISOString())

// 그 날이 든 주의 월요일
export const mondayOf = (day: string) => addDays(day, -((weekday(day) + 6) % 7))
export const weekOf = (monday: string) => Array.from({ length: 7 }, (_, i) => addDays(monday, i))
// 처음 보여 주는 주: 내일이 든 주
export const firstWeek = (now: Date) => mondayOf(addDays(kstToday(now), 1))

const p2 = (n: number) => String(n).padStart(2, '0')
export const slotIso = (day: string, minutes: number) => `${day}T${p2(Math.floor(minutes / 60))}:${p2(minutes % 60)}:00+09:00`

// 저장된 일시를 시간표 자리(날짜와 분)로 바꾼다
export function slotOf(iso: string): { day: string; minutes: number } {
  const [day, time] = formatKstDateTime(iso).split(' ')
  const [h, m] = time.split(':').map(Number)
  return { day, minutes: h * 60 + m }
}

export function canPick(day: string, minutes: number, now: Date): boolean {
  return Date.parse(slotIso(day, minutes)) > now.getTime() && day <= addDays(kstToday(now), MAX_DAYS_AHEAD - 1)
}

const halfDay = (h: number) => `${h < 12 ? '오전' : '오후'} ${h % 12 === 0 ? 12 : h % 12}시`
export const hourText = halfDay
export const minutesText = (minutes: number) => `${halfDay(Math.floor(minutes / 60))}${minutes % 60 ? ` ${minutes % 60}분` : ''}`
// '12월 29일(화)'
export const dayText = (day: string) => `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일(${WD[weekday(day)]})`
// 신청서의 생년월일은 글자라 날짜 모양일 때만 '1994년 3월 11일'로 바꾸고, 아니면 적힌 그대로 둔다
export function birthText(birth: string | null): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birth?.trim() ?? '')
  return m ? `${m[1]}년 ${Number(m[2])}월 ${Number(m[3])}일` : birth
}
export const isoDayText = (iso: string) => dayText(formatKstDate(iso))
export const weekdayText = (day: string) => WD[weekday(day)]
// '1월 4일~10일', 달이 바뀌면 '12월 28일~1월 3일'
export function weekText(monday: string): string {
  const sunday = addDays(monday, 6)
  const [m1, d1, m2, d2] = [monday.slice(5, 7), monday.slice(8, 10), sunday.slice(5, 7), sunday.slice(8, 10)].map(Number)
  return m1 === m2 ? `${m1}월 ${d1}일~${d2}일` : `${m1}월 ${d1}일~${m2}월 ${d2}일`
}
export { bookingWhen }

// 신청서에 적힌 상담 방식에서 처음 고를 값을 정한다. 둘 다 되거나 알 수 없으면 비워 두고 센터가 고른다
export function methodFromPreference(text: string | null): SessionMethod | '' {
  if (!text) return ''
  const online = /비대면|화상|전화|온라인/.test(text)
  const offline = /대면|방문/.test(text.replace(/비대면/g, ''))
  return online === offline ? '' : online ? 'online' : 'offline'
}

// 신청서에 적힌 상담 방식. 둘 다 된다는 답은 무엇이 상관없는지 드러나게 풀어 쓴다
export const preferredMethodText = (text: string | null): string | null => (/^상관\s?없음$/.test(text?.trim() ?? '') ? t('booking.anyMethod') : text)

// 서랍 신청서는 가능한 때를 '평일 저녁 / 1월 6일부터 / 상관없음 / 연락: 평일 저녁' 한 줄로 넘긴다(core/counselForm.ts 의 summarizeAvailability).
// 상담 방식은 따로 보이므로 빼고, 전화하기 편한 때는 떼어 낸다
export function splitSchedule(text: string | null, method: string | null): { available: string | null; call: string | null } {
  const [first = '', ...rest] = (text ?? '').split(' / ')
  const call = rest.find((x) => x.startsWith(CALL))?.slice(CALL.length) ?? null
  return {
    available: [first, ...rest.filter((x) => !x.startsWith(CALL) && x !== method)].filter(Boolean).join(', ') || null,
    call: call === '상관없음' ? t('booking.anyTime') : call,
  }
}

// 고객에게 말할 검사 마감일(상담 3일 전). 이미 지났으면 null
export function testDue(iso: string, now: Date): string | null {
  return addDays(formatKstDate(iso), -EXAM_DUE_DAYS) < kstToday(now) ? null : testDueDay(iso)
}

// 고객이 날짜를 바꿀 수 있는 마지막 때(상담 전날 오후 4시). 이미 지났으면 null
export function changeUntil(iso: string, now: Date): string | null {
  const at = slotIso(addDays(formatKstDate(iso), -1), 16 * 60)
  return Date.parse(at) <= now.getTime() ? null : bookingWhen(at)
}

// 시간표에 그릴 이미 잡힌 상담. 같은 시간에 둘 이상이면 칸을 나눠 나란히 놓는다(lane 번째, 모두 lanes 칸)
export type BusyBlock = { id: string; name: string; day: string; minutes: number; lane: number; lanes: number }

export function busyBlocks(list: { id: string; name: string; scheduledAt: string }[], days: string[]): BusyBlock[] {
  const blocks = list.map((x) => ({ id: x.id, name: x.name, ...slotOf(x.scheduledAt), lane: 0, lanes: 1 }))
    .filter((b) => days.includes(b.day))
    .sort((a, b) => (a.day === b.day ? a.minutes - b.minutes : a.day < b.day ? -1 : 1))
  let group: BusyBlock[] = []
  for (const b of blocks) {
    const last = group.at(-1)
    if (!last || last.day !== b.day || group.every((x) => x.minutes + SESSION_MINUTES <= b.minutes)) group = []
    const used = group.filter((x) => x.minutes + SESSION_MINUTES > b.minutes).map((x) => x.lane)
    while (used.includes(b.lane)) b.lane++
    group.push(b)
    const lanes = Math.max(...group.map((x) => x.lane)) + 1
    for (const x of group) x.lanes = lanes
  }
  return blocks
}

// 평소 시각 밖에 잡힌 상담이 있으면 시작부터 끝까지 다 보이게 시간표를 늘린다
export function gridHours(blocks: { minutes: number }[]): number[] {
  const from = Math.min(GRID_HOURS[0], ...blocks.map((b) => Math.floor(b.minutes / 60)))
  const to = Math.min(23, Math.max(GRID_HOURS[GRID_HOURS.length - 1], ...blocks.map((b) => Math.floor((b.minutes + SESSION_MINUTES - 1) / 60))))
  return Array.from({ length: to - from + 1 }, (_, i) => from + i)
}

export const overlaps = (blocks: BusyBlock[], day: string, minutes: number): BusyBlock | undefined =>
  blocks.find((b) => b.day === day && b.minutes < minutes + SLOT_MINUTES && minutes < b.minutes + SESSION_MINUTES)
