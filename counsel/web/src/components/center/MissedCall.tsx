import { useState } from 'react'
import { Alert, Box, Button, Portal, Snackbar } from '@mui/material'
import PhoneMissedIcon from '@mui/icons-material/PhoneMissedOutlined'
import { callWhen } from '@counsel-core/booking.ts'
import { t } from '@counsel-core/copy.ko.ts'
import { errorText, toCounselError, type CounselError } from '@counsel-core/errors.ts'
import { logMissedCall, undoMissedCall } from '../../lib/api'
import { tokens } from '../../theme/admin'
import { usePhone } from './usePhone'

type Missed = { missed_calls: number; missed_at: string | null }

// '1번 전화했는데 안 받으셨어요. 오늘 오후 12시 20분'
export function MissedText({ s, stacked }: { s: Missed; stacked?: boolean }) {
  if (!s.missed_calls || !s.missed_at) return null
  const when = callWhen(s.missed_at, new Date())
  return (
    <Box sx={{ fontSize: 14, fontWeight: 600, color: tokens.tone.caution.fg }}>
      {t('call.count', { n: s.missed_calls })}{stacked ? <Box sx={{ fontSize: 13, fontWeight: 400, color: 'text.secondary' }}>{when}</Box> : `. ${when}`}
    </Box>
  )
}

// 전화를 안 받으셨을 때 누르면 묻지 않고 바로 남기고, 잘못 눌렀으면 안내에서 되돌린다.
// 단추의 자리는 휴대폰과 PC 가 다르므로, 폭이 바뀌어도 안내가 남게 값은 화면이 갖고 있는다
export function useMissedCall(id: string, onChange: () => Promise<void>) {
  const [busy, setBusy] = useState(false)
  // 방금 남긴 기록. 되돌리면 안내만 바뀐다
  const [last, setLast] = useState<{ event: number; undone: boolean } | null>(null)
  const [error, setError] = useState<CounselError | null>(null)

  const run = async (work: () => Promise<{ event: number; undone: boolean }>) => {
    setBusy(true)
    setError(null)
    try {
      setLast(await work())
    } catch (e) {
      setError(toCounselError(e))
    }
    await onChange()
    setBusy(false)
  }
  return {
    busy, last, error, close: () => setLast(null),
    log: () => void run(async () => ({ event: await logMissedCall(id), undone: false })),
    undo: (event: number) => void run(async () => { await undoMissedCall(id, event); return { event, undone: true } }),
  }
}
type Call = ReturnType<typeof useMissedCall>

export function MissedButton({ call: { busy, error, log } }: { call: Call }) {
  const phone = usePhone()
  return (
    <>
      <Button variant="outlined" color="inherit" disabled={busy} startIcon={phone ? undefined : <PhoneMissedIcon />} onClick={log}
        sx={{ whiteSpace: 'nowrap', bgcolor: tokens.surface[0], borderColor: tokens.surface[300], height: { xs: 52, md: 44 }, px: { xs: 1.5, md: 2 }, fontSize: { xs: 14, md: 15 } }}>{t('call.missed')}</Button>
      {error && <Alert severity="error" sx={{ width: '100%' }}>{errorText(error)}</Alert>}
    </>
  )
}

export function MissedNotice({ call: { busy, last, close, undo } }: { call: Call }) {
  return (
    <Portal>
      <Snackbar key={last ? `${last.event}${last.undone}` : 'none'} open={!!last} autoHideDuration={last?.undone ? 3000 : 8000} onClose={(_, why) => { if (why !== 'clickaway') close() }}
        message={t(last?.undone ? 'call.undone' : 'call.saved')} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        action={last && !last.undone ? <Button size="small" disabled={busy} onClick={() => undo(last.event)} sx={{ color: tokens.amber[500], fontWeight: 700 }}>{t('call.undo')}</Button> : undefined}
        sx={{ bottom: { xs: 'calc(96px + env(safe-area-inset-bottom))', md: 24 } }} />
    </Portal>
  )
}
