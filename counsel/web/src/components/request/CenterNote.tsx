import { useState } from 'react'
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from '@mui/material'
import { t } from '@counsel-core/copy.ko.ts'
import { isStale, toCounselError, type CounselError } from '@counsel-core/errors.ts'
import { noticeText } from '@counsel-core/request.ts'
import { takesCenterNote } from '@counsel-core/sessions.ts'
import { setCenterNote, type SessionDetail } from '../../lib/api'
import { tokens } from '../../theme/admin'
import CopyButton from '../CopyButton'
import ReloadedNote from '../ReloadedNote'
import SaveError from '../SaveError'

const row = { borderRadius: tokens.radius.card, p: 2, display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: 2, alignItems: { xs: 'stretch', sm: 'center' } } as const

// 센터가 요청을 바로 보게 카카오톡이나 문자로 보낼 글. 고객 정보는 넣지 않고 센터 화면 주소만 붙인다
export function NoticeBox({ sessionId, due }: { sessionId: string; due: { date: string; late: boolean } | null }) {
  const text = noticeText(due, `${window.location.origin}/center/sessions/${sessionId}`)
  return (
    <Box sx={{ ...row, bgcolor: tokens.teal[50] }}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: 700 }}>{t('request.noticeTitle')}</Typography>
        <Typography variant="body2" sx={{ color: 'text.secondary', overflowWrap: 'anywhere' }}>{text}</Typography>
      </Box>
      <CopyButton variant="outlined" value={text} done={t('request.noticeCopied')} failed={t('request.copyFailed')} sx={{ bgcolor: tokens.surface[0], flexShrink: 0 }}>{t('request.noticeCopy')}</CopyButton>
    </Box>
  )
}

// 센터에 남긴 말. 센터가 전화할 때 보는 화면에 그대로 나온다
export default function CenterNote({ note, canWrite, onOpen }: { note: string | null; canWrite: boolean; onOpen: () => void }) {
  return (
    <Box sx={{ ...row, border: `1px solid ${tokens.surface[200]}` }}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>{t('request.note')}</Typography>
        <Typography variant="body2" sx={note ? { fontWeight: 600, whiteSpace: 'pre-line', overflowWrap: 'anywhere' } : { color: 'text.secondary' }}>{note ?? t('request.noteNone')}</Typography>
      </Box>
      {canWrite && <Button variant="outlined" onClick={onOpen} sx={{ flexShrink: 0 }}>{t(note ? 'request.noteEdit' : 'request.noteOpen')}</Button>}
    </Box>
  )
}

type NoteProps = { session: SessionDetail; center: string | null; note: string | null; onClose: () => void; onDone: (message: string) => Promise<void>; onReload: () => Promise<SessionDetail> }

// 창을 연 때의 센터에만 남긴다. 그사이 센터가 바뀌었으면 저장되지 않고, 새로 불러와 바뀐 센터를 확인해야 남길 수 있다. note 는 창을 연 때의 말이다
export function NoteDialog({ session, center, note, onClose, onDone, onReload }: NoteProps) {
  const [text, setText] = useState(note ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<CounselError | null>(null)
  const [reloaded, setReloaded] = useState(false)
  const [opened] = useState(note)
  const allowed = takesCenterNote(session.status)
  const same = text.trim() === (note ?? '')
  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      await setCenterNote(session.id, session.center_id!, text)
      await onDone(t(text.trim() ? 'request.noteSaved' : 'request.noteCleared'))
    } catch (e) {
      setError(toCounselError(e))
      setBusy(false)
    }
  }
  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="sm" aria-labelledby="center-note-title">
      <DialogTitle id="center-note-title">{t('request.noteOpen')}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <SaveError error={error} onReload={async () => { await onReload(); setError(null); setReloaded(true) }} />
          {reloaded && !error && <ReloadedNote session={session} center={center} allowed={allowed} />}
          {/* 그사이 다른 담당자가 남긴 말을 모르고 덮지 않게 */}
          {reloaded && !error && allowed && note && note !== opened && <Alert severity="warning" sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{t('request.noteOther', { note })}</Alert>}
          <TextField autoFocus multiline minRows={3} label={t('request.noteField')} value={text} onChange={(e) => setText(e.target.value)}
            helperText={t(note ? 'request.noteReplace' : 'request.noteHelp')} slotProps={{ htmlInput: { maxLength: 500 } }} />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>{t('session.dialog.close')}</Button>
        <Button variant="contained" disabled={busy || same || isStale(error) || !allowed} onClick={() => void submit()}>{t('request.noteSave')}</Button>
      </DialogActions>
    </Dialog>
  )
}
