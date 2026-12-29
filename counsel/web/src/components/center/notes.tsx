import type { ReactNode } from 'react'
import { Box, Stack, Typography } from '@mui/material'
import CheckCircleIcon from '@mui/icons-material/CheckCircle'
import { t } from '@counsel-core/copy.ko.ts'
import { tokens } from '../../theme/admin'

// 저장하기 전에 한 번 더 물어볼 것
export function WarnBox({ id, items }: { id: string; items: string[] }) {
  if (items.length === 0) return null
  return (
    <Box id={id} sx={{ bgcolor: tokens.tone.caution.bg, color: tokens.tone.caution.fg, borderRadius: tokens.radius.card, px: 2, py: 1.5 }}>
      {items.map((x) => <Typography key={x} variant="body2" sx={{ fontWeight: 600 }}>{x}</Typography>)}
    </Box>
  )
}

// 전화를 끊기 전에 고객에게 말할 내용
export function SayBox({ items }: { items: string[] }) {
  if (items.length === 0) return null
  return (
    <Box sx={{ bgcolor: tokens.tone.warm.bg, borderRadius: tokens.radius.card, p: 2 }}>
      <Typography sx={{ fontWeight: 700, color: tokens.tone.warm.fg, mb: 0.5 }}>{t('booking.say')}</Typography>
      {items.map((x) => <Typography key={x} variant="body2">{x}</Typography>)}
    </Box>
  )
}

export const Point = ({ children }: { children: ReactNode }) => (
  <Stack direction="row" sx={{ gap: 1, py: 0.375 }}>
    <CheckCircleIcon sx={{ fontSize: 18, color: tokens.teal[700], mt: '2px' }} />
    <Typography variant="body2" sx={{ flex: 1 }}>{children}</Typography>
  </Stack>
)
