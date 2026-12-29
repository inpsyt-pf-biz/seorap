import { Box, Button, Radio, RadioGroup, FormControlLabel, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import { MAX_DURATION, QUICK_DURATIONS, SLOT_MINUTES, durationText } from '@counsel-core/booking.ts'
import { t } from '@counsel-core/copy.ko.ts'
import { SESSION_METHODS, methodLabel, type SessionMethod } from '@counsel-core/sessions.ts'
import { tokens } from '../../theme/admin'

const LINE = `1px solid ${tokens.surface[300]}`
const PICKED = `2px solid ${tokens.teal[700]}`

type LengthProps = {
  value: number
  onChange: (min: number) => void
  // 고른 시각에 시작해 고를 수 있는 가장 긴 길이(자정까지)
  max?: number
  // 넓은 칸을 가득 채우고, 두 시간보다 길게 늘리는 단추를 함께 둔다(시간표를 끌 수 없는 곳)
  wide?: boolean
}

// 상담 길이. 통화 중에 한 번에 누른다
export function LengthChoice({ value, onChange, max = MAX_DURATION, wide }: LengthProps) {
  return (
    <Box>
      <ToggleButtonGroup exclusive fullWidth={wide} value={value} aria-label={t('booking.duration')} onChange={(_, v: number | null) => { if (v) onChange(v) }}>
        {QUICK_DURATIONS.map((x) => (
          <ToggleButton key={x} value={x} disabled={x > max} sx={{
            height: 44, px: wide ? 0.5 : 1.25, fontSize: 14, fontWeight: 600, color: 'text.primary', borderColor: tokens.surface[300], whiteSpace: 'nowrap',
            '&.Mui-selected, &.Mui-selected:hover': { bgcolor: tokens.teal[100], color: tokens.teal[700] },
          }}>{durationText(x)}</ToggleButton>
        ))}
      </ToggleButtonGroup>
      {wide && (
        <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
          <Button size="small" disabled={value + SLOT_MINUTES > max} onClick={() => onChange(value + SLOT_MINUTES)} sx={{ minHeight: 44, px: 0.5 }}>{t('booking.longer')}</Button>
          {/* 두 시간을 넘기면 위 단추에 고른 표시가 없으므로 지금 길이를 적는다 */}
          <Typography aria-live="polite" sx={{ fontWeight: 600, fontSize: 15, color: tokens.teal[700] }}>{!QUICK_DURATIONS.includes(value) && t('booking.durationNow', { length: durationText(value) })}</Typography>
        </Stack>
      )}
    </Box>
  )
}

export function MethodChoice({ value, onChange, wide, labelledBy }: { value: SessionMethod | ''; onChange: (m: SessionMethod) => void; wide?: boolean; labelledBy: string }) {
  return (
    <ToggleButtonGroup exclusive fullWidth={wide} value={value} aria-labelledby={labelledBy} onChange={(_, v: SessionMethod | null) => { if (v) onChange(v) }} sx={{ gap: 1 }}>
      {SESSION_METHODS.map((m) => (
        <ToggleButton key={m} value={m} sx={{
          width: wide ? undefined : 120, height: 44, fontSize: 15, fontWeight: 600, color: 'text.primary', border: `${LINE} !important`, borderRadius: `${tokens.radius.control} !important`,
          '&.Mui-selected, &.Mui-selected:hover': { bgcolor: tokens.teal[50], color: tokens.teal[700], border: `${PICKED} !important` },
        }}>{methodLabel(m)}</ToggleButton>
      ))}
    </ToggleButtonGroup>
  )
}

// 이유를 하나 고른다. 고른 줄은 테두리로 보인다
export function ReasonChoice({ label, options, value, onChange }: { label: string; options: string[]; value: string; onChange: (x: string) => void }) {
  return (
    <RadioGroup aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} sx={{ gap: 1 }}>
      {options.map((x) => (
        <FormControlLabel key={x} value={x} control={<Radio size="small" />} label={<Typography sx={{ fontWeight: x === value ? 600 : 400 }}>{x}</Typography>}
          sx={{ m: 0, minHeight: 48, pr: 1.5, border: x === value ? PICKED : LINE, borderRadius: tokens.radius.control }} />
      ))}
    </RadioGroup>
  )
}
