import { useState } from 'react'
import { Box, ButtonBase, Stack } from '@mui/material'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { SLOT_MINUTES, canPick, dayText, gridHours, isFree, kstToday, minutesText, overlaps, weekOf, weekdayText } from '@counsel-core/booking.ts'
import { t } from '@counsel-core/copy.ko.ts'
import type { Plan } from '../../pages/center/usePlan'
import { tokens } from '../../theme/admin'
import { Sub } from './ui'
import WeekBar from './WeekBar'

const PARTS = [
  { name: 'phone.morning', from: 0, to: 12 * 60 },
  { name: 'phone.afternoon', from: 12 * 60, to: 18 * 60 },
  { name: 'phone.evening', from: 18 * 60, to: 24 * 60 },
] as const
const short = (minutes: number) => minutesText(minutes).replace(/^오[전후] /, '')

// 휴대폰에서 날짜와 시각을 고른다. 위에서 날짜를 누르고, 아래에서 시각 단추를 누른다.
// 고객이 가능한 때는 펼쳐 두고 나머지는 접어 둔다. 날짜나 주를 바꾸면 골라 둔 시각은 풀린다
export default function DayTimePicker({ plan }: { plan: Plan }) {
  const { week, pick, busy, free, wish, current } = plan
  const now = new Date()
  const today = kstToday(now)
  const days = weekOf(week)
  const [day, setDay] = useState<string | null>(null)
  // 손으로 펼치거나 접은 때
  const [toggled, setToggled] = useState<Record<string, boolean>>({})

  const rows = gridHours([...busy, ...(free?.spans ?? []).map((s) => ({ minutes: s.from, duration: s.to - s.from })), ...(current && days.includes(current.day) ? [current] : [])])
  const slots = rows.flatMap((h) => [h * 60, h * 60 + SLOT_MINUTES])
  const open = (d: string) => slots.some((m) => canPick(d, m, now))
  const freeAt = (d: string, m: number) => !!free && canPick(d, m, now) && isFree(free, d, m)
  const freeOn = (d: string) => slots.some((m) => freeAt(d, m))
  const shown = [pick?.day, day, wish].find((d) => d && days.includes(d) && open(d)) ?? days.find(freeOn) ?? days.find(open) ?? null

  const go = (monday: string, d?: string) => { plan.setWeek(monday); plan.setPick(null); setDay(d ?? null) }
  const choose = (d: string) => { if (d !== shown) { setDay(d); plan.setPick(null) } }
  // 고른 시각 때문에 펼쳐져 있던 묶음은 다른 묶음에서 시각을 골라도 펼쳐 둔다. 접히면 아래 단추가 손가락 밑에서 밀린다
  const take = (d: string, minutes: number) => {
    const was = pick?.day === d && PARTS.find((p) => pick.minutes >= p.from && pick.minutes < p.to)
    if (was) setToggled((x) => ({ [`${d}|${was.name}`]: true, ...x }))
    plan.setPick({ day: d, minutes })
  }

  return (
    <Box>
      <WeekBar title={t('phone.title')} week={week} onWeek={go} />
      <Stack direction="row" role="group" aria-label={t('phone.day')} sx={{ gap: 0.5 }}>
        {days.map((d) => {
          const on = d === shown
          const count = busy.filter((b) => b.day === d).length
          const note = d === wish ? t('booking.wishDay') : freeOn(d) ? t('phone.freeDay') : d === today ? t('booking.today') : ''
          return (
            <ButtonBase key={d} disabled={!open(d)} aria-pressed={on} aria-label={[dayText(d), note, count && t('phone.count', { n: count })].filter(Boolean).join(', ')} onClick={() => choose(d)} sx={{
              flex: 1, minWidth: 0, height: 82, flexDirection: 'column', borderRadius: tokens.radius.control, bgcolor: on ? tokens.teal[50] : tokens.surface[0],
              border: on ? `2px solid ${tokens.teal[700]}` : `1px solid ${tokens.surface[300]}`, '&.Mui-disabled': { bgcolor: tokens.surface[50], color: 'text.disabled' },
            }}>
              <Box sx={{ fontSize: 13, color: open(d) ? 'text.secondary' : 'inherit' }}>{weekdayText(d)}</Box>
              <Box sx={{ fontSize: 18, fontWeight: 700, lineHeight: 1.3 }}>{Number(d.slice(8))}</Box>
              <Box sx={{ fontSize: 12, fontWeight: 600, color: tokens.teal[700], height: 16, lineHeight: '16px' }}>{note}</Box>
              <Box sx={{ fontSize: 12, color: 'text.secondary', height: 15, lineHeight: '15px', whiteSpace: 'nowrap', letterSpacing: '-0.03em' }}>{count > 0 && t('phone.count', { n: count })}</Box>
            </ButtonBase>
          )
        })}
      </Stack>
      <Box sx={{ mt: 1.5 }}>
        {!shown && <Sub sx={{ py: 1 }}>{t('phone.weekNone')}</Sub>}
        {shown && PARTS.map((p) => {
          const times = slots.filter((m) => m >= p.from && m < p.to && canPick(shown, m, now))
          if (times.length === 0) return null
          const can = times.some((m) => freeAt(shown, m))
          const names = busy.filter((b) => b.day === shown && b.minutes >= p.from && b.minutes < p.to).map((b) => `${short(b.minutes)} ${b.name}`)
          const key = `${shown}|${p.name}`
          const expanded = toggled[key] ?? (can || !freeOn(shown) || (!!pick && times.includes(pick.minutes)))
          return (
            <Box key={p.name} sx={{ borderTop: `1px solid ${tokens.surface[200]}`, pb: expanded ? 1.25 : 0 }}>
              <ButtonBase aria-expanded={expanded} onClick={() => setToggled((x) => ({ ...x, [key]: !expanded }))} sx={{ width: '100%', height: 46, gap: 1, justifyContent: 'flex-start' }}>
                <Box sx={{ fontWeight: 700, fontSize: 15 }}>{t(p.name)}</Box>
                <Sub sx={{ flex: 1, minWidth: 0, textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', ...(can && { color: tokens.teal[700], fontWeight: 600 }) }}>
                  {[free && t(can ? 'phone.free' : 'phone.off'), ...names].filter(Boolean).join(', ')}
                </Sub>
                <ExpandMoreIcon sx={{ color: 'text.secondary', transform: expanded ? 'rotate(180deg)' : undefined }} />
              </ButtonBase>
              {expanded && (
                <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 1 }}>
                  {times.map((m) => {
                    const on = pick?.day === shown && pick.minutes === m
                    const ok = freeAt(shown, m)
                    const taken = overlaps(busy, shown, m)
                    const mine = current?.day === shown && current.minutes >= m && current.minutes < m + SLOT_MINUTES
                    const at = { day: dayText(shown), time: minutesText(m) }
                    const cell = taken ? t('booking.cellBusy', { ...at, name: taken.name }) : t('booking.cell', at)
                    const under = [mine && t('change.now'), taken?.name].filter(Boolean).join(', ')
                    return (
                      <ButtonBase key={m} data-free={ok || undefined} aria-pressed={on} aria-label={[ok ? t('booking.cellFree', { cell }) : cell, mine && t('change.legendNow')].filter(Boolean).join(', ')} onClick={() => take(shown, m)} sx={{
                        height: 48, borderRadius: tokens.radius.control, flexDirection: 'column', fontSize: 15, fontWeight: 600, border: `1px solid ${tokens.surface[300]}`, bgcolor: tokens.surface[0],
                        ...(ok && { bgcolor: tokens.teal[100], color: tokens.teal[700], borderColor: tokens.brand[300] }),
                        ...(taken && { bgcolor: tokens.tone.neutral.bg, color: tokens.tone.neutral.fg }),
                        ...(mine && { border: `2px dashed ${tokens.teal[700]}` }),
                        ...(on && { bgcolor: tokens.teal[700], color: tokens.surface[0], border: `1px solid ${tokens.teal[700]}` }),
                      }}>
                        {short(m)}
                        {under && <Box component="span" sx={{ fontSize: 12, fontWeight: 500, lineHeight: 1.2, maxWidth: '100%', px: 0.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{under}</Box>}
                      </ButtonBase>
                    )
                  })}
                </Box>
              )}
            </Box>
          )
        })}
      </Box>
    </Box>
  )
}
