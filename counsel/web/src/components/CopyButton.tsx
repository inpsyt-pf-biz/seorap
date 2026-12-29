import { useState } from 'react'
import { Button, Portal, type ButtonProps } from '@mui/material'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import Toast from '@seorap-web/components/Toast.tsx'

type Props = Omit<ButtonProps, 'onClick'> & { value: string; done: string; failed: string }

// 누르면 글을 복사하고, 됐는지 안내로 알린다. 화면 끝에 붙은 칸 안에서 눌러도 안내가 가려지지 않게 맨 바깥에 그린다
export default function CopyButton({ value, done, failed, children, ...rest }: Props) {
  const [toast, setToast] = useState<{ message: string; key: number } | null>(null)
  const copy = async () => {
    let message = done
    try { await navigator.clipboard.writeText(value) } catch { message = failed }
    setToast({ message, key: Date.now() })
  }
  return (
    <>
      <Button startIcon={<ContentCopyIcon />} {...rest} onClick={() => void copy()}>{children}</Button>
      {toast && <Portal><Toast key={toast.key} message={toast.message} open onClose={() => setToast(null)} /></Portal>}
    </>
  )
}
