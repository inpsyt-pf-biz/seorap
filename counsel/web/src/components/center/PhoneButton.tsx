import { useState } from 'react'
import { Button, Portal, Stack } from '@mui/material'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import PhoneIcon from '@mui/icons-material/PhoneOutlined'
import Toast from '@seorap-web/components/Toast.tsx'
import { t } from '@counsel-core/copy.ko.ts'
import type { CenterContact } from '../../lib/api'
import { tokens } from '../../theme/admin'
import { guardianText } from './guardian'
import { usePhone } from './usePhone'

// 전화할 번호: 신청자 번호, 없으면 보호자 번호(인싸이트 화면의 contactLabel 과 같은 순서)
export const phoneOf = (c: CenterContact) => c.client_phone?.trim() || c.guardian_phone?.trim() || null

// PC에서는 누르면 번호를 복사하고, 휴대폰 폭에서는 바로 전화를 건다. call: 휴대폰에서 번호 대신 '전화하기'라고 적는다
export default function PhoneButton({ contact, full, call }: { contact: CenterContact; full?: boolean; call?: boolean }) {
  const phone = phoneOf(contact)
  return phone && <Phone phone={phone} variant="outlined" label={call ? t('centerApp.call') : phone} sx={{ bgcolor: tokens.surface[0], flex: full ? 1 : undefined, '&:hover': { bgcolor: tokens.surface[50] } }} />
}

// 보호자 이름과 번호. 신청자 번호가 따로 있으면 위의 단추는 신청자 번호이므로, 보호자 번호도 여기서 바로 쓸 수 있게 한다
export function Guardian({ contact: c }: { contact: CenterContact }) {
  const phone = c.guardian_phone?.trim()
  if (!phone || phone === phoneOf(c)) return guardianText(c)
  return (
    <Stack direction="row" component="span" sx={{ alignItems: 'center', columnGap: 0.5, flexWrap: 'wrap' }}>
      {c.guardian_name}
      <Phone phone={phone} variant="text" label={phone} sx={{ px: 0.75, py: 0, minHeight: 28, fontSize: 'inherit' }} />
    </Stack>
  )
}

function Phone({ phone, label, variant, sx }: { phone: string; label: string; variant: 'outlined' | 'text'; sx: object }) {
  const narrow = usePhone()
  const [toast, setToast] = useState<{ message: string; key: number } | null>(null)
  const copy = async () => {
    let message = t('centerApp.phoneCopied', { phone })
    try { await navigator.clipboard.writeText(phone) } catch { message = t('centerApp.phoneCopyFailed') }
    setToast({ message, key: Date.now() })
  }
  return (
    <>
      {narrow
        ? <Button variant={variant} startIcon={<PhoneIcon />} href={`tel:${phone.replace(/[^0-9+]/g, '')}`} aria-label={t('centerApp.phoneCall', { phone })} sx={{ whiteSpace: 'nowrap', ...sx }}>{label}</Button>
        : <Button variant={variant} startIcon={<ContentCopyIcon />} onClick={() => void copy()} aria-label={t('centerApp.phoneCopy', { phone })} sx={{ whiteSpace: 'nowrap', ...sx }}>{phone}</Button>}
      {/* 붙어 따라오는 칸 안에서 눌러도 안내가 시간표에 가려지지 않게 맨 바깥에 그린다 */}
      {toast && <Portal><Toast key={toast.key} message={toast.message} open onClose={() => setToast(null)} /></Portal>}
    </>
  )
}
