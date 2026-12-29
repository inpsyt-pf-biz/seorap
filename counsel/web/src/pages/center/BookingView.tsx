import { useState } from 'react'
import { Box, Button, Divider, Stack, ToggleButton, ToggleButtonGroup, Typography, useMediaQuery, useTheme } from '@mui/material'
import LockOutlinedIcon from '@mui/icons-material/LockOutlined'
import {
  DEFAULT_DURATION, QUICK_DURATIONS, birthText, busyBlocks, contactBy, durationText, firstWeek, fitText, freeTime, isoDayText, maxDuration, methodFromPreference, preferredMethodText, sessionWhen,
  slotIso, splitSchedule, weekOf,
} from '@counsel-core/booking.ts'
import { t } from '@counsel-core/copy.ko.ts'
import { SESSION_METHODS, methodLabel, type SessionMethod } from '@counsel-core/sessions.ts'
import ConfirmBookingDialog from '../../components/center/ConfirmBookingDialog'
import { guardianText } from '../../components/center/guardian'
import PhoneButton, { Guardian } from '../../components/center/PhoneButton'
import { Field, PageHead, Slot, Sub } from '../../components/center/ui'
import WeekGrid, { type Pick } from '../../components/center/WeekGrid'
import type { CenterRequestDetail } from '../../lib/api'
import { tokens } from '../../theme/admin'
import { useCenterHome, useHeight } from './centerHome'

type Props = { session: CenterRequestDetail; onConfirmed: () => Promise<void>; onReload: () => void }

// 고객과 통화하면서 시간을 정하는 화면. 왼쪽에 전화할 때 볼 것, 오른쪽에 한 주 시간표
export default function BookingView({ session: s, onConfirmed, onReload }: Props) {
  const { home, reload } = useCenterHome()
  const wishDay = (s.seq === 1 && s.availability?.wish_date) || null
  const [week, setWeek] = useState(() => firstWeek(new Date(), wishDay ?? s.availability?.start_date))
  const [pick, setPick] = useState<Pick | null>(null)
  // 고른 길이. 자정에 가까운 시각을 고르면 자정까지만 쓴다
  const [length, setLength] = useState(DEFAULT_DURATION)
  const duration = pick ? Math.min(length, maxDuration(pick.minutes)) : length
  const [method, setMethod] = useState<SessionMethod | ''>(() => methodFromPreference(s.preferred_method))
  const [asking, setAsking] = useState(false)
  // 확정한 직후 목록이 먼저 새로 읽혀도 자기 자신과 겹친다고 하지 않게 이 건은 뺀다
  const booked = home.sessions.flatMap((x) => (x.id !== s.id && x.status === 'confirmed' && x.scheduled_at ? [{ id: x.id, name: x.client_name ?? t('center.empty'), scheduledAt: x.scheduled_at, duration: x.duration_min ?? DEFAULT_DURATION }] : []))
  const at = pick ? slotIso(pick.day, pick.minutes) : null
  const ready = !!at && !!method
  const { available, call, wish } = splitSchedule(s.preferred_schedule, s.preferred_method, s.seq)
  const free = freeTime(s.availability)
  const fit = pick && fitText(free, wishDay, pick.day, pick.minutes, duration)
  const due = contactBy(s, new Date())
  // 창이 좁아 고객 정보가 시간표 위에 놓이면, 아래로 내려갔을 때 가능한 때가 보이지 않는다. 붙어 있는 일시 칸에 한 줄로 함께 보인다
  const theme = useTheme()
  const stacked = useMediaQuery(theme.breakpoints.between('md', 'lg'))
  const [bar, barHeight] = useHeight()
  const help = at && !method ? t('booking.slotNoMethod')
    : fit ? fit
    : stacked && available ? <Box sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t('todo.available')} {available}</Box>
    : t(at ? 'booking.slotReady' : 'booking.slotNoneHelp')

  return (
    <Stack spacing={2}>
      <PageHead name={s.client_name} status={s.status} seq={s.seq} seqCount={s.seq_count} right={
        <Sub>{due ? t(due.late ? 'booking.late' : 'booking.due', { date: due.date }) : t('todo.submitted', { date: isoDayText(s.submitted_at) })}</Sub>
      } />
      {/* 저녁 시간을 고르느라 아래로 내려가도 고른 시간과 확정 버튼이 보이게 붙여 둔다 */}
      <Box ref={bar} sx={{ position: { md: 'sticky' }, top: 0, zIndex: 2, bgcolor: tokens.surface[0], py: { md: 1 } }}>
        <Slot state={at ? 'pick' : 'none'}
          main={at ? [sessionWhen(at, duration), methodLabel(method)].filter(Boolean).join(', ') : t('booking.slotNone')}
          sub={help}
          right={<>
            <ToggleButtonGroup exclusive value={duration} aria-label={t('booking.duration')} onChange={(_, v: number | null) => { if (v) setLength(v) }}>
              {QUICK_DURATIONS.map((x) => (
                <ToggleButton key={x} value={x} disabled={!!pick && x > maxDuration(pick.minutes)} sx={{
                  height: 44, px: 1.25, fontSize: 14, fontWeight: 600, color: 'text.primary', borderColor: tokens.surface[300], whiteSpace: 'nowrap',
                  '&.Mui-selected, &.Mui-selected:hover': { bgcolor: tokens.teal[100], color: tokens.teal[700] },
                }}>{durationText(x)}</ToggleButton>
              ))}
            </ToggleButtonGroup>
            <Button variant="contained" disabled={!ready} onClick={() => setAsking(true)}>{t('booking.confirm')}</Button>
          </>} />
      </Box>
      <Stack direction={{ xs: 'column', lg: 'row' }} sx={{ gap: 3 }}>
        <Box sx={{ width: { lg: 256 }, flexShrink: 0, position: { lg: 'sticky' }, top: barHeight + 12, alignSelf: { lg: 'flex-start' } }}>
          <Stack direction="row" sx={{ maxWidth: { md: 256 } }}><PhoneButton contact={s} full /></Stack>
          <Box sx={{ mt: 1, display: { md: 'grid', lg: 'block' }, gridTemplateColumns: '1fr 1fr', columnGap: 3 }}>
            <Field label={t('booking.callTime')}>{call}</Field>
            <Field label={t('centerApp.guardianPlain')}>{guardianText(s) && <Guardian contact={s} />}</Field>
            <Field label={t('booking.wish')}>{wish}</Field>
            <Field label={t('todo.available')}>{available}</Field>
            <Field label={t('todo.counsel')}>{[s.product_name, preferredMethodText(s.preferred_method)].filter(Boolean).join(', ')}</Field>
            <Field label={t('booking.birth')}>{birthText(s.client_birth)}</Field>
            <Field label={t('todo.note')} text>{s.note}</Field>
          </Box>
          <Stack direction="row" sx={{ gap: 0.75, mt: 1, color: 'text.secondary' }}>
            <LockOutlinedIcon sx={{ fontSize: 18, mt: '2px' }} />
            <Sub>{t('booking.locked')}</Sub>
          </Stack>
        </Box>
        <Divider orientation="vertical" flexItem sx={{ display: { xs: 'none', lg: 'block' } }} />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <WeekGrid week={week} onWeek={setWeek} pick={pick} onPick={setPick} duration={duration} onDuration={setLength} stickyTop={barHeight} busy={busyBlocks(booked, weekOf(week))} free={free} wish={wishDay} hours={home.center.operating_hours} />
          <Stack direction="row" sx={{ alignItems: 'center', gap: 1, mt: 2 }}>
            <Typography id="booking-method" sx={{ fontWeight: 700, fontSize: 15, width: 76, flexShrink: 0 }}>{t('booking.method')}</Typography>
            <ToggleButtonGroup exclusive value={method} aria-labelledby="booking-method" onChange={(_, v: SessionMethod | null) => { if (v) setMethod(v) }} sx={{ gap: 1 }}>
              {SESSION_METHODS.map((m) => (
                <ToggleButton key={m} value={m} sx={{
                  width: 120, height: 44, fontSize: 15, fontWeight: 600, color: 'text.primary', border: `1px solid ${tokens.surface[300]} !important`, borderRadius: `${tokens.radius.control} !important`,
                  '&.Mui-selected, &.Mui-selected:hover': { bgcolor: tokens.teal[50], color: tokens.teal[700], border: `2px solid ${tokens.teal[700]} !important` },
                }}>{methodLabel(m)}</ToggleButton>
              ))}
            </ToggleButtonGroup>
          </Stack>
        </Box>
      </Stack>
      {asking && at && method && (
        <ConfirmBookingDialog session={s} center={home.center} scheduledAt={at} duration={duration} method={method} booked={booked} free={free} onCheck={reload} onClose={() => setAsking(false)} onDone={onConfirmed} onReload={onReload} />
      )}
    </Stack>
  )
}
