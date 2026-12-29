import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Box, InputAdornment, TextField, Typography } from '@mui/material'
import SearchIcon from '@mui/icons-material/Search'
import { kstToday } from '@counsel-core/booking.ts'
import { t } from '@counsel-core/copy.ko.ts'
import { formatKstDate } from '@seorap-core/time.ts'
import { SessionList, type Visit } from '../../components/center/SessionRow'
import { H2, Sub } from '../../components/center/ui'
import { useCenterHome } from './centerHome'

// 이 센터가 맡은 상담을 모두 찾아보는 화면. 앞으로 있을 상담은 가까운 날부터, 지난 상담은 달마다 묶어 최근 것부터 보인다
export default function ListPage() {
  const { home } = useCenterHome()
  const [params, setParams] = useSearchParams()
  // 입력 칸은 화면의 값을 쓰고 주소는 뒤따라 맞춘다. 주소는 늦게 바뀌어 그 값을 그대로 쓰면 한글 조합이 끊긴다
  const [q, setQ] = useState(params.get('q') ?? '')
  const search = (v: string) => { setQ(v); setParams(v ? { q: v } : {}, { replace: true }) }
  const word = q.replace(/\s/g, '')
  const today = kstToday(new Date())
  const all = home.sessions.filter((s): s is Visit => s.status !== 'requested' && !!s.scheduled_at)
  const found = all.filter((s) => (s.client_name ?? '').replace(/\s/g, '').includes(word)).map((s) => ({ s, day: formatKstDate(s.scheduled_at!) }))
    .sort((a, b) => Date.parse(a.s.scheduled_at!) - Date.parse(b.s.scheduled_at!))
  const upcoming = found.filter((x) => x.day >= today && x.s.status !== 'completed')
  const past = found.filter((x) => !upcoming.includes(x)).reverse()
  const groups = [
    { title: t('list.upcoming'), items: upcoming },
    ...[...new Set(past.map((x) => x.day.slice(0, 7)))].map((month) => ({
      title: t('list.month', { y: month.slice(0, 4), m: Number(month.slice(5)) }), items: past.filter((x) => x.day.startsWith(month)),
    })),
  ].filter((g) => g.items.length > 0)
  const from = `/center/list${q ? `?${new URLSearchParams({ q })}` : ''}`

  return (
    <Box>
      <Typography variant="h5" component="h1">{t('nav.sessions')}</Typography>
      <Sub sx={{ mt: 0.5, mb: 2 }}>{t('list.help')}</Sub>
      {all.length > 0 && (
        <TextField size="small" type="search" placeholder={t('list.search')} value={q} onChange={(e) => search(e.target.value)}
          sx={{ width: { xs: '100%', md: 320 } }} slotProps={{ htmlInput: { 'aria-label': t('list.search') }, input: { startAdornment: <InputAdornment position="start"><SearchIcon /></InputAdornment> } }} />
      )}
      {groups.length === 0 && <Sub sx={{ py: 3 }}>{all.length > 0 ? t('list.none', { q }) : t('list.empty')}</Sub>}
      {groups.map((g) => (
        <Box key={g.title} component="section" sx={{ mt: 3 }}>
          <Box sx={{ mb: 1, display: 'flex', gap: 1, alignItems: 'baseline' }}><H2>{g.title}</H2><Sub>{t('list.count', { n: g.items.filter((x) => x.s.status !== 'cancelled').length })}</Sub></Box>
          <SessionList items={g.items.map((x) => x.s)} from={from} />
        </Box>
      ))}
    </Box>
  )
}
