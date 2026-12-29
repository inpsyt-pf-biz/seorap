import { useState, type ReactNode } from 'react'
import { Box, Button, Divider, Stack, Typography } from '@mui/material'
import CheckCircleIcon from '@mui/icons-material/CheckCircle'
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked'
import { EXAM_DUE_DAYS, birthText, bookingWhen, changeUntil, sessionWhen, splitSchedule, testDue, visitText } from '@counsel-core/booking.ts'
import { t, type CopyKey } from '@counsel-core/copy.ko.ts'
import { methodLabel } from '@counsel-core/sessions.ts'
import { guardianText } from '../../components/center/guardian'
import PhoneButton, { Guardian } from '../../components/center/PhoneButton'
import RescheduleDialog from '../../components/center/RescheduleDialog'
import { usePhone } from '../../components/center/usePhone'
import { Field, H2, PageHead, Slot, Sub } from '../../components/center/ui'
import type { CenterBookedDetail, CenterEvent } from '../../lib/api'
import { tokens } from '../../theme/admin'
import { useCenterHome } from './centerHome'

// 기록 한 줄. 센터가 한 일과 인싸이트가 한 일을 나눠 적는다. missed: 몇 번째로 안 받으신 전화인지
function eventText(e: CenterEvent, missed: number): string | null {
  const when = visitText(e.to_scheduled_at, e.to_duration_min, e.to_method)
  if (e.kind === 'assigned' || e.kind === 'reassigned') return t('visit.log.requested')
  if (e.kind === 'missed_call') return t('visit.log.missed', { n: missed })
  if (e.kind === 'rescheduled') return t(e.by_center ? 'visit.log.rescheduledCenter' : 'visit.log.rescheduled', { when })
  if (e.to_status === 'confirmed') return t(e.by_center ? 'visit.log.confirmedCenter' : 'visit.log.confirmedHq', { when })
  if (e.to_status === 'completed') return t('visit.log.completed')
  return null
}

type Props = { session: CenterBookedDetail; onChanged: () => Promise<void>; onReload: () => void }

// 예약이 확정된 상담. 신청한 이유와 상담 주제, 검사 상태를 보고 상담을 준비하고, 일정이 바뀌면 여기서 바꾼다
export default function VisitView({ session: s, onChanged, onReload }: Props) {
  const { home } = useCenterHome()
  const phone = usePhone()
  const [changing, setChanging] = useState(false)
  // 상담이 끝났거나 바꿀 수 있는 때가 지났으면 안내할 것이 없다
  const place = s.status === 'confirmed' && s.method === 'offline' ? home.center.address : null
  const until = s.status === 'confirmed' && s.scheduled_at ? changeUntil(s.scheduled_at, new Date()) : null
  const left = s.tests.filter((x) => x.exam_status !== 'completed').length
  const due = s.status === 'confirmed' && left > 0 && s.scheduled_at ? testDue(s.scheduled_at, new Date()) : null
  const sameName = (name: string) => s.tests.filter((x) => x.test_name === name).length > 1
  const method = methodLabel(s.method)
  // 센터가 정한 일정에만 '공유했어요'를 붙인다. 인싸이트가 정한 일정은 공유할 것이 없다. 기록은 최근 것부터다
  const byCenter = s.events.find((e) => e.kind === 'rescheduled' || e.to_status === 'confirmed')?.by_center
  const missed = s.events.filter((e) => e.kind === 'missed_call').map((e) => e.id).reverse()

  const client = (
    <Box>
      <H2>{t('visit.client')}</H2>
      <Field label={t('visit.phone')}>{s.client_phone}</Field>
      <Field label={t('booking.callTime')}>{splitSchedule(s.preferred_schedule, s.preferred_method, s.seq).call}</Field>
      <Field label={t('centerApp.guardianPlain')}>{guardianText(s) && <Guardian contact={s} />}</Field>
      <Field label={t('booking.birth')}>{birthText(s.client_birth)}</Field>
      <Field label={t('todo.counsel')}>{s.product_name}</Field>
      <Field label={t('todo.note')} text>{s.note}</Field>
    </Box>
  )
  const tests = s.tests.length > 0 && (
    <Box>
      <H2>{t('visit.tests')}</H2>
      {s.tests.map((x, i) => (
        <Stack key={i} direction="row" sx={{ alignItems: 'center', gap: 1, pt: 1 }}>
          {x.exam_status === 'completed'
            ? <CheckCircleIcon sx={{ fontSize: 20, color: tokens.teal[700] }} />
            : <RadioButtonUncheckedIcon sx={{ fontSize: 20, color: tokens.surface[300] }} />}
          <Typography variant="body2" sx={{ flex: 1, fontWeight: 600 }}>{sameName(x.test_name) && x.unit_no ? t('visit.testUnit', { name: x.test_name, n: x.unit_no }) : x.test_name}</Typography>
          <Sub>{t(`visit.testStatus.${x.exam_status}` as CopyKey)}</Sub>
        </Stack>
      ))}
      {due && <Sub sx={{ mt: 1 }}>{t('visit.testDue', { n: EXAM_DUE_DAYS, date: due })}</Sub>}
    </Box>
  )
  const story = (
    <Box>
      <H2>{t('visit.application')}</H2>
      <Field label={t('visit.reason')} text>{s.reason}</Field>
      <Field label={t('visit.expectation')} text>{s.expectation}</Field>
      <Field label={t('visit.topic')}>{s.counsel_field}</Field>
      <Field label={t('visit.together')}>{s.together}</Field>
      {!(s.reason || s.expectation || s.counsel_field || s.together) && <Sub sx={{ py: 1 }}>{t('visit.applicationEmpty')}</Sub>}
    </Box>
  )
  const told = (place || until) && (
    <Box sx={{ flex: 1, minWidth: 0 }}>
      <H2>{t('visit.told')}</H2>
      <Field label={t('visit.place')}>{place}</Field>
      <Field label={t('visit.changeUntil')}>{until && t('visit.until', { when: until })}</Field>
    </Box>
  )
  const log = (
    <Box sx={{ flex: 1, minWidth: 0 }}>
      <H2>{t('visit.log')}</H2>
      {s.events.map((e) => ({ e, text: eventText(e, missed.indexOf(e.id) + 1) })).filter((x) => x.text).map(({ e, text }) => (
        <Box key={e.id} sx={{ pt: 1.25 }}>
          <Sub sx={{ fontSize: 13 }}>{bookingWhen(e.at)}</Sub>
          <Typography variant="body2" sx={{ fontWeight: 500 }}>{text}</Typography>
        </Box>
      ))}
    </Box>
  )

  const buttons = (
    <>
      <PhoneButton contact={s} call full={phone} />
      {s.status === 'confirmed' && <Button variant="outlined" onClick={() => setChanging(true)} sx={{ flex: phone ? 1 : undefined, whiteSpace: 'nowrap', bgcolor: tokens.surface[0], '&:hover': { bgcolor: tokens.surface[50] } }}>{t('change.open')}</Button>}
    </>
  )
  const blocks: ReactNode[] = [client, story, tests, told, log].filter(Boolean)
  return (
    <Stack useFlexGap spacing={phone ? 2 : 2.25}>
      <PageHead name={s.client_name} status={s.status} seq={s.seq} seqCount={s.seq_count} />
      <Slot state="done" small={phone} main={s.scheduled_at ? sessionWhen(s.scheduled_at, s.duration_min) : t('center.empty')}
        sub={method && byCenter ? t('visit.shared', { method }) : method} right={phone ? undefined : buttons} />
      {phone ? (
        <>
          <Stack direction="row" sx={{ gap: 1 }}>{buttons}</Stack>
          <Stack divider={<Divider />} spacing={2}>{blocks.map((x, i) => <Box key={i}>{x}</Box>)}</Stack>
        </>
      ) : (
        <Stack direction="row" sx={{ gap: 3.5, pt: 0.5 }}>
          <Stack divider={<Divider />} spacing={1.5} sx={{ width: 270, flexShrink: 0 }}>{client}{tests}</Stack>
          <Divider orientation="vertical" flexItem />
          <Stack divider={<Divider />} spacing={1.5} sx={{ flex: 1, minWidth: 0 }}>
            {story}
            <Stack direction={{ xs: 'column', lg: 'row' }} sx={{ gap: 3 }}>{told}{log}</Stack>
          </Stack>
        </Stack>
      )}
      {changing && <RescheduleDialog session={s} onClose={() => setChanging(false)} onDone={onChanged} onReload={onReload} />}
    </Stack>
  )
}
