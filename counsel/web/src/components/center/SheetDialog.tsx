import { useId, type ReactNode } from 'react'
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack } from '@mui/material'
import { t } from '@counsel-core/copy.ko.ts'
import { errorText, isStale, type CounselError } from '@counsel-core/errors.ts'
import { tokens } from '../../theme/admin'
import { usePhone } from './usePhone'

type Props = {
  title: string
  submit: string
  // 닫는 단추의 글
  cancel?: string
  busy: boolean
  disabled?: boolean
  error: CounselError | null
  onReload: () => void
  onClose: () => void
  onSubmit: () => void
  describedBy?: string
  children: ReactNode
}

// 센터가 저장하기 전에 한 번 더 보는 창. PC 에서는 가운데, 휴대폰에서는 아래에서 올라온다
export default function SheetDialog({ title, submit, cancel = t('session.dialog.close'), busy, disabled, error, onReload, onClose, onSubmit, describedBy, children }: Props) {
  const phone = usePhone()
  const titleId = useId()
  const stale = isStale(error)
  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="sm" aria-labelledby={titleId} aria-describedby={describedBy}
      sx={phone ? { '& .MuiDialog-container': { alignItems: 'flex-end' } } : undefined}
      slotProps={{ paper: { sx: phone ? { m: 0, width: '100%', maxHeight: 'calc(100% - 24px)', borderRadius: '16px 16px 0 0' } : {} } }}>
      <DialogTitle id={titleId}>{title}</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>{children}</Stack>
      </DialogContent>
      {/* 내용이 길어 아래로 내려가 있어도 보이게 단추 바로 위에 둔다 */}
      {error && <Alert severity="error" sx={{ mx: { xs: 2, md: 3 }, flexShrink: 0 }} action={stale ? <Button size="small" color="inherit" onClick={onReload}>{t('booking.reload')}</Button> : undefined}>{stale ? t('booking.stale') : errorText(error)}</Alert>}
      <DialogActions sx={phone ? { px: 2, pt: 1.5, pb: 'calc(16px + env(safe-area-inset-bottom))', borderTop: `1px solid ${tokens.surface[200]}`, '& .MuiButton-root': { height: 52 } } : undefined}>
        <Button onClick={onClose} disabled={busy} variant={phone ? 'outlined' : 'text'} sx={{ flex: phone ? 1 : undefined }}>{cancel}</Button>
        <Button onClick={onSubmit} disabled={busy || disabled || stale} variant="contained" sx={{ flex: phone ? 1.6 : undefined }}>{submit}</Button>
      </DialogActions>
    </Dialog>
  )
}
