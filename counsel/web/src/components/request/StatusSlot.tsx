import type { ReactNode } from 'react'
import { Box, Button, Stack, Typography } from '@mui/material'
import { Link } from 'react-router-dom'
import { isoDayText, sessionWhen, tidyWhen } from '@counsel-core/booking.ts'
import type { Center } from '@counsel-core/centers.ts'
import { t } from '@counsel-core/copy.ko.ts'
import { requestBlockText, type RequestBlock } from '@counsel-core/purchases.ts'
import { callsText, isOver, type RequestState } from '@counsel-core/request.ts'
import { methodLabel } from '@counsel-core/sessions.ts'
import type { SessionDetail } from '../../lib/api'
import { tokens } from '../../theme/admin'
import CopyButton from '../CopyButton'

type Look = 'none' | 'stop' | 'done'
const LOOK: Record<Look, { bg: string; edge: string; main: string; sub: string }> = {
  none: { bg: tokens.surface[50], edge: `2px dashed ${tokens.surface[300]}`, main: tokens.teal[900], sub: tokens.text.secondary },
  stop: { bg: tokens.tone.caution.bg, edge: `1px solid ${tokens.tone.caution.bg}`, main: tokens.tone.caution.fg, sub: tokens.text.primary },
  done: { bg: tokens.teal[700], edge: `1px solid ${tokens.teal[700]}`, main: tokens.surface[0], sub: tokens.surface[0] },
}
const white = { bgcolor: tokens.surface[0], '&:hover': { bgcolor: tokens.surface[50] } }

function Panel({ look, label, main, sub, right }: { look: Look; label: string; main: string; sub?: ReactNode; right?: ReactNode }) {
  const c = LOOK[look]
  return (
    <Box data-region="status" role="group" aria-label={label} tabIndex={-1} sx={{ outline: 0, borderRadius: tokens.radius.card, px: { xs: 2, md: 3 }, py: 2.25, display: 'flex', flexDirection: { xs: 'column', md: 'row' }, gap: 2, alignItems: { xs: 'stretch', md: 'center' }, bgcolor: c.bg, border: c.edge }}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body2" sx={{ color: c.sub }}>{label}</Typography>
        <Typography sx={{ fontWeight: 700, fontSize: look === 'done' ? { xs: 22, md: 28 } : 22, lineHeight: 1.35, color: c.main }}>{tidyWhen(main)}</Typography>
        {sub && <Typography variant="body2" component="div" sx={{ mt: 0.25, color: c.sub }}>{sub}</Typography>}
      </Box>
      {right && <Stack direction="row" sx={{ gap: 1, flexShrink: 0, flexWrap: 'wrap', alignItems: 'center' }}>{right}</Stack>}
    </Box>
  )
}

type Props = {
  session: SessionDetail
  request: RequestState
  center: Center | null
  due: { date: string; late: boolean } | null
  block: RequestBlock | null
  // 신청서가 없을 때 구매한 지 며칠 됐는지. 독촉할 때가 아니면 null
  nudgeDays: number | null
  // 주문이 취소되거나 반품됐으면 그 상태(주문 취소). 센터에 요청하는 대신 상담을 취소하게 한다
  closedOrder: string | null
  canAssign: boolean
  canManage: boolean
  onRequest: () => void
  onCancel: () => void
  onComplete: () => void
  now: Date
}

// 상세 맨 위 큰 칸: 이 상담이 지금 어떤 상태이고 무엇을 하면 되는지
export default function StatusSlot({ session: s, request: r, center, due, block, nudgeDays, closedOrder, canAssign, canManage, onRequest, onCancel, onComplete, now }: Props) {
  const name = center?.name ?? t('history.unknownCenter')
  const phone = center?.phone && (
    <CopyButton variant="outlined" value={center.phone} done={t('request.phoneCopied', { phone: center.phone })} failed={t('centerApp.phoneCopyFailed')}
      aria-label={t('request.centerPhoneCopy', { phone: center.phone, center: name })} sx={white}>{t('request.centerPhone', { phone: center.phone })}</CopyButton>
  )

  if (closedOrder && (s.status === 'unassigned' || s.status === 'unable')) {
    return <Panel look="stop" label={closedOrder} main={t('request.orderClosed')} sub={t('request.orderClosedHelp')}
      right={canManage && <Button variant="contained" onClick={onCancel}>{t('request.menu.cancel')}</Button>} />
  }
  if (s.status === 'unassigned') {
    if (block === 'no_application') {
      return <Panel look="none" label={t('request.none')} main={t('request.noApplication')} sub={nudgeDays === null ? t('request.noApplicationHelp') : t('request.noApplicationNudge', { n: nudgeDays })}
        right={<Button variant="outlined" component={Link} to="/admin/counsel/purchases/inbox" sx={white}>{t('request.inbox')}</Button>} />
    }
    if (block) return <Panel look="none" label={t('request.none')} main={t('request.blockedMain')} sub={requestBlockText(block)} />
    const button = canAssign && <Button variant="contained" onClick={onRequest}>{t('request.open')}</Button>
    if (!due) return <Panel look="none" label={t('request.none')} main={t('request.noneMain')} right={button} />
    return due.late
      ? <Panel look="stop" label={t('request.due')} main={t('request.dueLate')} sub={t('request.dueLateHelp', { date: due.date })} right={button} />
      : <Panel look="none" label={t('request.due')} main={t('request.dueMain', { date: due.date })} sub={t('request.duePromise')} right={button} />
  }
  if (s.status === 'requested') {
    const calls = callsText(r, now)
    if (due?.late) return <Panel look="stop" label={t('request.calling', { center: name })} main={t('request.dueLate')} sub={<>{t('request.callingLate', { date: due.date })}<br />{calls}</>} right={phone} />
    return <Panel look="none" label={t('request.calling', { center: name })} sub={calls} right={phone}
      main={due ? t('request.callingDue', { date: due.date }) : r.requestedAt ? t('request.callingSince', { date: isoDayText(r.requestedAt) }) : t('session.status.requested')} />
  }
  if (s.status === 'confirmed' || s.status === 'completed') {
    const method = methodLabel(s.method)
    const how = t(r.booked?.byCenter ? 'request.by.center' : 'request.by.hq', { method: method ? `${method}, ` : '', center: name })
    const over = isOver(s, now)
    return (
      <Panel look="done" label={t('booking.slot')} main={s.scheduled_at ? sessionWhen(s.scheduled_at, s.duration_min, now) : t('center.empty')}
        sub={<>{how}{s.status === 'completed' && <><br />{t('request.completed')}</>}{over && <><br />{t('request.over')}. {t('request.overHelp')}</>}</>}
        right={<>{phone}{over && canManage && <Button variant="contained" onClick={onComplete} sx={{ ...white, color: tokens.teal[700] }}>{t('session.action.complete')}</Button>}</>} />
    )
  }
  if (s.status === 'unable') {
    const why = (
      <>
        {r.stopped?.reason && <Box sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{t('request.reason', { reason: r.stopped.reason })}</Box>}
        {due && (due.late ? t('request.dueLate') : t('request.dueStays', { date: due.date }))}
      </>
    )
    return <Panel look="stop" label={t(r.stopped?.byCenter ? 'request.declined' : 'request.unable', { center: name })} main={block ? t('request.blockedMain') : t('request.again')} sub={block ? requestBlockText(block) : why}
      right={canAssign && !block && <Button variant="contained" onClick={onRequest}>{t('request.openAgain')}</Button>} />
  }
  return <Panel look="none" label={t('session.status.cancelled')} main={t('request.cancelled')} sub={r.stopped?.reason && t('request.reason', { reason: r.stopped.reason })} />
}
