import { Box, Stack } from '@mui/material'
import CheckIcon from '@mui/icons-material/Check'
import { stepLabel, type Step } from '@counsel-core/request.ts'
import { tokens } from '../theme/admin'

const DOT = 26

// 신청서 제출부터 상담까지 다섯 단계. 끝난 것은 채움, 지금 할 것은 굵은 테두리, 아래에 날짜나 상황을 적는다
export default function StepLine({ steps }: { steps: Step[] }) {
  return (
    <Stack component="ol" direction="row" sx={{ m: 0, p: 0, listStyle: 'none', overflowX: 'auto' }}>
      {steps.map((s, i) => (
        <Box component="li" key={s.key} aria-current={s.state === 'now' ? 'step' : undefined} sx={{ flex: 1, minWidth: 96, position: 'relative', textAlign: 'center', pb: 0.25 }}>
          {i > 0 && <Box aria-hidden sx={{ position: 'absolute', top: DOT / 2 - 1, right: `calc(50% + ${DOT / 2}px)`, width: `calc(100% - ${DOT}px)`, height: 2, bgcolor: s.state === 'done' && steps[i - 1].state === 'done' ? tokens.teal[700] : tokens.surface[300] }} />}
          <Box aria-hidden sx={{
            position: 'relative', width: DOT, height: DOT, mx: 'auto', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: s.state === 'done' ? tokens.teal[700] : tokens.surface[0], color: tokens.surface[0],
            border: s.state === 'todo' ? `2px solid ${tokens.surface[300]}` : `${s.state === 'now' ? 3 : 2}px solid ${tokens.teal[700]}`,
          }}>{s.state === 'done' && <CheckIcon sx={{ fontSize: 16 }} />}</Box>
          <Box sx={{ mt: 0.5, fontSize: 14, fontWeight: s.state === 'todo' ? 400 : 700, color: s.state === 'todo' ? 'text.secondary' : tokens.teal[700] }}>{stepLabel(s.key)}</Box>
          <Box sx={{ fontSize: 13, color: 'text.secondary', minHeight: 20 }}>{s.note}</Box>
        </Box>
      ))}
    </Stack>
  )
}
