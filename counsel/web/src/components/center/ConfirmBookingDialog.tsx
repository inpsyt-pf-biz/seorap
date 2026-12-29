import { useState, type ReactNode } from 'react'
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material'
import CheckCircleIcon from '@mui/icons-material/CheckCircle'
import { bookingWarnings, bookingWhen, changeUntil, testDue, type Booked, type FreeTime } from '@counsel-core/booking.ts'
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
  method: SessionMethod
  booked: Booked[]
  free: FreeTime | null
  onClose: () => void
  onDone: () => Promise<void>
  // 그사이 인싸이트가 건을 바꿔 확정할 수 없을 때 최신 내용을 다시 읽는다
  onReload: () => void
}

const Point = ({ children }: { children: ReactNode }) => (
  <Stack direction="row" sx={{ gap: 1, py: 0.375 }}>
    <CheckCircleIcon sx={{ fontSize: 18, color: tokens.teal[700], mt: '2px' }} />
    <Typography variant="body2" sx={{ flex: 1 }}>{children}</Typography>
  </Stack>
)

// 확정하기 전에 한 번 더 보는 창. 통화 중에 고객에게 말할 내용과 확정하면 생기는 일을 보여 준다.
// 이미 지난 기한은 말하지 않는다.
export default function ConfirmBookingDialog({ session, center, scheduledAt, method, booked, free, onClose, onDone, onReload }: Props) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<CounselError | null>(null)
  const now = new Date()
  const due = testDue(scheduledAt, now)
  const change = changeUntil(scheduledAt, now)
  const warnings = bookingWarnings({ at: scheduledAt, free, booked, testsPending: session.tests_pending }, now)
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
      await confirmCenterSession(session.id, session.version, scheduledAt, method)
    } catch (e) {
      setError(toCounselError(e))
      setBusy(false)
      return
    }
    await onDone()
  }

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="sm">
      <DialogTitle>{session.client_name ? t('booking.dialogTitle', { name: session.client_name }) : t('booking.dialogTitleNoName')}</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          {error && <Alert severity="error" action={stale ? <Button size="small" color="inherit" onClick={onReload}>{t('booking.reload')}</Button> : undefined}>{stale ? t('booking.stale') : errorText(error)}</Alert>}
          <Slot small state="pick" main={`${bookingWhen(scheduledAt)}, ${methodLabel(method)}`} />
          {warnings.length > 0 && (
            <Box sx={{ bgcolor: tokens.tone.caution.bg, color: tokens.tone.caution.fg, borderRadius: tokens.radius.card, px: 2, py: 1.5 }}>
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
        <Button variant="contained" onClick={() => void submit()} disabled={busy || !!stale}>{t('booking.submit')}</Button>
      </DialogActions>
    </Dialog>
  )
}
