import { useState } from 'react'
import { Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Radio, RadioGroup, Stack, TextField, Typography } from '@mui/material'
import LockIcon from '@mui/icons-material/LockOutlined'
import { locationLabel, modesLabel, type Center } from '@counsel-core/centers.ts'
import { t, type CopyKey } from '@counsel-core/copy.ko.ts'
import { CounselError, isStale, toCounselError } from '@counsel-core/errors.ts'
import { requestBlockText } from '@counsel-core/purchases.ts'
import { CENTER_SEES_LATER, byNearness, centerSees, nearness } from '@counsel-core/request.ts'
import { assignSessions, type SessionDetail } from '../../lib/api'
import { tokens } from '../../theme/admin'
import SaveError from '../SaveError'

function SeesBox({ title, rows, later }: { title: CopyKey; rows: string[]; later?: boolean }) {
  return (
    <Box sx={{ flex: 1, bgcolor: later ? tokens.surface[50] : tokens.teal[50], borderRadius: tokens.radius.control, p: 2 }}>
      <Stack direction="row" sx={{ gap: 0.5, mb: 0.5, alignItems: 'center', color: later ? 'text.secondary' : tokens.teal[700] }}>
        {later && <LockIcon sx={{ fontSize: 16 }} />}
        <Typography variant="body2" sx={{ fontWeight: 700 }}>{t(title)}</Typography>
      </Stack>
      {rows.map((x) => <Typography key={x} variant="body2" sx={{ py: 0.25, color: later ? 'text.secondary' : undefined }}>{x}</Typography>)}
    </Box>
  )
}

type Props = {
  session: SessionDetail
  // 센터가 직접 맡기 어렵다고 해서 멈춘 상담인지(인싸이트가 상담 불가로 바꾼 것과 가른다)
  sentBack: boolean
  // 신청서에 보호자가 있는지
  guardian: boolean
  centers: Center[]
  // 고객이 원하는 때 한 줄, 사는 곳, 상품 이름
  wish: string | null
  residence: string | null
  product: string | null
  onClose: () => void
  onDone: (message: string) => Promise<void>
  onReload: () => void
}

// 센터를 골라 예약을 요청한다. 고객이 원하는 때를 보면서 고르고, 센터에 무엇이 보이는지 확인한 뒤 보낸다
export default function RequestDialog({ session: s, sentBack, guardian, centers, wish, residence, product, onClose, onDone, onReload }: Props) {
  const [centerId, setCenterId] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<CounselError | null>(null)
  // 신청서가 없는 등 이 건을 아예 요청할 수 없는 까닭
  const [blocked, setBlocked] = useState<string | null>(null)
  const changing = s.status === 'requested'
  const current = centers.find((c) => c.id === s.center_id)
  // 지금 요청한 센터는 고를 수 없다. 맡기 어렵다고 한 센터는 다시 고를 수 있지만 맨 아래에 둔다
  const list = byNearness(centers.filter((c) => c.status === 'active' && !(changing && c.id === s.center_id)), residence)
  const declined = (c: Center) => sentBack && c.id === s.center_id
  const options = [...list.filter((c) => !declined(c)), ...list.filter(declined)]
  const picked = options.find((c) => c.id === centerId)

  const submit = async () => {
    if (!picked) return
    setBusy(true)
    setError(null)
    setBlocked(null)
    try {
      const r = await assignSessions([s.id], picked.id, note)
      if (r.blocked[0]) {
        setBlocked(requestBlockText(r.blocked[0].reason))
        setBusy(false)
        return
      }
      // 창을 연 사이 센터가 확정하는 등 상담이 바뀌어 보내지 못했다
      if (r.assigned === 0) throw new CounselError('VERSION_CONFLICT')
      await onDone(t('request.sent', { center: picked.name }))
    } catch (e) {
      setError(toCounselError(e))
      setBusy(false)
    }
  }

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth aria-labelledby="request-title" slotProps={{ paper: { sx: { maxWidth: 640 } } }}>
      <DialogTitle id="request-title">{t(changing ? 'request.change' : 'request.open')}</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          {changing && current && <Alert severity="warning">{t('request.leaving', { center: current.name })}</Alert>}
          <Box sx={{ bgcolor: tokens.surface[50], borderRadius: tokens.radius.control, px: 2, py: 1.25 }}>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>{t('request.wish')}</Typography>
            <Typography sx={{ fontWeight: 600, fontSize: 15 }}>{wish ?? t('request.wishNone')}</Typography>
          </Box>
          <Box>
            <Typography id="request-which" variant="body2" sx={{ fontWeight: 600, mb: 1 }}>{t('request.which')}</Typography>
            {options.length === 0 && <Typography variant="body2" color="text.secondary">{t('request.noCenter')}</Typography>}
            <RadioGroup aria-labelledby="request-which" value={centerId} onChange={(e) => setCenterId(e.target.value)} sx={{ gap: 1, flexWrap: 'nowrap', maxHeight: 336, overflowY: 'auto' }}>
              {options.map((c) => {
                const on = c.id === centerId
                const tag = declined(c) ? t('request.declinedTag') : nearness(residence, c) === 2 ? t('request.near') : null
                const tone = declined(c) ? tokens.tone.caution : tokens.tone.teal
                return (
                  <FormControlLabel key={c.id} value={c.id} control={<Radio size="small" />} disableTypography sx={{
                    m: 0, pr: 1.5, py: 1, gap: 0.5, flexShrink: 0, borderRadius: tokens.radius.control, border: `1px solid ${on ? tokens.teal[700] : tokens.surface[300]}`, boxShadow: on ? `inset 0 0 0 1px ${tokens.teal[700]}` : undefined,
                    '& > :last-child': { flex: 1, minWidth: 0 },
                  }} label={
                    <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography sx={{ fontWeight: 600 }}>{c.name}</Typography>
                        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                          {[locationLabel(c.location_sido, c.location_sigungu), modesLabel(c.delivery_modes), t('request.openCount', { n: c.open_count ?? 0 })].join(' · ')}
                        </Typography>
                        {c.operating_hours && <Typography variant="body2" sx={{ color: 'text.secondary' }}>{c.operating_hours}</Typography>}
                      </Box>
                      {tag && <Chip size="small" label={tag} sx={{ bgcolor: tone.bg, color: tone.fg, fontWeight: 600 }} />}
                    </Stack>
                  } />
                )
              })}
            </RadioGroup>
          </Box>
          <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ gap: 1.5 }}>
            <SeesBox title="request.sees" rows={[...centerSees({ seq: s.seq, guardian }), ...(product ? [product] : [])]} />
            <SeesBox title="request.seesLater" rows={CENTER_SEES_LATER.map((r) => t(r.key))} later />
          </Stack>
          <TextField label={t('request.noteOptional')} helperText={t('request.noteHelp')} value={note} onChange={(e) => setNote(e.target.value)} multiline minRows={2} slotProps={{ htmlInput: { maxLength: 500 } }} />
        </Stack>
      </DialogContent>
      {blocked && <Alert severity="error" sx={{ mx: 3, flexShrink: 0 }}>{blocked}</Alert>}
      <SaveError error={error} onReload={onReload} sx={{ mx: 3, flexShrink: 0 }} />
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>{t('session.dialog.close')}</Button>
        <Button variant="contained" onClick={() => void submit()} disabled={!picked || busy || isStale(error)}>{picked ? t('request.submit', { center: picked.name }) : t('request.submitNone')}</Button>
      </DialogActions>
    </Dialog>
  )
}
