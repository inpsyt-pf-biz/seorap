import { useEffect, useId, useRef, type KeyboardEvent, type PointerEvent as Press } from 'react'
import { Box, Stack } from '@mui/material'
import { visuallyHidden } from '@mui/utils'
import {
  MAX_DURATION, SLOT_MINUTES, canPick, dayText, gridHours, hourText, isFree, kstToday, minutesText, mondayOf, overlaps, rangeText, weekOf, weekdayText, type Slot as Pick,
} from '@counsel-core/booking.ts'
import { t } from '@counsel-core/copy.ko.ts'
import { addDays } from '@counsel-core/dateRange.ts'
import type { Plan } from '../../pages/center/usePlan'
import { tokens } from '../../theme/admin'
import { Sub } from './ui'
import WeekBar from './WeekBar'

type Props = {
  title: string
  plan: Plan
  // 위에 붙어 따라오는 칸의 높이. 요일 줄은 그 바로 아래에 붙는다
  stickyTop: number
}

const DAY_ROW = 52
const HOUR = 48
const SLOT = HOUR / 2
const LABEL = 72
// 누르다 손이 흔들린 것과 끈 것을 가르는 거리
const DRAG = 5
const line = `1px solid ${tokens.surface[200]}`

// 한 주 시간표. 한 시간 줄을 위(정각)와 아래(30분) 두 칸으로 나눠 누른다. 이미 잡힌 상담 위에도 고를 수 있다(겹치는지는 센터가 판단한다).
// 시작 칸을 누른 채 아래로 끌거나, 고른 상담의 아래쪽 끝을 끌면 길이가 바뀐다. 손가락으로는 화면을 밀 수 있어야 하므로 아래쪽 끝만 끌 수 있다.
// 확정한 예약을 바꿀 때는 지금 일정을 점선으로 함께 보인다.
// 방향키로 칸을 옮기고, 주의 끝에서 더 가면 다음 주로 넘어간다. Shift 와 위아래 방향키는 길이를 바꾼다.
export default function WeekGrid({ title, plan, stickyTop }: Props) {
  const { week, setWeek: onWeek, pick, setPick: onPick, duration, setLength: onDuration, busy, free, wish, current } = plan
  const hours = plan.center.operating_hours
  const now = new Date()
  const today = kstToday(now)
  const days = weekOf(week)
  const shown = pick && days.includes(pick.day) ? pick : null
  const rows = gridHours([...busy, ...(free?.spans ?? []).map((s) => ({ minutes: s.from, duration: s.to - s.from })), ...(shown ? [{ minutes: shown.minutes, duration }] : []), ...(current && days.includes(current.day) ? [current] : [])])
  const top = rows[0] * 60
  const slots = rows.flatMap((h) => [h * 60, h * 60 + SLOT_MINUTES])
  const cells = useRef<HTMLDivElement>(null)
  const keysId = useId()
  const focusNext = useRef<Pick | null>(null)

  // Tab 으로 들어오는 칸은 하나다: 고른 칸, 없으면 그 주에서 고를 수 있는 첫 칸
  const first = days.flatMap((day) => slots.map((minutes) => ({ day, minutes }))).find((c) => canPick(c.day, c.minutes, now))
  const entry = shown ?? first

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
    if (e.shiftKey) {
      if (shown && move[1]) onDuration(Math.min(MAX_DURATION, Math.max(SLOT_MINUTES, duration + move[1])))
      return
    }
    const next = { day: addDays(at[0], move[0]), minutes: Number(at[1]) + move[1] }
    if (!slots.includes(next.minutes) || !canPick(next.day, next.minutes, now)) return
    if (days.includes(next.day)) { focusCell(next); return }
    focusNext.current = next
    onWeek(mondayOf(next.day))
  }

  // 끌어서 고르기. start 는 처음 누른 칸, resize 면 시작은 그대로 두고 끝만 옮긴다. 시간표 아래로 끌면 줄이 늘어난다
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => () => stop.current?.(), [])
  const drag = (e: Press, day: string, start: number, resize: boolean) => {
    const column = cells.current?.querySelector(`[data-day="${day}"]`)
    if (e.button !== 0 || !column) return
    let last = start
    let moved = false
    const move = (ev: PointerEvent) => {
      moved ||= Math.abs(ev.clientY - e.clientY) > DRAG
      if (!moved) return
      const row = Math.floor((ev.clientY - column.getBoundingClientRect().top) / SLOT)
      const at = Math.min(24 * 60 - SLOT_MINUTES, Math.max(top, top + row * SLOT_MINUTES))
      if (at === last && !resize) return
      last = at
      const from = resize ? start : slots.find((m) => m >= Math.min(start, at) && canPick(day, m, now)) ?? start
      const to = Math.max(resize ? start : Math.max(start, from), at) + SLOT_MINUTES
      if (!resize) onPick({ day, minutes: from })
      onDuration(Math.min(MAX_DURATION, to - from))
    }
    const end = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', end)
      stop.current = null
    }
    const up = () => {
      end()
      // 아래쪽 끝을 끌지 않고 누르기만 했으면, 그 밑의 칸을 고른 것이다
      if (resize && !moved) onPick({ day, minutes: start + duration - SLOT_MINUTES })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', end)
    stop.current = end
  }
  const onPointerDown = (e: Press) => {
    const at = (e.target as HTMLElement).dataset.cell?.split('|')
    if (!at || e.button !== 0 || e.ctrlKey || e.pointerType === 'touch' || !canPick(at[0], Number(at[1]), now)) return
    onPick({ day: at[0], minutes: Number(at[1]) })
    drag(e, at[0], Number(at[1]), false)
  }

  return (
    <Box>
      <WeekBar title={title} week={week} onWeek={onWeek} />
      <Sub sx={{ mb: 1.25 }}>{t('booking.pickHelp')} {t('booking.outside')}{hours && <><br />{t('booking.hours', { hours })}</>}</Sub>
      <Box id={keysId} sx={visuallyHidden}>{t('booking.pickKeys')}</Box>

      <Box sx={{ border: `1px solid ${tokens.surface[300]}`, borderRadius: tokens.radius.card, bgcolor: tokens.surface[0] }}>
        <Box>
          <Stack direction="row" sx={{ bgcolor: tokens.surface[50], borderBottom: line, borderRadius: `${tokens.radius.card} ${tokens.radius.card} 0 0`, position: 'sticky', top: stickyTop, zIndex: 1 }}>
            <Box sx={{ width: LABEL, flexShrink: 0 }} />
            {days.map((day) => (
              <Box key={day} sx={{ flex: 1, height: DAY_ROW, borderLeft: line, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: day < today ? 'text.disabled' : undefined, bgcolor: day === wish ? tokens.teal[100] : undefined }}>
                <Box sx={{ fontSize: 14, fontWeight: 700 }}>{Number(day.slice(8))}일 {weekdayText(day)}</Box>
                {(day === wish || day === today) && <Box sx={{ fontSize: 12, fontWeight: 600, color: tokens.teal[700] }}>{t(day === wish ? 'booking.wishDay' : 'booking.today')}</Box>}
              </Box>
            ))}
          </Stack>
          <Box ref={cells} role="group" aria-label={title} aria-describedby={keysId} onKeyDown={onKeyDown} onPointerDown={onPointerDown} sx={{
            position: 'relative', display: 'flex', userSelect: 'none',
            '& button': { display: 'block', width: '100%', height: SLOT, p: 0, border: 0, bgcolor: 'transparent', cursor: 'pointer', font: 'inherit', scrollMarginTop: stickyTop + DAY_ROW + 4 },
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
                <Box key={h} sx={{ height: HOUR, borderTop: line, lineHeight: `${SLOT - 1}px` }}>
                  <Box sx={{ fontSize: 13, fontWeight: 600 }}>{hourText(h)}</Box>
                  <Box sx={{ fontSize: 12 }}>{t('booking.halfHour')}</Box>
                </Box>
              ))}
            </Box>
            {days.map((day) => {
              const picked = shown?.day === day ? shown : null
              const blocks = busy.filter((b) => b.day === day)
              const held = current?.day === day ? current : null
              // 고른 시간이나 지금 일정과 겹치는 상담은 나란히 놓인 묶음째 왼쪽 반으로 줄여, 둘이 나란히 보인다
              const touching = (x: { minutes: number; duration: number } | null) => (x ? blocks.filter((b) => b.minutes < x.minutes + x.duration && x.minutes < b.minutes + b.duration) : [])
              const [clash, heldClash] = [touching(picked && { ...picked, duration }), touching(held)].map((x) => x.length > 0)
              const squeezed = new Set([...touching(picked && { ...picked, duration }), ...touching(held)].map((b) => b.group))
              return (
              <Box key={day} data-day={day} sx={{ flex: 1, minWidth: 0, position: 'relative', borderLeft: line }}>
                {slots.map((minutes) => {
                  const taken = overlaps(busy, day, minutes)
                  const on = picked?.minutes === minutes
                  const open = canPick(day, minutes, now)
                  const can = open && !!free && isFree(free, day, minutes)
                  const at = { day: dayText(day), time: minutesText(minutes) }
                  const cell = taken ? t('booking.cellBusy', { ...at, name: taken.name }) : t('booking.cell', at)
                  return (
                    <button key={minutes} type="button" data-cell={`${day}|${minutes}`} data-half={minutes % 60 ? 1 : 0} data-free={can || undefined} disabled={!open}
                      tabIndex={entry?.day === day && entry.minutes === minutes ? 0 : -1} aria-pressed={on}
                      aria-label={[can ? t('booking.cellFree', { cell }) : cell, held && held.minutes >= minutes && held.minutes < minutes + SLOT_MINUTES && t('change.legendNow')].filter(Boolean).join(', ')}
                      onClick={() => onPick({ day, minutes })} />
                  )
                })}
                {blocks.map((b) => {
                  const part = squeezed.has(b.group) ? 50 : 100
                  return (
                  <Box key={b.id} aria-hidden sx={{
                    position: 'absolute', pointerEvents: 'none', top: ((b.minutes - top) / 60) * HOUR + 2, height: (b.duration / 60) * HOUR - 4,
                    left: `calc(${(b.lane / b.lanes) * part}% + 3px)`, width: `calc(${part / b.lanes}% - 6px)`, borderRadius: '6px',
                    display: 'flex', alignItems: 'center', fontSize: part / b.lanes < 100 ? 12 : 13, fontWeight: 700, lineHeight: '20px', bgcolor: tokens.tone.neutral.bg, color: tokens.tone.neutral.fg,
                  }}><Box sx={{ width: '100%', textAlign: 'center', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.name}</Box></Box>
                  )
                })}
                {held && (
                  <Box aria-hidden sx={{
                    position: 'absolute', pointerEvents: 'none', top: ((held.minutes - top) / 60) * HOUR + 1, height: (held.duration / 60) * HOUR - 2, left: heldClash ? 'calc(50% + 1px)' : 3, right: 3, borderRadius: '6px',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700, lineHeight: '16px', textAlign: 'center', wordBreak: 'keep-all', overflow: 'hidden',
                    border: `2px dashed ${tokens.teal[700]}`, color: tokens.teal[700], bgcolor: tokens.surface[0],
                  }}>{t('change.now')}</Box>
                )}
                {picked && (
                  <Box aria-hidden sx={{
                    position: 'absolute', pointerEvents: 'none', top: ((picked.minutes - top) / 60) * HOUR + 1, height: (duration / 60) * HOUR - 2, left: clash ? 'calc(50% + 1px)' : 3, right: 3, borderRadius: '6px',
                    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', wordBreak: 'keep-all', overflow: 'hidden', fontSize: clash ? 12 : 13, fontWeight: 700, lineHeight: '17px',
                    bgcolor: tokens.teal[700], color: tokens.surface[0],
                  }}>
                    {rangeText(picked.minutes, duration).split('~').map((x, i) => (i && duration < 60 ? null : <span key={i}>{i ? '~' : ''}{x.replace(/^오[전후] /, '')}</span>))}
                    <Box data-resize onPointerDown={(e) => drag(e, day, picked.minutes, true)} sx={{
                      position: 'absolute', left: 0, right: 0, bottom: 0, height: duration < 60 ? 8 : 14, pointerEvents: 'auto', cursor: 'ns-resize', touchAction: 'none',
                      '&::after': duration < 60 ? undefined : { content: '""', position: 'absolute', left: '50%', bottom: 3, width: 20, ml: '-10px', height: 2, borderRadius: 1, bgcolor: tokens.surface[0], opacity: 0.7 },
                    }} />
                  </Box>
                )}
              </Box>
              )
            })}
          </Box>
        </Box>
      </Box>
      <Stack direction="row" sx={{ gap: 2, mt: 1, alignItems: 'center' }}>
        {([...(free ? [['booking.legendFree', tokens.teal[100]] as const] : []), [current ? 'change.to' : 'booking.legendPick', tokens.teal[700]], ['booking.legendBusy', tokens.tone.neutral.bg]] as const).map(([k, color]) => (
          <Stack key={k} direction="row" sx={{ gap: 0.75, alignItems: 'center' }}>
            <Box sx={{ width: 12, height: 12, borderRadius: '3px', bgcolor: color }} />
            <Sub sx={{ fontSize: 13 }}>{t(k)}</Sub>
          </Stack>
        ))}
        {current && (
          <Stack direction="row" sx={{ gap: 0.75, alignItems: 'center' }}>
            <Box sx={{ width: 12, height: 12, borderRadius: '3px', border: `2px dashed ${tokens.teal[700]}` }} />
            <Sub sx={{ fontSize: 13 }}>{t('change.legendNow')}</Sub>
          </Stack>
        )}
      </Stack>
    </Box>
  )
}
