import { Box, Button, Stack, Typography } from '@mui/material'
import type { BoxLine } from '@core/apiTypes.ts'
import { type CopyKey, t } from '@core/copy.ko.ts'
import type { LineAction } from '@core/lineStatus.ts'
import { tokens } from '../theme/seorap'

// 전달한 검사 한 줄 (12-01 조각 ②, 01-plan §0 11-17 시안). 받는 분의 일이므로 묶음 맨 아래에 작게 둔다.
// 받는 분 번호는 줄에 싣지 않는다(이력 화면에 있다). 버튼은 줄 상태가 내어 준 것(다시 보내기 · 다른 분께)만 글자 버튼으로
export default function ForwardedRow({ line, onAction }: { line: BoxLine; onAction: (a: LineAction, line: BoxLine) => void }) {
  const unit = line.unitsOfTest > 1 ? ` · ${t('line.unit', { n: line.unitsOfTest, k: line.unitNo })}` : ''
  return (
    <Box data-kind="forwarded" sx={{ border: 1, borderColor: 'divider', borderRadius: tokens.radius.card, px: 1.5, py: 1, bgcolor: 'background.paper' }}>
      {/* 글자는 자르지 않는다(390px 에서 버튼 둘과 한 줄에 두면 잘린다). 버튼은 아래 줄에 글자 버튼으로 */}
      <Stack spacing={0.25}>
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="body2" sx={{ fontWeight: 500 }}>{`${line.testName}${unit}`}</Typography>
          <Typography variant="body2">
            <Box component="span" sx={{ color: tokens.tone.warm.fg, fontWeight: 500 }}>{line.status.label}</Box>
            {line.status.note && <Box component="span" sx={{ color: 'text.secondary' }}>{` · ${line.status.note}`}</Box>}
          </Typography>
        </Box>
        {line.status.actions.length > 0 && (
          <Stack direction="row" sx={{ ml: -1, mb: -0.5 }}>
            {line.status.actions.map((a) => (
              <Button key={a} size="small" variant="text" onClick={() => onAction(a, line)}>{t(`action.${a}` as CopyKey)}</Button>
            ))}
          </Stack>
        )}
      </Stack>
    </Box>
  )
}
