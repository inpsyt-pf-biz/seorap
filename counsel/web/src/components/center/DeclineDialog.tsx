import { useState } from 'react'
import { TextField } from '@mui/material'
import { t } from '@counsel-core/copy.ko.ts'
import { toCounselError, type CounselError } from '@counsel-core/errors.ts'
import { declineCenterSession, type CenterRequestDetail } from '../../lib/api'
import { ReasonChoice } from './choices'
import SheetDialog from './SheetDialog'
import { Sub } from './ui'

const ETC = t('decline.why.etc')
const WHY = [t('decline.why.time'), t('decline.why.staff'), t('decline.why.client'), ETC]

// 맡기 어려운 요청을 이유와 함께 인싸이트에 돌려보낸다. 보내면 이 센터 화면에서 바로 사라진다
export default function DeclineDialog({ session, onClose, onDone, onReload }: { session: CenterRequestDetail; onClose: () => void; onDone: () => void; onReload: () => void }) {
  const [why, setWhy] = useState('')
  const [etc, setEtc] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<CounselError | null>(null)
  const reason = why === ETC ? etc.trim() : why

  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      await declineCenterSession(session.id, session.version, reason)
    } catch (e) {
      setError(toCounselError(e))
      setBusy(false)
      return
    }
    onDone()
  }

  return (
    <SheetDialog title={t('decline.title')} submit={t('decline.submit')} busy={busy} disabled={!reason} error={error} onReload={onReload} onClose={onClose} onSubmit={() => void submit()}>
      <Sub>{t('decline.help')}</Sub>
      <ReasonChoice label={t('decline.title')} options={WHY} value={why} onChange={setWhy} />
      {why === ETC && <TextField autoFocus fullWidth multiline minRows={2} label={t('decline.etc')} value={etc} onChange={(e) => setEtc(e.target.value)} slotProps={{ htmlInput: { maxLength: 500 } }} />}
      <Sub>{t('decline.after')}</Sub>
    </SheetDialog>
  )
}
