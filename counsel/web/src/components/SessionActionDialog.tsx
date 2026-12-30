import { useState } from 'react'
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, Typography } from '@mui/material'
import { formatKstDateTime } from '@seorap-core/time.ts'
import { DEFAULT_DURATION, DURATIONS, durationText, sessionWhen } from '@counsel-core/booking.ts'
import { t, type CopyKey } from '@counsel-core/copy.ko.ts'
import { isStale, toCounselError, type CounselError } from '@counsel-core/errors.ts'
import {
  NEEDS_REASON, NEEDS_SCHEDULE, SESSION_METHODS, actionLabel, allowedActions, kstLocalToIso, methodLabel, validateSessionAction,
  type SessionAction, type SessionActionErrors, type SessionMethod,
} from '@counsel-core/sessions.ts'
import { updateSession, type SessionDetail } from '../lib/api'
import ReloadedNote from './ReloadedNote'
import SaveError from './SaveError'

type Props = {
  session: SessionDetail
  action: SessionAction
  onClose: () => void
  // 저장한 뒤 상세를 다시 읽는다. 다 읽을 때까지 버튼을 막아 같은 일을 두 번 보내지 않는다
  onDone: (message: string) => Promise<void>
  // 회차만 새로 불러온다. 창과 적던 글은 그대로 남는다
  onReload: () => Promise<SessionDetail>
  center: string | null
}

const toLocal = (iso: string | null) => (iso ? formatKstDateTime(iso).replace(' ', 'T') : '')
// 창을 열 때 일시, 길이, 방식 칸에 채워 두는 값
const filled = (s: SessionDetail, action: SessionAction) => ({
  at: action === 'reschedule' ? toLocal(s.scheduled_at) : '',
  duration: (action === 'reschedule' && s.duration_min) || DEFAULT_DURATION,
  method: (s.method === 'offline' || s.method === 'online' ? s.method : '') as SessionMethod | '',
})

// 상담 한 회차의 진행을 바꾸는 창. 예약 확정·변경은 예약 일시를, 변경·불가·취소는 사유를 받는다.
export default function SessionActionDialog({ session, center, action, onClose, onDone, onReload }: Props) {
  const needsSchedule = NEEDS_SCHEDULE.includes(action)
  const needsReason = NEEDS_REASON.includes(action)
  const first = filled(session, action)
  const [scheduledAt, setScheduledAt] = useState(first.at)
  const [duration, setDuration] = useState(first.duration)
  const [method, setMethod] = useState(first.method)
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState<SessionActionErrors>({})
  const [error, setError] = useState<CounselError | null>(null)
  const [busy, setBusy] = useState(false)
  const [reloaded, setReloaded] = useState(false)
  const allowed = allowedActions(session.status).includes(action)

  const submit = async () => {
    const found = validateSessionAction({ action, scheduledAt, duration, method, reason })
    setErrors(found)
    setError(null)
    if (Object.keys(found).length > 0) return
    setBusy(true)
    try {
      await updateSession(session.id, session.version, action, needsSchedule ? kstLocalToIso(scheduledAt) : null, needsSchedule ? duration : null, needsSchedule ? method || null : null, reason)
      await onDone(t('session.done', { action: actionLabel(action) }))
    } catch (e) {
      setError(toCounselError(e))
      setBusy(false)
    }
  }

  // 담당자가 고친 칸은 불러오는 사이에 고친 것까지 그대로 두고, 손대지 않은 칸만 새로 불러온 예약에 맞춘다
  const reload = async () => {
    const next = filled(await onReload(), action)
    setScheduledAt((v) => (v === first.at ? next.at : v))
    setDuration((v) => (v === first.duration ? next.duration : v))
    setMethod((v) => (v === first.method ? next.method : v))
    setError(null)
    setReloaded(true)
  }

  // 일시와 길이는 고치는 대로 견줘, 저장을 누르기 전에 끝나는 시각이나 잘못된 곳을 보인다
  const now = validateSessionAction({ action, scheduledAt, duration, method, reason })

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="xs">
      <DialogTitle>{t('session.dialog.title', { action: actionLabel(action), n: session.seq })}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography variant="body2" color="text.secondary">{t(`session.help.${action}` as CopyKey)}</Typography>
          <SaveError error={error} onReload={reload} />
          {reloaded && !error && <ReloadedNote session={session} center={center} allowed={allowed} />}
          {needsSchedule && (
            <>
              <TextField type="datetime-local" label={t('session.field.scheduledAt')} value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)}
                error={!!errors.scheduledAt} helperText={errors.scheduledAt ? t(errors.scheduledAt) : undefined} slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: '2099-12-31T23:59' } }} />
              <TextField select label={t('session.field.duration')} value={duration} onChange={(e) => setDuration(Number(e.target.value))}
                error={!!now.duration} helperText={now.duration ? t(now.duration) : now.scheduledAt ? undefined : sessionWhen(kstLocalToIso(scheduledAt), duration)}>
                {DURATIONS.map((x) => <MenuItem key={x} value={x}>{durationText(x)}</MenuItem>)}
              </TextField>
              <TextField select label={t('session.dialog.method')} value={method} onChange={(e) => setMethod(e.target.value as SessionMethod | '')}>
                <MenuItem value="">{t('session.dialog.methodNone')}</MenuItem>
                {SESSION_METHODS.map((m) => <MenuItem key={m} value={m}>{methodLabel(m)}</MenuItem>)}
              </TextField>
            </>
          )}
          <TextField label={t(needsReason ? 'session.dialog.reason' : 'session.dialog.note')} value={reason} onChange={(e) => setReason(e.target.value)}
            required={needsReason} multiline minRows={2} error={!!errors.reason} helperText={errors.reason ? t(errors.reason) : undefined}
            slotProps={{ htmlInput: { maxLength: 500 } }} />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>{t('session.dialog.close')}</Button>
        <Button variant="contained" color={action === 'cancel' || action === 'unable' ? 'error' : 'primary'} disabled={busy || isStale(error) || !allowed} onClick={() => void submit()}>
          {actionLabel(action)}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
