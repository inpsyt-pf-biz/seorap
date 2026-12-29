import { Alert } from '@mui/material'
import { visitText } from '@counsel-core/booking.ts'
import { t } from '@counsel-core/copy.ko.ts'
import { sessionStatusLabel } from '@counsel-core/purchases.ts'
import type { SessionDetail } from '../lib/api'

// 창을 연 채 새로 불러온 뒤, 지금 상담이 어떤지 알리고 그래도 할 일인지 확인하게 한다
export default function ReloadedNote({ session: s, center, allowed }: { session: SessionDetail; center: string | null; allowed: boolean }) {
  const now = [sessionStatusLabel(s.status), center, s.status === 'confirmed' && visitText(s.scheduled_at, s.duration_min, s.method)].filter(Boolean).join(', ')
  return <Alert severity={allowed ? 'info' : 'warning'}>{t(allowed ? 'session.reloaded' : 'session.reloadedNo', { now })}</Alert>
}
