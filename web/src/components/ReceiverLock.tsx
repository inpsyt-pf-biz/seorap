import { Alert, Button, TextField, Typography } from '@mui/material'
import { useState } from 'react'
import type { OtpRequestResponse } from '@core/apiTypes.ts'
import { t } from '@core/copy.ko.ts'
import { LOCK_CONSENT } from '@core/lockConsent.ts'
import { formatPhoneInput, normalizePhone } from '@core/phone.ts'
import { api, ApiError } from '../lib/api'
import { otpErrorText } from '../lib/otpError'
import { OwnerConsentRow, OwnerConsentSheet } from './OwnerConsent'
import OtpStep from './OtpStep'

// 받는 분의 휴대전화 인증 (12-24).
// - 처음 잠글 때(locked=false): 번호 + 동의 → 인증번호
// - 잠근 검사를 다시 열 때(locked=true): 번호를 묻지 않는다. 서버가 잠근 번호로만 보낸다
export default function ReceiverLock({ token, locked, onDone, onBack, onStarted, onFail }: {
  token: string; locked: boolean
  onDone: () => void
  onBack: () => void
  // 그사이 다른 기기에서 바로 시작해 잠글 수 없게 됐다
  onStarted: () => void
  // 링크가 막혔으면 화면 전체를 바꾸고 true
  onFail: (e: unknown) => boolean
}) {
  const [phone, setPhone] = useState('')
  const [otp, setOtp] = useState<OtpRequestResponse | null>(null)
  const [sheet, setSheet] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setMessage(null); setSheet(false)
    try { await fn() }
    catch (e) {
      if (onFail(e)) return
      const reason = e instanceof ApiError ? e.extra.reason : null
      if (reason === 'already_started') { onStarted(); return }
      if (reason === 'owner_phone') setMessage(t('receiver.lock.ownerPhone'))
      else if (e instanceof ApiError && e.code === 'VALIDATION' && e.extra.field === 'phone') setMessage(t('receiver.lock.badPhone'))
      else setMessage(otpErrorText(e))
    }
    setBusy(false)
  }
  const request = () => run(async () => {
    setOtp(await api<OtpRequestResponse>('forward/lock/request', locked ? { token } : { token, phone, consentVersion: LOCK_CONSENT.version }))
  })
  const verify = (code: string) => run(async () => {
    await api('forward/lock/verify', locked ? { token, code } : { token, phone, code })
    onDone()
  })

  return (
    <>
      {otp ? <OtpStep key={otp.expiresAt} otp={otp} busy={busy} onVerify={verify} onResend={request} /> : locked ? (
        <>
          <Typography variant="body1" sx={{ wordBreak: 'keep-all' }}>{t('receiver.locked')}</Typography>
          <Button variant="contained" size="large" disabled={busy} onClick={request}>{t('entry.button')}</Button>
        </>
      ) : (
        <>
          <Typography variant="body1">{t('receiver.lock.phone')}</Typography>
          <TextField
            label={t('login.phone')} value={phone} onChange={(e) => setPhone(formatPhoneInput(e.target.value))} placeholder="010-1234-5678"
            slotProps={{ htmlInput: { inputMode: 'tel', autoComplete: 'tel', maxLength: 13 } }}
          />
          <OwnerConsentRow title={LOCK_CONSENT.title} onOpen={() => setSheet(true)} />
          <Button variant="contained" size="large" disabled={busy || !normalizePhone(phone)} onClick={request}>{t('entry.button.consent')}</Button>
        </>
      )}
      {message && <Alert severity="warning">{message}</Alert>}
      {!locked && <Button variant="text" disabled={busy} onClick={onBack}>{t('receiver.back')}</Button>}
      {/* 번호를 적기 전에 [보기]로 열 수 있으므로 시트의 동의는 닫기만 한다. 동의는 [동의하고 인증번호 받기]를 누를 때 남는다 */}
      <OwnerConsentSheet terms={sheet ? LOCK_CONSENT : null} agreeLabel={t('common.confirm')} onAgree={() => setSheet(false)} onClose={() => setSheet(false)} />
    </>
  )
}
