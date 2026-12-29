import { useEffect, useRef, type ReactNode } from 'react'
import { Box, Chip, IconButton, Stack, Typography } from '@mui/material'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import { Link, useLocation } from 'react-router-dom'
import { tidyWhen } from '@counsel-core/booking.ts'
import { t } from '@counsel-core/copy.ko.ts'
import { sessionStatusLabel, type SessionStatus } from '@counsel-core/purchases.ts'
import { tokens } from '../../theme/admin'
import { usePhone } from './usePhone'

// 센터 화면이 함께 쓰는 작은 부품. 항목 이름은 옅게, 내용은 진하게 둔다
const T = tokens.tone
export type Tone = { bg: string; fg: string }

export const Tag = ({ children, tone = T.neutral }: { children: ReactNode; tone?: Tone }) => (
  <Chip size="small" label={children} sx={{ bgcolor: tone.bg, color: tone.fg, fontWeight: 600, height: 24, flexShrink: 0 }} />
)
export const Sub = ({ children, sx }: { children: ReactNode; sx?: object }) => (
  <Typography variant="body2" component="div" sx={{ color: 'text.secondary', ...sx }}>{children}</Typography>
)
export const H2 = ({ children }: { children: ReactNode }) => (
  <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 700 }}>{children}</Typography>
)

// 이름 아래에 내용. 내용이 없으면 줄을 두지 않는다. text 는 고객이 쓴 긴 글(줄바꿈을 살린다)
export function Field({ label, children, text }: { label: string; children: ReactNode; text?: boolean }) {
  if (children === null || children === undefined || children === '') return null
  return (
    <Box sx={{ py: 0.75 }}>
      <Sub>{label}</Sub>
      <Typography component="div" sx={{ fontWeight: text ? 400 : 600, lineHeight: text ? 1.6 : 1.5, whiteSpace: text ? 'pre-line' : undefined, overflowWrap: 'anywhere' }}>{children}</Typography>
    </Box>
  )
}

// 이름 옆에 내용(할 일 카드)
export function Row({ label, children }: { label: string; children: ReactNode }) {
  if (children === null || children === undefined || children === '') return null
  return (
    <Box sx={{ display: 'flex', gap: 1, py: 0.25, alignItems: 'baseline' }}>
      <Sub sx={{ width: 76, flexShrink: 0 }}>{label}</Sub>
      <Typography component="div" sx={{ flex: 1, minWidth: 0, fontWeight: 600, fontSize: 15, overflowWrap: 'anywhere' }}>{children}</Typography>
    </Box>
  )
}

const STATUS_TONE: Partial<Record<SessionStatus, Tone>> = { requested: T.warm, confirmed: T.teal }

// 온 곳으로 돌아가기. 상담 목록에서 열었으면 찾던 목록으로, 아니면 할 일로
export function BackButton() {
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/center'
  return <IconButton component={Link} to={from} edge="start" aria-label={t(from === '/center' ? 'centerApp.back' : 'centerApp.backToList')}><ArrowBackIcon /></IconButton>
}

// 휴대폰에서 화면 아래에 붙어 있는 줄
export const BottomBar = ({ children }: { children: ReactNode }) => (
  <Stack direction="row" sx={{
    position: 'sticky', bottom: 0, zIndex: 2, mx: -2, mb: -2, mt: 2, px: 2, pt: 1.5, pb: 'calc(12px + env(safe-area-inset-bottom))', gap: 1.5, alignItems: 'center', minHeight: 76,
    bgcolor: tokens.surface[0], borderTop: `1px solid ${tokens.surface[300]}`,
  }}>{children}</Stack>
)

// 화면 머리: 돌아가기, 고객 이름, 상태. 상담을 열거나 확정해 화면이 바뀌면 여기로 초점을 옮겨, 맨 위부터 보이고 낭독기도 새 화면을 읽게 한다
export function PageHead({ name, status, seq, seqCount, right }: { name: string | null; status: SessionStatus; seq: number; seqCount: number; right?: ReactNode }) {
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => { title.current?.focus(); window.scrollTo(0, 0) }, [])
  const phone = usePhone()
  return (
    <Stack direction="row" sx={phone
      ? { alignItems: 'center', gap: 1, height: 60, position: 'sticky', top: 0, zIndex: 3, mx: -2, mt: -2, px: 2, bgcolor: tokens.surface[0], borderBottom: `1px solid ${tokens.surface[300]}` }
      : { alignItems: 'center', gap: 1.25, minHeight: 44, flexWrap: 'wrap' }}>
      <BackButton />
      <Typography ref={title} tabIndex={-1} variant={phone ? 'h6' : 'h5'} component="h1" noWrap={phone} sx={{ outline: 'none', minWidth: 0 }}>{name ?? t('center.empty')}</Typography>
      {seqCount > 1 && <Tag>{t('centerApp.seq', { n: seq })}</Tag>}
      <Tag tone={STATUS_TONE[status]}>{sessionStatusLabel(status)}</Tag>
      <Box sx={{ flex: 1 }} />
      {right}
    </Stack>
  )
}

// 상담 일시 자리. 정하기 전은 점선, 고르는 중은 테두리, 확정은 채움
// 고르는 중에는 시간을 누를 때마다 글이 달라진다. 높이가 바뀌면 아래 시간표가 밀리므로 늘 같은 높이가 되게 둔다
export function Slot({ state, main, sub, right, small }: { state: 'none' | 'pick' | 'done'; main: string; sub?: ReactNode; right?: ReactNode; small?: boolean }) {
  const done = state === 'done'
  // 옆으로 나란히 놓기 시작하는 폭. 고르는 중에는 단추가 많아 더 넓어야 한다
  const side = done ? 'md' : 'lg'
  const picking = !done && !small
  return (
    <Box sx={{
      borderRadius: tokens.radius.card, px: small ? 2 : { xs: 2, md: 3 }, py: small ? 1.75 : 2.25, display: 'flex', flexDirection: { xs: 'column', [side]: 'row' }, gap: done ? 2 : { xs: 1.25, lg: 2 },
      alignItems: { xs: 'stretch', [side]: 'center' },
      bgcolor: done ? tokens.teal[700] : state === 'none' ? tokens.surface[50] : tokens.surface[0],
      border: state === 'none' ? `2px dashed ${tokens.surface[300]}` : state === 'pick' ? `2px solid ${tokens.teal[700]}` : `1px solid ${tokens.teal[700]}`,
    }}>
      <Box sx={{ flex: 1, minWidth: 0, containerType: picking ? 'inline-size' : undefined }} aria-live="polite">
        <Typography variant="body2" sx={{ color: done ? tokens.surface[0] : 'text.secondary' }}>{t('booking.slot')}</Typography>
        <Typography sx={{ fontWeight: 700, fontSize: small || !done ? 22 : { xs: 22, md: 28 }, lineHeight: 1.35, color: done ? tokens.surface[0] : tokens.teal[900], ...(picking && { '@container (max-width: 640px)': { minHeight: '2.7em', display: 'flex', alignItems: 'center' } }) }}>{tidyWhen(main)}</Typography>
        {sub && <Typography variant="body2" component="div" sx={{ mt: 0.25, color: done ? tokens.surface[0] : 'text.secondary' }}>{sub}</Typography>}
      </Box>
      {right && <Stack direction="row" sx={{ gap: 1, flexShrink: 0, alignItems: 'center', flexWrap: 'wrap' }}>{right}</Stack>}
    </Box>
  )
}
