import { Box, Typography } from '@mui/material'
import { sessionSpan, visitText } from '@counsel-core/booking.ts'
import type { Center } from '@counsel-core/centers.ts'
import { t, type CopyKey } from '@counsel-core/copy.ko.ts'
import { shownEvents } from '@counsel-core/sessions.ts'
import type { LoggedEvent } from '../../lib/api'
import { H2, Sub } from '../center/ui'

type Props = { events: LoggedEvent[]; centers: Center[]; names: Record<string, string> }
type Line = { text: string; more?: string | null }
// 들어온 길은 기록의 메모로 가른다. 메모가 없으면 구글시트다
const IMPORTED: Record<string, CopyKey> = { '네이버 주문': 'log.imported.naver', '서랍 신청서': 'log.imported.seorap' }

// 상담 한 회차에 있었던 일을 최근 것부터 보인다. 센터가 한 일은 센터가, 나머지는 누가 했는지 이름을 붙인다
export default function SessionLog({ events: all, centers, names }: Props) {
  const events = shownEvents(all)
  const center = (id: string | null) => centers.find((c) => c.id === id)?.name ?? t('history.unknownCenter')
  // 안 받으신 전화는 요청마다 다시 1번째부터 센다
  const nth = new Map<number, number>()
  let n = 0
  for (const e of [...events].reverse()) {
    if (e.kind === 'assigned' || e.kind === 'reassigned') n = 0
    if (e.kind === 'missed_call') nth.set(e.id, ++n)
  }

  const line = (e: LoggedEvent): Line => {
    const when = visitText(e.to_scheduled_at, e.to_duration_min, e.to_method)
    const by = e.by_center ? 'center' : 'hq'
    switch (e.kind) {
      case 'created': return { text: t('log.created') }
      case 'imported': return { text: t((e.note && IMPORTED[e.note]) || 'log.imported') }
      case 'assigned': return { text: t('log.requested', { center: center(e.to_center) }), more: e.note }
      case 'reassigned': return { text: e.from_center === e.to_center ? t('log.requested', { center: center(e.to_center) }) : t('log.moved', { from: center(e.from_center), to: center(e.to_center) }), more: e.note }
      case 'center_note': return { text: t(e.note ? 'log.note' : 'log.noteCleared'), more: e.note }
      case 'missed_call': return { text: t('log.missed', { n: nth.get(e.id) ?? 1 }) }
      case 'call_undone': return { text: '' }
      case 'rescheduled': return {
        text: t(`log.rescheduled.${by}`, { when }),
        more: [e.from_scheduled_at && t('log.before', { when: visitText(e.from_scheduled_at, e.from_duration_min, e.from_method) }), e.note].filter(Boolean).join('\n'),
      }
      case 'status_changed':
        if (e.to_status === 'confirmed') return { text: t(`log.confirmed.${by}`, { when }), more: e.note }
        if (e.to_status === 'completed') return { text: t('log.completed'), more: e.note }
        if (e.to_status === 'unable') return { text: e.by_center ? t('log.declined', { center: center(e.to_center) }) : t('log.unable'), more: e.note }
        return { text: t('log.cancelled'), more: e.note }
    }
  }

  return (
    <Box>
      <H2>{t('log.title')}</H2>
      {events.length === 0 && <Sub sx={{ pt: 1 }}>{t('history.empty')}</Sub>}
      {events.map((e) => {
        const { text, more } = line(e)
        const who = e.by_center ? null : e.actor ? names[e.actor] : t('history.system')
        return (
          <Box key={e.id} sx={{ pt: 1.25 }}>
            <Sub sx={{ fontSize: 13 }}>{[sessionSpan(e.at, null), who].filter(Boolean).join(', ')}</Sub>
            <Typography variant="body2" sx={{ fontWeight: 500 }}>{text}</Typography>
            {more && <Sub sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{more}</Sub>}
          </Box>
        )
      })}
    </Box>
  )
}
