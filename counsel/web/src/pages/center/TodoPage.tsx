import { Link } from 'react-router-dom'
import { Box, Button, Stack, Typography } from '@mui/material'
import { contactBy, dayText, isoDayText, kstToday, preferredMethodText, splitSchedule } from '@counsel-core/booking.ts'
import { t } from '@counsel-core/copy.ko.ts'
import { formatKstDate } from '@seorap-core/time.ts'
import PhoneButton, { Guardian, phoneOf } from '../../components/center/PhoneButton'
import { guardianText } from '../../components/center/guardian'
import { MissedText } from '../../components/center/MissedCall'
import { SessionList, type Visit } from '../../components/center/SessionRow'
import { H2, Row, Sub, Tag } from '../../components/center/ui'
import type { CenterRequested } from '../../lib/api'
import { tokens } from '../../theme/admin'
import { useCenterHome } from './centerHome'

function RequestCard({ s }: { s: CenterRequested }) {
  const { available, call, wish } = splitSchedule(s.preferred_schedule, s.preferred_method, s.seq)
  const due = contactBy(s, new Date())
  return (
    <Box component="li" sx={{
      border: `1px solid ${tokens.surface[300]}`, borderRadius: tokens.radius.card, p: { xs: 2, md: 2.25 }, bgcolor: tokens.surface[0],
      display: 'flex', flexDirection: { xs: 'column', md: 'row' }, gap: 2, alignItems: { xs: 'stretch', md: 'center' },
    }}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Stack direction="row" sx={{ gap: 0.75, alignItems: 'center', flexWrap: 'wrap', mb: 0.75 }}>
          <Typography component="h3" sx={{ fontWeight: 700, fontSize: 18 }}>{s.client_name ?? t('center.empty')}</Typography>
          {s.seq_count > 1 && <Tag>{t('centerApp.seq', { n: s.seq })}</Tag>}
          {due?.late
            ? <Tag tone={tokens.tone.caution}>{t('todo.late')}</Tag>
            : <Tag>{due ? t('todo.due', { date: due.date }) : t('todo.submitted', { date: isoDayText(s.submitted_at) })}</Tag>}
        </Stack>
        {s.missed_calls > 0 && <Box sx={{ mb: 0.75 }}><MissedText s={s} /></Box>}
        <Row label={t('todo.callTime')}>{call}</Row>
        <Row label={t('centerApp.guardianPlain')}>{guardianText(s) && <Guardian contact={s} />}</Row>
        <Row label={t('todo.wish')}>{wish}</Row>
        <Row label={t('todo.available')}>{available}</Row>
        <Row label={t('todo.counsel')}>{[s.product_name, preferredMethodText(s.preferred_method)].filter(Boolean).join(', ')}</Row>
        {s.note && (
          <Box sx={{ mt: 1, bgcolor: tokens.teal[50], borderRadius: tokens.radius.control, px: 1.5, py: 1 }}>
            <Sub>{t('todo.note')}</Sub>
            <Typography variant="body2" sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{s.note}</Typography>
          </Box>
        )}
      </Box>
      <Stack direction="row" sx={{ gap: 1 }}>
        <PhoneButton contact={s} full call />
        <Button component={Link} to={`/center/sessions/${s.id}`} variant="contained" sx={{ flex: { xs: 1, md: 'none' }, whiteSpace: 'nowrap' }}>{t('todo.open')}</Button>
      </Stack>
    </Box>
  )
}

const listSx = { listStyle: 'none', m: 0, p: 0 }

// 센터가 로그인하면 처음 보는 화면. 위에는 전화할 고객, 아래에는 오늘부터의 상담.
// 인싸이트가 취소한 상담도 그날까지 남겨, 센터가 그 시간을 비워 두고 기다리지 않게 한다
export default function TodoPage() {
  const { home } = useCenterHome()
  const today = kstToday(new Date())
  const requests = home.sessions.filter((s) => s.status === 'requested')
  // 한 고객이 상담을 여러 번 받으면 요청도 여러 건이지만 전화할 사람은 한 명이다
  const people = new Set(requests.map((s) => `${s.client_name}|${phoneOf(s)}`)).size
  const upcoming = home.sessions.filter((s): s is Visit => (s.status === 'confirmed' || s.status === 'cancelled') && !!s.scheduled_at && formatKstDate(s.scheduled_at) >= today)
  return (
    <Box>
      <Typography variant="h5" component="h1">{t('todo.title')}</Typography>
      <Sub sx={{ mt: 0.5, mb: 3 }}>{requests.length > 0 ? t('todo.count', { date: dayText(today), n: people }) : t('todo.countNone', { date: dayText(today) })}</Sub>
      <Box sx={{ mb: 1 }}><H2>{t(requests.length > 0 ? 'todo.call' : 'todo.callNone')}</H2></Box>
      {requests.length > 0
        ? <Stack component="ul" sx={{ ...listSx, gap: 1.5 }}>{requests.map((s) => <RequestCard key={s.id} s={s} />)}</Stack>
        : <Sub sx={{ py: 1 }}>{t('todo.callEmpty')}</Sub>}
      <Box sx={{ mt: 3.5, mb: 1 }}><H2>{t('todo.upcoming')}</H2></Box>
      {upcoming.length > 0
        ? <SessionList items={upcoming} />
        : <Sub sx={{ py: 1 }}>{t('todo.upcomingEmpty')}</Sub>}
    </Box>
  )
}
