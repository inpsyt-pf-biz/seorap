import { Link } from 'react-router-dom'
import { Box, ButtonBase, Paper, Typography } from '@mui/material'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import { sessionSpan, sessionWhen, tidyWhen } from '@counsel-core/booking.ts'
import { t } from '@counsel-core/copy.ko.ts'
import { methodLabel } from '@counsel-core/sessions.ts'
import type { CenterItem, CenterRequested } from '../../lib/api'
import { tokens } from '../../theme/admin'
import { usePhone } from './usePhone'
import { Sub, Tag } from './ui'

export type Visit = Exclude<CenterItem, CenterRequested>

// 잡힌 상담 한 줄. 누르면 상담 상세로 가고, 돌아올 때는 from 으로 온다
export function SessionRow({ s, from }: { s: Visit; from?: string }) {
  const phone = usePhone()
  const cancelled = s.status === 'cancelled'
  const tests = s.status !== 'confirmed' || s.tests_total === 0 ? null : s.tests_left === 0 ? t('todo.testsDone') : t('todo.testsLeft', { total: s.tests_total, left: s.tests_left })
  const who = [s.client_name, methodLabel(s.method)].filter(Boolean).join(', ')
  return (
    <Box component="li" sx={{ '& + &': { borderTop: `1px solid ${tokens.surface[200]}` } }}>
      <ButtonBase component={Link} to={`/center/sessions/${s.id}`} state={{ from }} sx={{ width: '100%', px: { xs: 2, md: 2.25 }, py: 1.5, gap: 2, justifyContent: 'flex-start', textAlign: 'left', '&:hover': { bgcolor: tokens.surface[50] } }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography component="div" sx={{ fontWeight: 700, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
            <Box component="span" sx={cancelled ? { color: 'text.secondary', textDecoration: 'line-through' } : undefined}>{s.scheduled_at ? tidyWhen((phone ? sessionSpan : sessionWhen)(s.scheduled_at, s.duration_min)) : t('center.empty')}</Box>
            {cancelled && <Tag tone={tokens.tone.warm}>{t('todo.cancelled')}</Tag>}
            {s.status === 'completed' && <Tag>{t('list.done')}</Tag>}
          </Typography>
          <Sub>{phone ? who : [who, tests].filter(Boolean).join(' · ')}</Sub>
          {phone && tests && <Sub>{tests}</Sub>}
        </Box>
        <ChevronRightIcon sx={{ color: 'text.secondary' }} />
      </ButtonBase>
    </Box>
  )
}

export const SessionList = ({ items, from }: { items: Visit[]; from?: string }) => (
  <Paper component="ul" sx={{ listStyle: 'none', m: 0, p: 0, borderRadius: tokens.radius.card, overflow: 'hidden' }}>{items.map((s) => <SessionRow key={s.id} s={s} from={from} />)}</Paper>
)
