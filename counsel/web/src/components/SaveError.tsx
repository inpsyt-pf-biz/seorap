import { useState } from 'react'
import { Alert, Button, type SxProps, type Theme } from '@mui/material'
import { t } from '@counsel-core/copy.ko.ts'
import { errorText, isStale, type CounselError } from '@counsel-core/errors.ts'

type Props = { error: CounselError | null; onReload: () => void | Promise<void>; sx?: SxProps<Theme> }

// 저장하지 못한 까닭. 그사이 다른 사람이 건을 바꿨으면 새로 불러오는 단추를 함께 보인다
export default function SaveError({ error, onReload, sx }: Props) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  if (!error) return null
  const stale = isStale(error)
  const reload = async () => {
    setBusy(true)
    setFailed(false)
    try {
      await onReload()
    } catch {
      setFailed(true)
    }
    setBusy(false)
  }
  return (
    <Alert severity="error" sx={sx} action={stale ? <Button size="small" color="inherit" disabled={busy} onClick={() => void reload()}>{t('booking.reload')}</Button> : undefined}>
      {!stale ? errorText(error) : t(failed ? 'booking.reloadFailed' : 'booking.stale')}
    </Alert>
  )
}
