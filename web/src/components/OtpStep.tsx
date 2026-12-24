import { Button, Collapse, Stack, TextField, Typography } from '@mui/material'
import { useState } from 'react'
import type { OtpRequestResponse } from '@core/apiTypes.ts'
import { t } from '@core/copy.ko.ts'
import { useCountdown } from '../lib/useCountdown'

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

// 인증번호 입력. 서랍 입장(EntryPage)과 받는 분 잠금(ReceiverLock)이 함께 쓴다
export default function OtpStep({ otp, busy, onVerify, onResend }: {
  otp: OtpRequestResponse; busy: boolean; onVerify: (code: string) => void; onResend: () => void
}) {
  const [code, setCode] = useState('')
  const [help, setHelp] = useState(false)
  const left = useCountdown(otp.expiresAt)
  const resendLeft = useCountdown(otp.resendAt)
  return (
    <>
      <Typography variant="body1">{t('otp.title')}</Typography>
      <TextField
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
        slotProps={{ htmlInput: { inputMode: 'numeric', autoComplete: 'one-time-code', maxLength: 6, 'aria-label': t('otp.title') } }}
        autoFocus
      />
      <Typography variant="body2" color="text.secondary">{t('otp.remaining', { time: mmss(left) })}</Typography>
      <Button variant="contained" size="large" disabled={busy || code.length !== 6} onClick={() => onVerify(code)}>{t('otp.submit')}</Button>
      <Stack direction="row" spacing={1}>
        <Button variant="text" disabled={busy || resendLeft > 0} onClick={onResend}>{t('otp.resend')}</Button>
        <Button variant="text" onClick={() => setHelp((v) => !v)}>{t('otp.noSms')}</Button>
      </Stack>
      <Collapse in={help}><Typography variant="body2" color="text.secondary">{t('otp.noSms.help')}</Typography></Collapse>
    </>
  )
}
