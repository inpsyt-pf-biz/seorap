import { useRef } from 'react'
import { Box, IconButton, Stack, Typography } from '@mui/material'
import CalendarMonthIcon from '@mui/icons-material/CalendarMonthOutlined'
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import { MAX_DAYS_AHEAD, kstToday, mondayOf, weekText } from '@counsel-core/booking.ts'
import { t } from '@counsel-core/copy.ko.ts'
import { addDays } from '@counsel-core/dateRange.ts'
import { tokens } from '../../theme/admin'
import { H2 } from './ui'
import { usePhone } from './usePhone'

// 이전 주, 다음 주로 옮기거나 달력에서 날짜를 골라 그 주로 간다. 시간표와 휴대폰의 날짜 고르기가 함께 쓴다.
// 달력에서 골랐으면 그 날짜(day)도 함께 넘긴다
export default function WeekBar({ title, week, onWeek }: { title: string; week: string; onWeek: (monday: string, day?: string) => void }) {
  const size = usePhone() ? { width: 44, height: 44 } : undefined
  const jump = useRef<HTMLInputElement>(null)
  const today = kstToday(new Date())
  const last = addDays(today, MAX_DAYS_AHEAD - 1)
  const openJump = () => {
    const el = jump.current
    if (!el) return
    try { el.showPicker() } catch { el.focus() }
  }
  return (
    <Stack direction="row" sx={{ alignItems: 'center', mb: 1, flexWrap: 'wrap' }}>
      <H2>{title}</H2>
      <Stack direction="row" sx={{ alignItems: 'center', ml: 'auto' }}>
        <IconButton size="small" sx={size} aria-label={t('booking.prevWeek')} disabled={week <= mondayOf(today)} onClick={() => onWeek(addDays(week, -7))}><ChevronLeftIcon /></IconButton>
        <Typography aria-live="polite" sx={{ fontWeight: 600, mx: { xs: 0.25, md: 0.75 }, fontSize: 15, minWidth: 104, textAlign: 'center' }}>{weekText(week)}</Typography>
        <IconButton size="small" sx={size} aria-label={t('booking.nextWeek')} disabled={week >= mondayOf(last)} onClick={() => onWeek(addDays(week, 7))}><ChevronRightIcon /></IconButton>
        <Box sx={{ position: 'relative', ml: { xs: 0.5, md: 1 } }}>
          <IconButton size="small" aria-label={t('booking.jump')} onClick={openJump} sx={{ color: tokens.teal[700], ...size }}><CalendarMonthIcon /></IconButton>
          <Box component="input" type="date" ref={jump} tabIndex={-1} aria-hidden value="" min={today} max={last}
            onChange={(e) => { const v = e.target.value; if (v >= today && v <= last) onWeek(mondayOf(v), v) }}
            sx={{ position: 'absolute', right: 0, bottom: 0, width: 1, height: 1, p: 0, border: 0, opacity: 0, pointerEvents: 'none' }} />
        </Box>
      </Stack>
    </Stack>
  )
}
