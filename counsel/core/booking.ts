// 센터가 고객과 통화하며 상담 일시를 정할 때 쓰는 규칙. 날짜는 한국 날짜 'YYYY-MM-DD' 글자, 시각은 0시부터 센 분으로 다룬다.
import { bookingWhen, testDueDay } from '../../supabase/functions/_shared/core/counselBooking.ts'
import type { LedgerAvailability } from '../../supabase/functions/_shared/core/counselForm.ts'
import { formatKstDate, formatKstDateTime } from '../../supabase/functions/_shared/core/time.ts'
import { contactDue } from '../../supabase/functions/_shared/core/workdays.ts'
import { t } from './copy.ko.ts'
import { addDays } from './dateRange.ts'
import { parseSlot } from './forms.ts'
import { EXAM_DUE_DAYS } from './purchases.ts'
import { methodLabel, type SessionMethod } from './sessions.ts'

// 고르는 단위(분). 시작은 정각과 30분만(DB 함수 rpc_center_update_session), 길이는 30분 단위로 8시간까지(_change_session)
export const SLOT_MINUTES = 30
export const MAX_DURATION = 480
// 처음 칠해지는 길이와, 한 번에 누를 수 있게 단추로 두는 길이. 더 길면 시간표에서 끌어 고른다
export const DEFAULT_DURATION = 60
export const QUICK_DURATIONS = [30, 60, 90, 120]
export const DURATIONS = Array.from({ length: MAX_DURATION / SLOT_MINUTES }, (_, i) => (i + 1) * SLOT_MINUTES)
const DAY_END = 24 * 60
// 그 시각에 시작해 고를 수 있는 가장 긴 길이. 자정은 넘기지 않는다
export const maxDuration = (minutes: number) => Math.min(MAX_DURATION, DAY_END - minutes)
// 시간표에 그리는 시각. 운영 시간은 글로만 적혀 있어 어느 센터든 고를 수 있게 넓게 잡는다(마지막 칸은 오후 9시 30분)
export const GRID_HOURS = Array.from({ length: 13 }, (_, i) => i + 9)
// 1년 뒤까지만 잡을 수 있다(DB 함수와 같다)
export const MAX_DAYS_AHEAD = 365

const CALL = '연락: '
const WISH = '희망일: '
const WD = ['일', '월', '화', '수', '목', '금', '토']
const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay()

export const kstToday = (now: Date) => formatKstDate(now.toISOString())

// 그 날이 든 주의 월요일
export const mondayOf = (day: string) => addDays(day, -((weekday(day) + 6) % 7))
export const weekOf = (monday: string) => Array.from({ length: 7 }, (_, i) => addDays(monday, i))
// 처음 보여 주는 주: 고객이 희망한 날이 든 주. 희망한 날이 없거나 지났으면 내일이 든 주
export function firstWeek(now: Date, wish: string | null = null): string {
  const tomorrow = addDays(kstToday(now), 1)
  return mondayOf(wish && wish > tomorrow && wish <= addDays(tomorrow, MAX_DAYS_AHEAD - 2) ? wish : tomorrow)
}

const p2 = (n: number) => String(n).padStart(2, '0')
export const slotIso = (day: string, minutes: number) => `${day}T${p2(Math.floor(minutes / 60))}:${p2(minutes % 60)}:00+09:00`

// 시간표 자리: 날짜와, 0시부터 센 분
export type Slot = { day: string; minutes: number }
export function slotOf(iso: string): Slot {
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

// 30 → '30분', 90 → '1시간 30분'
export const durationText = (min: number) => [min >= 60 && `${Math.floor(min / 60)}시간`, min % 60 && `${min % 60}분`].filter(Boolean).join(' ')
// '오후 7시~9시', 낮 12시를 넘기면 '오전 11시~오후 1시'
export function rangeText(minutes: number, duration: number): string {
  const end = minutes + duration
  const to = end === DAY_END ? '자정' : minutesText(end)
  return `${minutesText(minutes)}~${(minutes < DAY_END / 2) === (end < DAY_END / 2) ? to.replace(/^오[전후] /, '') : to}`
}
// 전화한 때. 오늘이면 '오늘 오후 12시 20분'
export function callWhen(iso: string, now: Date): string {
  const text = bookingWhen(iso)
  return kstToday(new Date(iso)) === kstToday(now) ? t('call.today', { time: text.slice(text.indexOf(' ', text.indexOf(')')) + 1) }) : text
}
// '1월 6일(수) 오후 7시~9시'. 길이를 남기지 않던 때의 기록은 시작 시각만. 반년 넘게 떨어진 날은 어느 해인지도 적는다
export function sessionSpan(iso: string, duration: number | null, now = new Date()): string {
  const { day, minutes } = slotOf(iso)
  const year = Math.abs(Date.parse(iso) - now.getTime()) > 183 * 86_400_000 ? `${day.slice(0, 4)}년 ` : ''
  return `${year}${dayText(day)} ${duration ? rangeText(minutes, duration) : minutesText(minutes)}`
}
// '1월 6일(수) 오후 7시~9시 (2시간)'
export const sessionWhen = (iso: string, duration: number | null, now = new Date()): string =>
  sessionSpan(iso, duration, now) + (duration ? ` (${durationText(duration)})` : '')
// '1월 6일(수) 오후 7시~9시 (2시간), 비대면'. 정해지지 않은 것은 뺀다
export const visitText = (iso: string | null, duration: number | null, method: string | null): string =>
  [iso && sessionWhen(iso, duration), methodLabel(method)].filter(Boolean).join(', ')
// 좁은 화면에서 날짜와 시각, 길이 사이에서만 줄이 바뀌게 나머지 빈칸을 붙인다
export const tidyWhen = (text: string) => text.replace(/(?<![),]) (?!\()/g, '\u00a0')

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
// 상담 방식은 따로 보이므로 빼고, 전화하기 편한 때와 희망 상담일은 떼어 낸다
// 희망 상담일은 신청할 때 첫 상담으로 고른 날이라, 다음 회차(seq 2부터)에는 보이지 않는다
export function splitSchedule(text: string | null, method: string | null, seq: number): { available: string | null; call: string | null; wish: string | null } {
  const [first = '', ...rest] = (text ?? '').split(' / ')
  const take = (mark: string) => rest.find((x) => x.startsWith(mark))?.slice(mark.length) ?? null
  const call = take(CALL)
  return {
    available: [first, ...rest.filter((x) => !x.startsWith(CALL) && !x.startsWith(WISH) && x !== method)].filter(Boolean).join(', ') || null,
    call: call === '상관없음' ? t('booking.anyTime') : call,
    wish: seq === 1 ? take(WISH) : null,
  }
}

// 고객이 가능하다고 한 때를 시간표에 칠할 수 있게 요일(0 일요일)과 분으로 바꾼 것. since 가 있으면 그날부터 가능하다
export type FreeTime = { since: string | null; spans: { weekday: number; from: number; to: number }[] }

// '평일', '주말', '토요일', '월·수·금', '월~금' → 요일 번호. 알 수 없는 말이면 null
const DAY_WORDS: Record<string, number[]> = { 평일: [1, 2, 3, 4, 5], 주중: [1, 2, 3, 4, 5], 주말: [6, 0], 매일: [1, 2, 3, 4, 5, 6, 0] }
export function weekdaysOf(label: string): number[] | null {
  const out = new Set<number>()
  for (const part of label.replace(/요일|\s/g, '').split(/[·,/]/)) {
    const range = /^([일월화수목금토])[~∼～-]([일월화수목금토])$/.exec(part)
    const from = range ? WD.indexOf(range[1]) : 0
    const days = DAY_WORDS[part]
      ?? (range ? Array.from({ length: ((WD.indexOf(range[2]) - from + 7) % 7) + 1 }, (_, i) => (from + i) % 7)
        : /^[일월화수목금토]+$/.test(part) ? [...part].map((x) => WD.indexOf(x)) : null)
    if (!days) return null
    for (const d of days) out.add(d)
  }
  return [...out]
}

// '18~21시', '오후 6시~9시', '9:30~12:00' → 분. 오전·오후가 없으면 이름('저녁 6~9시')이나 12시를 넘는 끝 시각('9~18시')으로 안다.
// '낮 1~5시', '낮 1시~오후 5시'처럼 그래도 알 수 없으면 null
const TIME = /^(오전|오후)?(\d{1,2})(?::(\d{2})|시(?:(\d{1,2})분|(반))?)?$/
export function hoursOf(slot: string, hours: string): { from: number; to: number } | null {
  // 예전에 첫 낱말만 이름으로 나눠 둔 배지('늦은' / '저녁 20~22시')도 읽는다
  const x = parseSlot(`${slot} ${hours}`)
  const [a, b, ...more] = x.hours.replace(/\s/g, '').split(/[~∼～-]/).map((x) => TIME.exec(x))
  if (!a || !b || more.length) return null
  const minute = (m: RegExpExecArray) => Number(m[2]) * 60 + (m[5] ? 30 : Number(m[3] ?? m[4] ?? 0))
  const HALF = 12 * 60
  const read = (m: RegExpExecArray, half: string | undefined) => (half && minute(m) < 13 * 60 ? (minute(m) % HALF) + (half === '오후' ? HALF : 0) : minute(m))
  const half = a[1] ?? (/오후|저녁|밤/.test(x.label) ? '오후' : /오전|아침|새벽|종일/.test(x.label) ? '오전' : undefined)
  // 시작을 오후로 봐도 말이 되면 오전이라고 단정하지 않는다
  if (!half && (b[1] === '오후' ? minute(a) + HALF < read(b, '오후') : !b[1] && minute(b) <= HALF)) return null
  const from = read(a, half)
  // 끝나는 시각은 시작보다 뒤에 온다: '오전 9~12시'의 12시는 낮 12시, '저녁 6~12시'의 12시는 자정
  let to = read(b, b[1] ?? half)
  while (to <= from && to < 24 * 60) to += HALF
  return from < to && to <= 24 * 60 ? { from, to } : null
}

// 신청서의 요일과 시간대는 어드민에서 고칠 수 있는 글이다. 하나라도 읽을 수 없으면 일부만 칠하지 않고 null (화면은 글만 보인다)
export function freeTime(a: LedgerAvailability | null): FreeTime | null {
  const spans: FreeTime['spans'] = []
  for (const c of a?.cells ?? []) {
    const days = weekdaysOf(c.day)
    const hours = hoursOf(c.slot, c.hours)
    if (!days || !hours) return null
    spans.push(...days.map((weekday) => ({ weekday, ...hours })))
  }
  return spans.length ? { since: a?.start_date ?? null, spans } : null
}

export const isFree = (f: FreeTime, day: string, minutes: number): boolean =>
  (!f.since || day >= f.since) && f.spans.some((x) => x.weekday === weekday(day) && x.from <= minutes && minutes + SLOT_MINUTES <= x.to)

// 가능하다고 한 때가 이어서 몇 시까지인지. '오후 12~18시'와 '저녁 18~21시'를 함께 골랐으면 21시까지로 본다
export function freeUntil(f: FreeTime, day: string, minutes: number): number {
  const spans = f.spans.filter((x) => x.weekday === weekday(day))
  let end = minutes
  for (let next = end; ; end = next) {
    next = Math.max(end, ...spans.filter((x) => x.from <= end && end < x.to).map((x) => x.to))
    if (next === end) return end
  }
}

// 고른 시간이 고객의 답과 맞는지 한 줄로. 가능한 때를 모르면 null
export function fitText(f: FreeTime | null, wish: string | null, day: string, minutes: number, duration: number): string | null {
  if (!f) return null
  const free = isFree(f, day, minutes)
  const long = free && minutes + duration > freeUntil(f, day, minutes)
  return day === wish
    ? t(long ? 'booking.fitWishLong' : free ? 'booking.fitWish' : 'booking.fitWishOnly')
    : t(long ? 'booking.fitLong' : free ? 'booking.fitFree' : 'booking.fitOff')
}

export type Booked = { id: string; name: string; scheduledAt: string; duration: number }

// 확정하기 전에 한 번 더 물어볼 것: 겹치는 상담, 모자란 검사 기간, 고객의 답과 다르거나 그보다 늦게 끝나는 시간. 알리기만 하고 막지 않는다
export function bookingWarnings(x: { at: string; duration: number; free: FreeTime | null; booked: Booked[]; testsPending: boolean }, now: Date): string[] {
  const { day, minutes } = slotOf(x.at)
  const from = Date.parse(x.at)
  const clash = x.booked.filter((b) => Date.parse(b.scheduledAt) < from + x.duration * 60_000 && from < Date.parse(b.scheduledAt) + b.duration * 60_000)
    .map((b) => {
      const s = slotOf(b.scheduledAt)
      return s.minutes === minutes ? t('booking.warnBusy', { name: b.name }) : t('booking.warnNear', { time: rangeText(s.minutes, b.duration), name: b.name })
    })
  const until = x.free && isFree(x.free, day, minutes) ? freeUntil(x.free, day, minutes) : null
  return [
    ...clash,
    ...(x.testsPending && !testDue(x.at, now) ? [t('booking.warnTests', { n: EXAM_DUE_DAYS })] : []),
    ...(x.free && until === null ? [t(clash.length ? 'booking.warnOffToo' : 'booking.warnOff')] : []),
    ...(until !== null && minutes + x.duration > until ? [t('booking.warnLong', { time: minutesText(until) })] : []),
  ]
}

// 고객에게 연락하기로 한 마지막 날. 처음 연락하는 건에만 있다(다음 회차나 한 번 확정했다가 다시 배정한 건은 신청하고 한참 뒤에 요청할 수 있다)
export function contactBy(s: { first_contact: boolean; submitted_at: string }, now: Date): { date: string; late: boolean } | null {
  const due = s.first_contact ? contactDue(s.submitted_at) : null
  return due ? { date: dayText(due), late: due < kstToday(now) } : null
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

// 시간표에 그릴 이미 잡힌 상담. 같은 시간에 둘 이상이면 한 묶음(group)으로 보고 칸을 나눠 나란히 놓는다(lane 번째, 모두 lanes 칸)
export type BusyBlock = { id: string; name: string; day: string; minutes: number; duration: number; group: number; lane: number; lanes: number }

export function busyBlocks(list: Booked[], days: string[]): BusyBlock[] {
  const blocks = list.map((x) => ({ id: x.id, name: x.name, ...slotOf(x.scheduledAt), duration: x.duration, group: 0, lane: 0, lanes: 1 }))
    .filter((b) => days.includes(b.day))
    .sort((a, b) => (a.day === b.day ? a.minutes - b.minutes : a.day < b.day ? -1 : 1))
  let group: BusyBlock[] = []
  for (const b of blocks) {
    const last = group.at(-1)
    if (!last || last.day !== b.day || group.every((x) => x.minutes + x.duration <= b.minutes)) group = []
    b.group = (group[0]?.group ?? (last?.group ?? 0) + 1)
    const used = group.filter((x) => x.minutes + x.duration > b.minutes).map((x) => x.lane)
    while (used.includes(b.lane)) b.lane++
    group.push(b)
    const lanes = Math.max(...group.map((x) => x.lane)) + 1
    for (const x of group) x.lanes = lanes
  }
  return blocks
}

// 평소 시각 밖에 잡힌 상담이 있으면 시작부터 끝까지 다 보이게 시간표를 늘린다
export function gridHours(blocks: { minutes: number; duration: number }[]): number[] {
  const from = Math.min(GRID_HOURS[0], ...blocks.map((b) => Math.floor(b.minutes / 60)))
  const to = Math.min(23, Math.max(GRID_HOURS[GRID_HOURS.length - 1], ...blocks.map((b) => Math.floor((b.minutes + b.duration - 1) / 60))))
  return Array.from({ length: to - from + 1 }, (_, i) => from + i)
}

export const overlaps = (blocks: BusyBlock[], day: string, minutes: number, duration = SLOT_MINUTES): BusyBlock | undefined =>
  blocks.find((b) => b.day === day && b.minutes < minutes + duration && minutes < b.minutes + b.duration)
