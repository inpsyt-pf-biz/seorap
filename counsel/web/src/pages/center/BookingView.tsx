import { useState } from 'react'
import { Box, Button, Divider, Stack, Typography, useMediaQuery, useTheme } from '@mui/material'
import LockOutlinedIcon from '@mui/icons-material/LockOutlined'
import { birthText, contactBy, durationText, fitText, isoDayText, maxDuration, preferredMethodText, rangeText, dayText, splitSchedule, visitText } from '@counsel-core/booking.ts'
import { t } from '@counsel-core/copy.ko.ts'
import { methodLabel } from '@counsel-core/sessions.ts'
import { LengthChoice, MethodChoice } from '../../components/center/choices'
import ConfirmBookingDialog from '../../components/center/ConfirmBookingDialog'
import DayTimePicker from '../../components/center/DayTimePicker'
import DeclineDialog from '../../components/center/DeclineDialog'
import { guardianText } from '../../components/center/guardian'
import { MissedButton, MissedNotice, MissedText, useMissedCall } from '../../components/center/MissedCall'
import PhoneButton, { Guardian } from '../../components/center/PhoneButton'
import { usePhone } from '../../components/center/usePhone'
import { BottomBar, Field, H2, PageHead, Row, Slot, Sub } from '../../components/center/ui'
import WeekGrid from '../../components/center/WeekGrid'
import type { CenterRequestDetail } from '../../lib/api'
import { tokens } from '../../theme/admin'
import { useHeight } from './centerHome'
import { usePlan } from './usePlan'

type Props = {
  session: CenterRequestDetail
  onConfirmed: () => Promise<void>
  onDeclined: () => void
  // 전화 기록을 남겼거나 되돌렸다. 고르던 시간은 그대로 두고 다시 읽는다
  onCalled: () => Promise<void>
  onReload: () => void
}

// 고객과 통화하면서 시간을 정하는 화면. PC 에서는 왼쪽에 전화할 때 볼 것, 오른쪽에 한 주 시간표. 휴대폰에서는 위에서 아래로 놓는다
export default function BookingView({ session: s, onConfirmed, onDeclined, onCalled, onReload }: Props) {
  const phone = usePhone()
  const plan = usePlan(s)
  const missed = useMissedCall(s.id, onCalled)
  const { pick, at, duration, method, free, wish: wishDay } = plan
  const [open, setOpen] = useState<'confirm' | 'decline' | null>(null)
  const { available, call, wish } = splitSchedule(s.preferred_schedule, s.preferred_method, s.seq)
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
  const max = pick ? maxDuration(pick.minutes) : undefined

  // 전화할 때 볼 것. PC 는 이름 아래에 내용, 휴대폰은 이름 옆에 내용을 둔다
  const facts = (Line: typeof Row) => (
    <>
      <Line label={t(phone ? 'todo.callTime' : 'booking.callTime')}>{call}</Line>
      <Line label={t('centerApp.guardianPlain')}>{guardianText(s) && <Guardian contact={s} />}</Line>
      <Line label={t(phone ? 'todo.wish' : 'booking.wish')}>{wish}</Line>
      <Line label={t('todo.available')}>{available}</Line>
      <Line label={t('todo.counsel')}>{[s.product_name, preferredMethodText(s.preferred_method)].filter(Boolean).join(', ')}</Line>
      <Line label={t('booking.birth')}>{birthText(s.client_birth)}</Line>
    </>
  )
  const locked = (
    <Stack direction="row" sx={{ gap: 0.75, mt: 1, color: 'text.secondary' }}>
      <LockOutlinedIcon sx={{ fontSize: 18, mt: '2px' }} />
      <Sub>{t('booking.locked')}</Sub>
    </Stack>
  )
  const decline = (
    <Button color="inherit" onClick={() => setOpen('decline')} sx={{ alignSelf: 'flex-start', px: 0, mt: 0.5, fontSize: 14, color: 'text.secondary', textDecoration: 'underline', textUnderlineOffset: '3px', '&:hover': { bgcolor: 'transparent', textDecoration: 'underline' } }}>{t('decline.open')}</Button>
  )
  const confirm = <Button variant="contained" disabled={!at || !method} onClick={() => setOpen('confirm')} sx={{ height: { xs: 52, md: 44 }, flexShrink: 0 }}>{t('booking.confirm')}</Button>

  const onPhone = () => (
    <Box>
      <PageHead name={s.client_name} status={s.status} seq={s.seq} seqCount={s.seq_count} />
      <Stack direction="row" sx={{ gap: 1, mt: 2, flexWrap: 'wrap' }}>
        <PhoneButton contact={s} full />
        <MissedButton call={missed} />
      </Stack>
      <Box sx={{ mt: 1 }}><MissedText s={s} stacked /></Box>
      <Box sx={{ bgcolor: tokens.surface[50], borderRadius: tokens.radius.control, px: 1.75, py: 1.25, mt: 1.5, mb: 2.5 }}>
        <Row label={t('booking.dueLabel')}>{due && (due.late ? <Box component="span" sx={{ color: tokens.tone.caution.fg }}>{t('todo.late')}</Box> : t('booking.dueShort', { date: due.date }))}</Row>
        {facts(Row)}
        <Row label={t('phone.note')}>{s.note}</Row>
      </Box>
      <DayTimePicker plan={plan} />
      <Stack spacing={2} sx={{ borderTop: `1px solid ${tokens.surface[200]}`, pt: 2, mt: 0.5, mb: 2 }}>
        <Box>
          <Box sx={{ mb: 1 }}><H2>{t('booking.duration')}</H2></Box>
          <LengthChoice wide value={duration} onChange={plan.setLength} max={max} />
        </Box>
        <Box>
          <Box id="booking-method" sx={{ mb: 1 }}><H2>{t('booking.method')}</H2></Box>
          <MethodChoice wide labelledBy="booking-method" value={method} onChange={plan.setMethod} />
        </Box>
      </Stack>
      <Sub>{t('booking.outside')}{plan.center.operating_hours && <><br />{t('booking.hours', { hours: plan.center.operating_hours })}</>}</Sub>
      {locked}
      {decline}
      <BottomBar>
        <Box sx={{ flex: 1, minWidth: 0 }} aria-live="polite">
          {pick ? (
            <>
              <Sub sx={method ? undefined : { color: tokens.tone.caution.fg, fontWeight: 600 }}>{[dayText(pick.day), durationText(duration), methodLabel(method) || t('booking.slotNoMethod')].join(', ')}</Sub>
              <Typography sx={{ fontWeight: 700, fontSize: 18, lineHeight: 1.35, color: tokens.teal[900] }}>{rangeText(pick.minutes, duration)}</Typography>
            </>
          ) : <Typography sx={{ color: 'text.secondary' }}>{t('phone.none')}</Typography>}
        </Box>
        {confirm}
      </BottomBar>
    </Box>
  )

  const onPc = () => (
    <Stack spacing={2}>
      <PageHead name={s.client_name} status={s.status} seq={s.seq} seqCount={s.seq_count} right={
        <Sub>{due ? t(due.late ? 'booking.late' : 'booking.due', { date: due.date }) : t('todo.submitted', { date: isoDayText(s.submitted_at) })}</Sub>
      } />
      {/* 저녁 시간을 고르느라 아래로 내려가도 고른 시간과 확정 버튼이 보이게 붙여 둔다 */}
      <Box ref={bar} sx={{ position: 'sticky', top: 0, zIndex: 2, bgcolor: tokens.surface[0], py: 1 }}>
        <Slot state={at ? 'pick' : 'none'}
          main={at ? visitText(at, duration, method) : t('booking.slotNone')}
          sub={help} right={<><LengthChoice value={duration} onChange={plan.setLength} max={max} />{confirm}</>} />
      </Box>
      <Stack direction={{ xs: 'column', lg: 'row' }} sx={{ gap: 3 }}>
        <Box sx={{ width: { lg: 256 }, flexShrink: 0, position: { lg: 'sticky' }, top: barHeight + 12, alignSelf: { lg: 'flex-start' } }}>
          <Box sx={{ display: 'flex', flexDirection: { md: 'row', lg: 'column' }, gap: 1, maxWidth: { md: 420 } }}>
            <Stack direction="row" sx={{ flex: { md: 1, lg: 'none' } }}><PhoneButton contact={s} full /></Stack>
            <MissedButton call={missed} />
          </Box>
          <Box sx={{ mt: 1 }}><MissedText s={s} stacked /></Box>
          <Box sx={{ mt: 0.5, display: { md: 'grid', lg: 'block' }, gridTemplateColumns: '1fr 1fr', columnGap: 3 }}>
            {facts(Field)}
            <Field label={t('todo.note')} text>{s.note}</Field>
          </Box>
          {locked}
          {decline}
        </Box>
        <Divider orientation="vertical" flexItem sx={{ display: { xs: 'none', lg: 'block' } }} />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <WeekGrid title={t('booking.pick')} plan={plan} stickyTop={barHeight} />
          <Stack direction="row" sx={{ alignItems: 'center', gap: 1, mt: 2 }}>
            <Typography id="booking-method" sx={{ fontWeight: 700, fontSize: 15, width: 76, flexShrink: 0 }}>{t('booking.method')}</Typography>
            <MethodChoice labelledBy="booking-method" value={method} onChange={plan.setMethod} />
          </Stack>
        </Box>
      </Stack>
    </Stack>
  )

  // 폭이 바뀌어도 열어 둔 창과 안내가 닫히지 않게 두 모양 바깥에 둔다
  return (
    <>
      {phone ? onPhone() : onPc()}
      {open === 'confirm' && at && method && <ConfirmBookingDialog session={s} plan={plan} at={at} method={method} onClose={() => setOpen(null)} onDone={onConfirmed} onReload={onReload} />}
      {open === 'decline' && <DeclineDialog session={s} onClose={() => setOpen(null)} onDone={onDeclined} onReload={onReload} />}
      <MissedNotice call={missed} />
    </>
  )
}
