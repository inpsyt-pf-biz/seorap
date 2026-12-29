import { useEffect, useId, useState } from 'react'
import { Alert, Box, Button, Dialog, DialogContent, Divider, IconButton, Stack, Typography } from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import { bookingWarnings, changeUntil, maxDuration, testDue, tidyWhen, visitText } from '@counsel-core/booking.ts'
import { t } from '@counsel-core/copy.ko.ts'
import { errorText, isStale, toCounselError, type CounselError } from '@counsel-core/errors.ts'
import { rescheduleCenterSession, type CenterBookedDetail } from '../../lib/api'
import { usePlan } from '../../pages/center/usePlan'
import { tokens } from '../../theme/admin'
import { LengthChoice, MethodChoice, ReasonChoice } from './choices'
import DayTimePicker from './DayTimePicker'
import { SayBox, WarnBox } from './notes'
import { usePhone } from './usePhone'
import { Sub } from './ui'
import WeekGrid from './WeekGrid'

const WHY = [t('change.why.client'), t('change.why.center'), t('change.why.mistake')]

// 확정한 예약을 바꾼다. 지금 일정에서 시작해 날짜, 길이, 방식 가운데 달라진 것이 있고 이유를 고르면 저장할 수 있다
export default function RescheduleDialog({ session, onClose, onDone, onReload }: { session: CenterBookedDetail; onClose: () => void; onDone: () => Promise<void>; onReload: () => void }) {
  const phone = usePhone()
  // 창을 연 때의 내용을 붙잡아 둔다. 그사이 다른 사람이 일정을 바꿨으면 저장할 때 걸려, 바뀐 일정을 모르고 덮지 않는다
  const [s] = useState(session)
  const plan = usePlan(s)
  const { at, duration, method, current, pick, reload } = plan
  const [why, setWhy] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<CounselError | null>(null)
  const [titleId, methodId, warnId] = [useId(), useId(), useId()]
  // 통화하는 사이 다른 직원이 잡은 상담이 보이게 창을 열 때 다시 읽는다
  useEffect(() => { void reload() }, [reload])

  const same = !!at && !!current && Date.parse(at) === Date.parse(s.scheduled_at!) && duration === current.duration && method === (s.method ?? '')
  const next = at && !same ? at : null
  const now = new Date()
  const warnings = next ? bookingWarnings({ at: next, duration, free: plan.free, booked: plan.booked, testsPending: s.tests_pending }, now) : []
  const [due, change] = next ? [testDue(next, now), changeUntil(next, now)] : [null, null]
  const say = next ? [
    s.tests_pending && (due ? t('booking.sayTest', { date: due }) : t('booking.sayTestSoon')),
    change && t('change.sayAgain', { date: change }),
    method === 'offline' && s.method !== 'offline' && plan.center.address && t('booking.sayPlace', { address: plan.center.address }),
  ].filter((x): x is string => !!x) : []
  const stale = isStale(error)
  // 바꿀 일정을 골랐는데 아직 저장할 수 없으면 무엇이 빠졌는지 알린다
  const missing = !next ? null : !method ? t('booking.slotNoMethod') : !why ? t('change.whyNone') : null

  const submit = async () => {
    if (!next || !method) return
    setBusy(true)
    setError(null)
    try {
      await rescheduleCenterSession(s.id, s.version, { scheduledAt: next, duration, method }, why)
    } catch (e) {
      setError(toCounselError(e))
      setBusy(false)
      return
    }
    await onDone()
  }

  const compare = (
    <Box sx={{ bgcolor: tokens.surface[50], borderRadius: tokens.radius.control, px: 2, py: 1.5 }} aria-live="polite">
      <Sub>{t('change.now')}</Sub>
      <Typography sx={{ fontWeight: 600 }}>{tidyWhen(visitText(s.scheduled_at, s.duration_min, s.method))}</Typography>
      <Sub sx={{ mt: 1.25 }}>{t('change.to')}</Sub>
      <Typography sx={{ fontWeight: 700, fontSize: next ? 17 : 15, color: next ? tokens.teal[700] : 'text.secondary', minHeight: '3em' }}>{next ? tidyWhen(visitText(next, duration, method)) : t('change.toNone')}</Typography>
    </Box>
  )
  const lengths = (
    <Box>
      <Typography sx={{ fontWeight: 700, fontSize: 15, mb: 1 }}>{t('booking.duration')}</Typography>
      <LengthChoice wide value={duration} onChange={plan.setLength} max={pick ? maxDuration(pick.minutes) : undefined} />
    </Box>
  )
  const methods = (
    <Box>
      <Typography id={methodId} sx={{ fontWeight: 700, fontSize: 15, mb: 1 }}>{t('booking.method')}</Typography>
      <MethodChoice wide labelledBy={methodId} value={method} onChange={plan.setMethod} />
    </Box>
  )
  const reasons = (
    <Box>
      <Typography sx={{ fontWeight: 700, fontSize: 15, mb: 1 }}>{t('change.why')}</Typography>
      <ReasonChoice label={t('change.why')} options={WHY} value={why} onChange={setWhy} />
    </Box>
  )
  // 알려 줄 일은 고르는 곳 가까이에 둔다. PC 는 바꿀 일정 바로 아래, 휴대폰은 저장 단추 가까이
  const warn = <WarnBox id={warnId} items={warnings} />
  const ending = <><SayBox items={say} /><Sub>{t('change.after')}</Sub></>
  const alert = error && <Alert severity="error" action={stale ? <Button size="small" color="inherit" onClick={onReload}>{t('booking.reload')}</Button> : undefined}>{stale ? t('booking.stale') : errorText(error)}</Alert>
  const save = <Button variant="contained" fullWidth={phone} disabled={!next || !method || !why || busy || stale} aria-describedby={warnings.length ? warnId : undefined} onClick={() => void submit()} sx={{ height: { xs: 52, md: 44 } }}>{t('change.submit')}</Button>

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullScreen={phone} fullWidth maxWidth={false} aria-labelledby={titleId} slotProps={{ paper: { sx: phone ? { borderRadius: 0 } : { maxWidth: 1100 } } }}>
      <Stack direction={phone ? 'row-reverse' : 'row'} sx={{ alignItems: 'center', justifyContent: phone ? 'flex-end' : undefined, px: { xs: 1, md: 3 }, height: 60, flexShrink: 0, borderBottom: `1px solid ${tokens.surface[200]}` }}>
        <Typography id={titleId} variant="h6" component="h2" noWrap sx={{ flex: 1, minWidth: 0 }}>{s.client_name ? t('change.title', { name: s.client_name }) : t('change.titleNoName')}</Typography>
        <IconButton aria-label={t('session.dialog.close')} disabled={busy} onClick={onClose}><CloseIcon /></IconButton>
      </Stack>
      <DialogContent sx={{ px: { xs: 2, md: 3 }, py: 2 }}>
        {phone ? (
          <Stack spacing={2.5}>
            {compare}
            <DayTimePicker plan={plan} />
            {lengths}{methods}{reasons}{warn}{ending}
            <Sub>{t('booking.outside')}</Sub>
          </Stack>
        ) : (
          <Stack direction="row" sx={{ gap: 3 }}>
            <Stack sx={{ width: 300, flexShrink: 0, gap: 2.5 }}>{compare}{warn}{lengths}{methods}{reasons}{ending}</Stack>
            <Divider orientation="vertical" flexItem />
            <Box sx={{ flex: 1, minWidth: 0 }}><WeekGrid title={t('change.pick')} plan={plan} stickyTop={-16} /></Box>
          </Stack>
        )}
      </DialogContent>
      {/* 저장하지 못한 까닭은 단추 바로 위에 둔다. 내용 안에 두면 아래로 내려가 있을 때 보이지 않는다 */}
      <Box sx={{ px: { xs: 2, md: 3 }, pt: 1.5, pb: 'calc(12px + env(safe-area-inset-bottom))', flexShrink: 0, borderTop: `1px solid ${tokens.surface[200]}` }}>
        {alert && <Box sx={{ mb: 1.5 }}>{alert}</Box>}
        <Stack direction="row" sx={{ gap: 1, alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          {missing && <Sub sx={{ mr: { md: 1 }, width: { xs: '100%', md: 'auto' } }}>{missing}</Sub>}
          {!phone && <Button onClick={onClose} disabled={busy}>{t('session.dialog.close')}</Button>}
          {save}
        </Stack>
      </Box>
    </Dialog>
  )
}
