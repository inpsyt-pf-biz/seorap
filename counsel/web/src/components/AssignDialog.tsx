import { useState } from 'react'
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, Typography } from '@mui/material'
import { locationLabel, targetsLabel, type Center } from '@counsel-core/centers.ts'
import { t } from '@counsel-core/copy.ko.ts'
import { errorText, toCounselError, type CounselError } from '@counsel-core/errors.ts'
import { REQUEST_BLOCKS, blockedText, type RequestBlock } from '@counsel-core/purchases.ts'
import { assignSessions } from '../lib/api'

type Props = {
  open: boolean
  sessionIds: string[]
  // 함께 골랐지만 신청서·동의·전화번호가 없어 빠진 회차
  blocked?: { reason: RequestBlock; count: number }[]
  centers: Center[]
  onClose: () => void
  onDone: (message: string) => void
}

// 선택한 상담 줄을 한 센터에 배정한다. 운영 중인 센터만 고를 수 있다(DB 함수도 같은 규칙으로 막는다).
export default function AssignDialog({ open, sessionIds, blocked = [], centers, onClose, onDone }: Props) {
  const [centerId, setCenterId] = useState('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<CounselError | null>(null)
  const active = centers.filter((c) => c.status === 'active')

  const submit = async () => {
    const center = centers.find((c) => c.id === centerId)
    if (!center) return
    setSaving(true)
    setError(null)
    try {
      const r = await assignSessions(sessionIds, centerId, note)
      const done = r.skipped > 0
        ? t('assign.doneSkipped', { n: r.assigned, center: center.name, m: r.skipped })
        : t('assign.done', { n: r.assigned, center: center.name })
      // 창을 연 뒤에 신청서가 바뀌어 DB가 거부한 회차가 있으면 함께 알린다
      const refused = REQUEST_BLOCKS.map((reason) => ({ reason, count: r.blocked.filter((b) => b.reason === reason).length })).filter((x) => x.count > 0)
      onDone(refused.length > 0 ? `${done}. ${blockedText(refused)}` : done)
      setCenterId('')
      setNote('')
    } catch (e) {
      setError(toCounselError(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onClose={saving ? undefined : onClose} fullWidth maxWidth="sm">
      <DialogTitle>{t('assign.title')}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography variant="body2" color="text.secondary">{t('assign.help', { n: sessionIds.length })}</Typography>
          {blocked.length > 0 && <Alert severity="warning">{blockedText(blocked)}</Alert>}
          {error && <Alert severity="error">{errorText(error)}</Alert>}
          <TextField select label={t('assign.center')} value={centerId} onChange={(e) => setCenterId(e.target.value)} helperText={t('assign.onlyActive')}>
            {active.map((c) => (
              <MenuItem key={c.id} value={c.id}>
                <Stack>
                  <Typography variant="body1">{c.name}</Typography>
                  <Typography variant="caption" color="text.secondary">
                    {[locationLabel(c.location_sido, c.location_sigungu), targetsLabel(c.target_groups), t('assign.centerProgress', { done: c.completed_count ?? 0, assigned: c.assigned_count ?? 0 })].join(' · ')}
                  </Typography>
                </Stack>
              </MenuItem>
            ))}
          </TextField>
          <TextField label={t('assign.note')} helperText={t('assign.noteHelp')} value={note} onChange={(e) => setNote(e.target.value)} multiline minRows={2} slotProps={{ htmlInput: { maxLength: 500 } }} />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>{t('assign.cancel')}</Button>
        <Button variant="contained" onClick={() => void submit()} disabled={!centerId || saving}>{t('assign.submit')}</Button>
      </DialogActions>
    </Dialog>
  )
}
