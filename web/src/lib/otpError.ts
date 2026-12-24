import { t } from '@core/copy.ko.ts'
import { formatKstDateTime } from '@core/time.ts'
import { ApiError } from './api'

export function otpErrorText(e: unknown): string {
  if (!(e instanceof ApiError)) return t('error.generic')
  if (e.code === 'OTP_WRONG') return t('otp.wrong', { n: Number(e.extra.remaining ?? 0) })
  if (e.code === 'OTP_EXPIRED') return t('otp.expired')
  if (e.code === 'OTP_LOCKED') return t('otp.locked', { time: formatKstDateTime(String(e.extra.until)) })
  if (e.code === 'RATE_LIMITED') return t('otp.rateLimited', { time: formatKstDateTime(String(e.extra.retryAt)) })
  if (e.code === 'UPSTREAM_FAILED' && e.extra.reason === 'otp_send') return t('otp.sendFailed')
  return t('error.generic')
}
