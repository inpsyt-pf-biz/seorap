import { useEffect, useId, useState, type ReactNode } from 'react'
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material'
import CheckCircleIcon from '@mui/icons-material/CheckCircle'
import { bookingWarnings, changeUntil, sessionWhen, testDue, type Booked, type FreeTime } from '@counsel-core/booking.ts'
import { t } from '@counsel-core/copy.ko.ts'
import { errorText, toCounselError, type CounselError } from '@counsel-core/errors.ts'
import { methodLabel, type SessionMethod } from '@counsel-core/sessions.ts'
import { confirmCenterSession, type CenterInfo, type CenterRequestDetail } from '../../lib/api'
import { tokens } from '../../theme/admin'
import { Slot } from './ui'

type Props = {
  session: CenterRequestDetail
  center: CenterInfo
  scheduledAt: string
  duration: number
  method: SessionMethod
  booked: Booked[]
  free: FreeTime | null
  // 잡힌 상담을 새로 읽는다
  onCheck: () => Promise<void>
  onClose: () => void
  onDone: () => Promise<void>
  // 그사이 인싸이트가 건을 바꿔 확정할 수 없을 때 최신 내용을 다시 읽는다
  onReload: () => void
}

// 잡힌 상담을 새로 읽는 동안 기다리는 시간. 연결이 느려도 확정을 막지 않는다
const CHECK_MS = 2500

const Point = ({ children }: { children: ReactNode }) => (
  <Stack direction="row" sx={{ gap: 1, py: 0.375 }}>
    <CheckCircleIcon sx={{ fontSize: 18, color: tokens.teal[700], mt: '2px' }} />
    <Typography variant="body2" sx={{ flex: 1 }}>{children}</Typography>
  </Stack>
)

// 확정하기 전에 한 번 더 보는 창. 통화 중에 고객에게 말할 내용과 확정하면 생기는 일을 보여 준다.
// 이미 지난 기한은 말하지 않는다.
export default function ConfirmBookingDialog({ session, center, scheduledAt, duration, method, booked, free, onCheck, onClose, onDone, onReload }: Props) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<CounselError | null>(null)
  const [checking, setChecking] = useState(true)
  const warnId = useId()
  // 통화하는 사이 같은 센터의 다른 직원이나 인싸이트가 일정을 바꿨을 수 있다. 창을 열 때 다시 읽어 겹치는지 본다
  useEffect(() => {
    let on = true
    const done = () => { if (on) setChecking(false) }
    const limit = setTimeout(done, CHECK_MS)
    void onCheck().then(done)
    return () => { on = false; clearTimeout(limit) }
  }, [onCheck])
  const now = new Date()
  const due = testDue(scheduledAt, now)
  const change = changeUntil(scheduledAt, now)
  const warnings = bookingWarnings({ at: scheduledAt, duration, free, booked, testsPending: session.tests_pending }, now)
  const say = [
    session.tests_pending && (due ? t('booking.sayTest', { date: due }) : t('booking.sayTestSoon')),
    change && t('booking.sayChange', { date: change }),
    method === 'offline' && center.address && t('booking.sayPlace', { address: center.address }),
  ].filter((x): x is string => !!x)
  const stale = error && ['VERSION_CONFLICT', 'INVALID_TRANSITION', 'NOT_FOUND'].includes(error.code)

  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      await confirmCenterSession(session.id, session.version, scheduledAt, duration, method)
    } catch (e) {
      setError(toCounselError(e))
      setBusy(false)
      return
    }
    await onDone()
  }

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="sm" aria-describedby={warnings.length ? warnId : undefined}>
      <DialogTitle>{session.client_name ? t('booking.dialogTitle', { name: session.client_name }) : t('booking.dialogTitleNoName')}</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          {error && <Alert severity="error" action={stale ? <Button size="small" color="inherit" onClick={onReload}>{t('booking.reload')}</Button> : undefined}>{stale ? t('booking.stale') : errorText(error)}</Alert>}
          <Slot small state="pick" main={`${sessionWhen(scheduledAt, duration)}, ${methodLabel(method)}`} />
          {warnings.length > 0 && (
            <Box id={warnId} sx={{ bgcolor: tokens.tone.caution.bg, color: tokens.tone.caution.fg, borderRadius: tokens.radius.card, px: 2, py: 1.5 }}>
              {warnings.map((x) => <Typography key={x} variant="body2" sx={{ fontWeight: 600 }}>{x}</Typography>)}
            </Box>
          )}
          {say.length > 0 && (
            <Box sx={{ bgcolor: tokens.tone.warm.bg, borderRadius: tokens.radius.card, p: 2 }}>
              <Typography sx={{ fontWeight: 700, color: tokens.tone.warm.fg, mb: 0.5 }}>{t('booking.say')}</Typography>
              {say.map((x) => <Typography key={x} variant="body2">{x}</Typography>)}
            </Box>
          )}
          <Box>
            <Typography variant="body2" sx={{ fontWeight: 700, mb: 0.5 }}>{t('booking.after')}</Typography>
            <Point>{t('booking.afterShare')}</Point>
            {session.tests_locked && <Point>{t('booking.afterTest')}</Point>}
          </Box>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>{t('booking.again')}</Button>
        <Button variant="contained" onClick={() => void submit()} disabled={busy || checking || !!stale}>{t('booking.submit')}</Button>
      </DialogActions>
    </Dialog>
  )
}
