import { Box } from '@mui/material'
import type { LedgerAvailability } from '@seorap-core/counselForm.ts'
import { t } from '@counsel-core/copy.ko.ts'
import { tokens } from '../theme/admin'

const DAYS = ['평일', '토요일', '일요일']
const SLOTS = ['오전', '오후', '저녁']
const union = (base: string[], more: string[]) => [...new Set([...base, ...more])]

// 고객이 신청서에서 고른 요일과 시간대. 고른 칸은 색을 칠하고 시간을 적는다. 신청서마다 요일과 시간대 이름이 다를 수 있어 없는 이름은 뒤에 붙인다
export default function WishGrid({ cells }: { cells: LedgerAvailability['cells'] }) {
  const days = union(DAYS, cells.map((c) => c.day))
  const slots = union(SLOTS, cells.map((c) => c.slot))
  const cell = { height: 34, textAlign: 'center' as const, fontSize: 13, borderRadius: '6px', p: 0 }
  return (
    <Box component="table" sx={{ width: '100%', maxWidth: 420, borderCollapse: 'separate', borderSpacing: 4, m: '0 -4px', tableLayout: 'fixed' }}>
      <thead>
        <tr>
          <Box component="td" sx={{ width: 64 }} />
          {slots.map((s) => <Box key={s} component="th" scope="col" sx={{ fontSize: 13, fontWeight: 400, color: 'text.secondary' }}>{s}</Box>)}
        </tr>
      </thead>
      <tbody>
        {days.map((d) => (
          <tr key={d}>
            <Box component="th" scope="row" sx={{ fontSize: 14, fontWeight: 400, textAlign: 'left', whiteSpace: 'nowrap' }}>{d}</Box>
            {slots.map((s) => {
              // 이름이 같은 시간대를 둘 이상 고를 수 있어(오후 12~15시, 오후 15~18시) 한 칸에 모두 적는다
              const on = cells.filter((c) => c.day === d && c.slot === s)
              return on.length > 0
                ? <Box key={s} component="td" sx={{ ...cell, fontWeight: 600, bgcolor: tokens.teal[100], color: tokens.teal[700], border: `1px solid ${tokens.brand[300]}` }}>{on.map((c) => c.hours).filter(Boolean).join(', ') || t('phone.freeDay')}</Box>
                : <Box key={s} component="td" sx={{ ...cell, color: 'text.secondary', bgcolor: tokens.surface[50], border: `1px solid ${tokens.surface[200]}` }}>-</Box>
            })}
          </tr>
        ))}
      </tbody>
    </Box>
  )
}
