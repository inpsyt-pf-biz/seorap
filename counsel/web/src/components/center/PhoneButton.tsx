import { useState } from 'react'
import { Button, useMediaQuery, useTheme } from '@mui/material'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import PhoneIcon from '@mui/icons-material/PhoneOutlined'
import Toast from '@seorap-web/components/Toast.tsx'
import { t } from '@counsel-core/copy.ko.ts'
import type { CenterContact } from '../../lib/api'
import { tokens } from '../../theme/admin'

// 전화할 번호: 신청자 번호, 없으면 보호자 번호(인싸이트 화면의 contactLabel 과 같은 순서)
export const phoneOf = (c: CenterContact) => c.client_phone?.trim() || c.guardian_phone?.trim() || null

// PC에서는 누르면 번호를 복사하고, 휴대폰 폭에서는 바로 전화를 건다
export default function PhoneButton({ contact, full }: { contact: CenterContact; full?: boolean }) {
  const theme = useTheme()
  const narrow = useMediaQuery(theme.breakpoints.down('md'))
  const [toast, setToast] = useState<{ message: string; key: number } | null>(null)
  const phone = phoneOf(contact)
  if (!phone) return null
  const copy = async () => {
    let message = t('centerApp.phoneCopied', { phone })
    try { await navigator.clipboard.writeText(phone) } catch { message = t('centerApp.phoneCopyFailed') }
    setToast({ message, key: Date.now() })
  }
  const sx = { bgcolor: tokens.surface[0], whiteSpace: 'nowrap', flex: full ? '1 0 auto' : undefined, '&:hover': { bgcolor: tokens.surface[50] } }
  return (
    <>
      {narrow
        ? <Button variant="outlined" startIcon={<PhoneIcon />} href={`tel:${phone.replace(/[^0-9+]/g, '')}`} sx={sx}>{phone}</Button>
        : <Button variant="outlined" startIcon={<ContentCopyIcon />} onClick={() => void copy()} sx={sx}>{phone}</Button>}
      {toast && <Toast key={toast.key} message={toast.message} open onClose={() => setToast(null)} />}
    </>
  )
}
