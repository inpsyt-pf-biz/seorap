import { useEffect, useRef, type KeyboardEvent } from 'react'
import { Box, IconButton, Stack, Typography } from '@mui/material'
import CalendarMonthIcon from '@mui/icons-material/CalendarMonthOutlined'
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import {
  MAX_DAYS_AHEAD, SESSION_MINUTES, SLOT_MINUTES, canPick, dayText, gridHours, hourText, isFree, kstToday, minutesText, mondayOf, overlaps, weekOf, weekText, weekdayText,
  type BusyBlock, type FreeTime,
} from '@counsel-core/booking.ts'
import { t } from '@counsel-core/copy.ko.ts'
import { addDays } from '@counsel-core/dateRange.ts'
import { tokens } from '../../theme/admin'
import { H2, Sub } from './ui'

export type Pick = { day: string; minutes: number }
type Props = {
  week: string
  onWeek: (monday: string) => void
  pick: Pick | null
  onPick: (p: Pick) => void
  busy: BusyBlock[]
  // 고객이 가능하다고 한 때와 희망한 날. 글로만 받은 신청서는 null
  free: FreeTime | null
  wish: string | null
  hours: string | null
}

// 위에 붙어 따라오는 일시 칸(BookingView)의 높이. 요일 줄은 그 바로 아래에 붙는다
export const STICKY_TOP = 134
const DAY_ROW = 52
const HOUR = 48
const LABEL = 72
const line = `1px solid ${tokens.surface[200]}`

// 한 주 시간표. 한 시간 줄을 위(정각)와 아래(30분) 두 칸으로 나눠 누른다. 이미 잡힌 상담 위에도 고를 수 있다(겹치는지는 센터가 판단한다).
// 방향키로 칸을 옮기고, 주의 끝에서 더 가면 다음 주로 넘어간다.
export default function WeekGrid({ week, onWeek, pick, onPick, busy, free, wish, hours }: Props) {
  const now = new Date()
  const today = kstToday(now)
  const days = weekOf(week)
  const rows = gridHours([...busy, ...(free?.spans ?? []).flatMap((s) => [{ minutes: s.from }, { minutes: Math.max(s.from, s.to - SESSION_MINUTES) }])])
  const top = rows[0] * 60
  const slots = rows.flatMap((h) => [h * 60, h * 60 + SLOT_MINUTES])
  const lastWeek = mondayOf(addDays(today, MAX_DAYS_AHEAD - 1))
  const cells = useRef<HTMLDivElement>(null)
  const jump = useRef<HTMLInputElement>(null)
  const focusNext = useRef<Pick | null>(null)

  // Tab 으로 들어오는 칸은 하나다: 고른 칸, 없으면 그 주에서 고를 수 있는 첫 칸
  const first = days.flatMap((day) => slots.map((minutes) => ({ day, minutes }))).find((c) => canPick(c.day, c.minutes, now))
  const entry = pick && days.includes(pick.day) ? pick : first

  // 옮겨 간 주의 시간표에 그 시각이 없으면 Tab 으로 들어오는 칸에 둔다
  const focusCell = (p: Pick) => {
    const find = (q: string) => cells.current?.querySelector<HTMLButtonElement>(q)
    ;(find(`[data-cell="${p.day}|${p.minutes}"]`) ?? find('[data-cell][tabindex="0"]'))?.focus()
  }
  useEffect(() => {
    if (!focusNext.current) return
    focusCell(focusNext.current)
    focusNext.current = null
  }, [week])

  const onKeyDown = (e: KeyboardEvent) => {
    const at = (e.target as HTMLElement).dataset.cell?.split('|')
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -SLOT_MINUTES], ArrowDown: [0, SLOT_MINUTES] }[e.key]
    if (!at || !move) return
    e.preventDefault()
    const next = { day: addDays(at[0], move[0]), minutes: Number(at[1]) + move[1] }
    if (!slots.includes(next.minutes) || !canPick(next.day, next.minutes, now)) return
    if (days.includes(next.day)) { focusCell(next); return }
    focusNext.current = next
    onWeek(mondayOf(next.day))
  }

  const openJump = () => {
    const el = jump.current
    if (!el) return
    try { el.showPicker() } catch { el.focus() }
  }

  return (
    <Box>
      <Stack direction="row" sx={{ alignItems: 'center', mb: 1, flexWrap: 'wrap' }}>
        <H2>{t('booking.pick')}</H2>
        <Stack direction="row" sx={{ alignItems: 'center', ml: 'auto' }}>
          <IconButton size="small" aria-label={t('booking.prevWeek')} disabled={week <= mondayOf(today)} onClick={() => onWeek(addDays(week, -7))}><ChevronLeftIcon /></IconButton>
          <Typography aria-live="polite" sx={{ fontWeight: 600, mx: 0.75, fontSize: 15, minWidth: 104, textAlign: 'center' }}>{weekText(week)}</Typography>
          <IconButton size="small" aria-label={t('booking.nextWeek')} disabled={week >= lastWeek} onClick={() => onWeek(addDays(week, 7))}><ChevronRightIcon /></IconButton>
          <Box sx={{ position: 'relative', ml: 1 }}>
            <IconButton size="small" aria-label={t('booking.jump')} onClick={openJump} sx={{ color: tokens.teal[700] }}><CalendarMonthIcon /></IconButton>
            <Box component="input" type="date" ref={jump} tabIndex={-1} aria-hidden value="" min={today} max={addDays(today, MAX_DAYS_AHEAD - 1)}
              onChange={(e) => { const v = e.target.value; if (v >= today && v < addDays(today, MAX_DAYS_AHEAD)) onWeek(mondayOf(v)) }}
              sx={{ position: 'absolute', right: 0, bottom: 0, width: 1, height: 1, p: 0, border: 0, opacity: 0, pointerEvents: 'none' }} />
          </Box>
        </Stack>
      </Stack>
      <Sub sx={{ mb: 1.25 }}>{hours && <>{t('booking.hours', { hours })}<br /></>}{t('booking.outside')}</Sub>

      <Box sx={{ border: `1px solid ${tokens.surface[300]}`, borderRadius: tokens.radius.card, bgcolor: tokens.surface[0], overflowX: { xs: 'auto', md: 'visible' } }}>
        <Box sx={{ minWidth: { xs: 620, md: 0 } }}>
          <Stack direction="row" sx={{ bgcolor: tokens.surface[50], borderBottom: line, borderRadius: `${tokens.radius.card} ${tokens.radius.card} 0 0`, position: { md: 'sticky' }, top: STICKY_TOP, zIndex: 1 }}>
            <Box sx={{ width: LABEL, flexShrink: 0 }} />
            {days.map((day) => (
              <Box key={day} sx={{ flex: 1, height: DAY_ROW, borderLeft: line, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: day < today ? 'text.disabled' : undefined, bgcolor: day === wish ? tokens.teal[100] : undefined }}>
                <Box sx={{ fontSize: 14, fontWeight: 700 }}>{Number(day.slice(8))}일 {weekdayText(day)}</Box>
                {(day === wish || day === today) && <Box sx={{ fontSize: 12, fontWeight: 600, color: tokens.teal[700] }}>{t(day === wish ? 'booking.wishDay' : 'booking.today')}</Box>}
              </Box>
            ))}
          </Stack>
          <Box ref={cells} role="group" aria-label={t('booking.pick')} onKeyDown={onKeyDown} sx={{
            position: 'relative', display: 'flex',
            '& button': { display: 'block', width: '100%', height: HOUR / 2, p: 0, border: 0, bgcolor: 'transparent', cursor: 'pointer', font: 'inherit', scrollMarginTop: STICKY_TOP + DAY_ROW + 4 },
            '& button[data-half="0"]': { borderTop: line },
            '& button[data-half="1"]': { borderTop: `1px dotted ${tokens.surface[300]}` },
            '& button[data-free]': { bgcolor: tokens.teal[100] },
            '& button[data-free][data-half="1"]': { borderTopColor: tokens.brand[300] },
            '& button:hover:not(:disabled)': { bgcolor: tokens.teal[100] },
            '& button[data-free]:hover': { bgcolor: tokens.brand[300] },
            '& button:disabled': { bgcolor: tokens.surface[50], cursor: 'default' },
            '& button:focus-visible': { outline: `2px solid ${tokens.focus.light}`, outlineOffset: -2 },
          }}>
            <Box aria-hidden sx={{ width: LABEL, flexShrink: 0, textAlign: 'center', color: 'text.secondary' }}>
              {rows.map((h) => (
                <Box key={h} sx={{ height: HOUR, borderTop: line, lineHeight: `${HOUR / 2 - 1}px` }}>
                  <Box sx={{ fontSize: 13, fontWeight: 600 }}>{hourText(h)}</Box>
                  <Box sx={{ fontSize: 12 }}>{t('booking.halfHour')}</Box>
                </Box>
              ))}
            </Box>
            {days.map((day) => (
              <Box key={day} sx={{ flex: 1, minWidth: 0, position: 'relative', borderLeft: line }}>
                {slots.map((minutes) => {
                  const taken = overlaps(busy, day, minutes)
                  const on = pick?.day === day && pick.minutes === minutes
                  const open = canPick(day, minutes, now)
                  const can = open && !!free && isFree(free, day, minutes)
                  const at = { day: dayText(day), time: minutesText(minutes) }
                  const cell = taken ? t('booking.cellBusy', { ...at, name: taken.name }) : t('booking.cell', at)
                  return (
                    <button key={minutes} type="button" data-cell={`${day}|${minutes}`} data-half={minutes % 60 ? 1 : 0} data-free={can || undefined} disabled={!open}
                      tabIndex={entry?.day === day && entry.minutes === minutes ? 0 : -1} aria-pressed={on}
                      aria-label={can ? t('booking.cellFree', { cell }) : cell}
                      onClick={() => onPick({ day, minutes })} />
                  )
                })}
                {busy.filter((b) => b.day === day).map((b) => (
                  <Box key={b.id} aria-hidden sx={{
                    position: 'absolute', pointerEvents: 'none', top: ((b.minutes - top) / 60) * HOUR + 2, height: (SESSION_MINUTES / 60) * HOUR - 4,
                    left: `calc(${(b.lane / b.lanes) * 100}% + 3px)`, width: `calc(${100 / b.lanes}% - 6px)`, borderRadius: '6px',
                    display: 'flex', fontSize: b.lanes > 1 ? 12 : 13, fontWeight: 700, lineHeight: '20px', bgcolor: tokens.tone.neutral.bg, color: tokens.tone.neutral.fg,
                    // 고른 칸이 이름을 덮으면 남은 반쪽으로 옮긴다
                    alignItems: pick?.day !== day ? 'center' : pick.minutes === b.minutes ? 'flex-end' : pick.minutes === b.minutes + SLOT_MINUTES ? 'flex-start' : 'center',
                  }}><Box sx={{ width: '100%', textAlign: 'center', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.name}</Box></Box>
                ))}
                {pick?.day === day && (
                  <Box aria-hidden sx={{
                    position: 'absolute', pointerEvents: 'none', top: ((pick.minutes - top) / 60) * HOUR + 1, height: HOUR / 2 - 2, left: 3, right: 3, borderRadius: '6px',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', whiteSpace: 'nowrap', overflow: 'hidden', fontSize: 13, fontWeight: 700,
                    bgcolor: tokens.teal[700], color: tokens.surface[0],
                  }}>{minutesText(pick.minutes).replace(/^오[전후] /, '')}</Box>
                )}
              </Box>
            ))}
          </Box>
        </Box>
      </Box>
      <Stack direction="row" sx={{ gap: 2, mt: 1, alignItems: 'center' }}>
        {([...(free ? [['booking.legendFree', tokens.teal[100]] as const] : []), ['booking.legendPick', tokens.teal[700]], ['booking.legendBusy', tokens.tone.neutral.bg]] as const).map(([k, color]) => (
          <Stack key={k} direction="row" sx={{ gap: 0.75, alignItems: 'center' }}>
            <Box sx={{ width: 12, height: 12, borderRadius: '3px', bgcolor: color }} />
            <Sub sx={{ fontSize: 13 }}>{t(k)}</Sub>
          </Stack>
        ))}
      </Stack>
    </Box>
  )
}
