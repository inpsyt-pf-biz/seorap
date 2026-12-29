import { Box, ButtonBase, IconButton, Stack, Typography } from '@mui/material'
import { useState } from 'react'
import { t } from '@core/copy.ko.ts'
import { dayLabel } from '@core/counselForm.ts'
import { tokens } from '../theme/seorap'

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']
const p2 = (n: number) => String(n).padStart(2, '0')
const shift = (month: string, delta: number) => {
  const d = new Date(`${month}-01T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + delta)
  return d.toISOString().slice(0, 7)
}
const Arrow = ({ d }: { d: string }) => (
  <Box component="svg" viewBox="0 0 24 24" aria-hidden sx={{ width: 20, height: 20 }}>
    <path d={d} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
  </Box>
)

// 날짜 하나를 고르는 한 달 달력. 날짜는 'YYYY-MM-DD' 글자이고 min 부터 max 까지만 고를 수 있다.
// 고른 날을 다시 누르면 비운다(고르지 않아도 되는 질문이다)
export default function DayCalendar({ value, onChange, min, max, empty, disabled }: {
  value?: string; onChange: (day: string | undefined) => void; min: string; max: string
  // 아직 고르지 않았을 때 달력 위에 보이는 말
  empty: string; disabled?: boolean
}) {
  const [seen, setMonth] = useState(() => (value && value >= min && value <= max ? value : min).slice(0, 7))
  // 띄워 둔 채 달이 바뀌면 고를 수 있는 달로 따라간다
  const month = seen < min.slice(0, 7) ? min.slice(0, 7) : seen
  const [y, m] = month.split('-').map(Number)
  const blanks = new Date(Date.UTC(y, m - 1, 1)).getUTCDay()
  const days = Array.from({ length: new Date(Date.UTC(y, m, 0)).getUTCDate() }, (_, i) => `${month}-${p2(i + 1)}`)
  return (
    <Box sx={{ bgcolor: tokens.surface[0], border: `1px solid ${tokens.surface[200]}`, borderRadius: tokens.radius.card, p: 1.5 }}>
      <Stack direction="row" sx={{ alignItems: 'center', borderRadius: tokens.radius.control, bgcolor: tokens.teal[50] }}>
        <Box role="status" sx={{
          flex: 1, px: 1.5, py: 1,
          ...(value ? { fontWeight: 700, color: tokens.teal[900] } : { fontSize: 14, lineHeight: '24px', color: tokens.text.secondary }),
        }}>{value ? dayLabel(value) : empty}</Box>
        {value && !disabled && (
          <ButtonBase onClick={() => onChange(undefined)} sx={{ minHeight: 40, px: 1.5, borderRadius: tokens.radius.control, fontFamily: 'inherit', fontSize: 14, fontWeight: 600, color: tokens.teal[700] }}>
            {t('form.calendar.clear')}
          </ButtonBase>
        )}
      </Stack>
      <Stack direction="row" sx={{ alignItems: 'center', pl: 0.5, mt: 0.5 }}>
        <Typography aria-live="polite" sx={{ flex: 1, fontSize: 15, fontWeight: 700 }}>{t('form.calendar.month', { y, m })}</Typography>
        <IconButton aria-label={t('form.calendar.prev')} disabled={month <= min.slice(0, 7)} onClick={() => setMonth(shift(month, -1))}><Arrow d="M15 5l-7 7 7 7" /></IconButton>
        <IconButton aria-label={t('form.calendar.next')} disabled={month >= max.slice(0, 7)} onClick={() => setMonth(shift(month, 1))}><Arrow d="M9 5l7 7-7 7" /></IconButton>
      </Stack>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', justifyItems: 'center' }}>
        {WEEKDAYS.map((w) => <Typography key={w} aria-hidden sx={{ fontSize: 13, lineHeight: '28px', color: 'text.secondary' }}>{w}</Typography>)}
        {days.map((day, i) => {
          const on = day === value
          const off = disabled || day < min || day > max
          return (
            <ButtonBase
              key={day} disabled={off} aria-pressed={on} aria-label={dayLabel(day)} onClick={() => onChange(on ? undefined : day)}
              sx={{ width: '100%', minHeight: 48, borderRadius: tokens.radius.control, ...(i === 0 ? { gridColumnStart: blanks + 1 } : {}) }}
            >
              <Box sx={{
                width: 40, height: 40, borderRadius: tokens.radius.pill, display: 'grid', placeItems: 'center', typography: 'body1',
                ...(on ? { bgcolor: tokens.teal[700], color: tokens.surface[0], fontWeight: 700 } : { color: off ? tokens.surface[300] : tokens.text.primary, 'button:hover > &': { bgcolor: tokens.teal[50] } }),
              }}>{i + 1}</Box>
            </ButtonBase>
          )
        })}
      </Box>
    </Box>
  )
}
