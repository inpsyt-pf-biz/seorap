import { useCallback, useEffect, useState, type MouseEvent } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { Alert, Box, Button, Chip, Divider, IconButton, Menu, MenuItem, Stack, Tab, Tabs, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import Toast from '@seorap-web/components/Toast.tsx'
import { formatKstDate } from '@seorap-core/time.ts'
import type { Center } from '@counsel-core/centers.ts'
import { t, type CopyKey } from '@counsel-core/copy.ko.ts'
import { dayDiff } from '@counsel-core/dateRange.ts'
import { errorText, toCounselError, type CounselError } from '@counsel-core/errors.ts'
import { APPLICATION_NUDGE_DAYS, PURCHASE_TYPES, purchaseTypeLabel, requestBlock, sessionStatusLabel, type PurchaseType } from '@counsel-core/purchases.ts'
import { bookingSteps, focusSession, isOver, requestDue, requestState, wishText } from '@counsel-core/request.ts'
import { allowedActions, type SessionAction } from '@counsel-core/sessions.ts'
import ExamDeadline from '../../../components/ExamDeadline'
import ExamsTab from '../../../components/ExamsTab'
import NotesPanel from '../../../components/NotesPanel'
import { ErrorBox, Loading } from '../../../components/PageState'
import { ApplicationTab, OrderTab } from '../../../components/PurchaseSections'
import CenterNote, { NoticeBox } from '../../../components/request/CenterNote'
import ClientInfo from '../../../components/request/ClientInfo'
import RequestDialog from '../../../components/request/RequestDialog'
import SessionLog from '../../../components/request/SessionLog'
import StatusSlot from '../../../components/request/StatusSlot'
import SessionActionDialog from '../../../components/SessionActionDialog'
import SessionStatusChip from '../../../components/SessionStatusChip'
import StepLine from '../../../components/StepLine'
import { getPurchaseDetail, listCenters, resolveNaverReview, setPurchaseType, type PurchaseDetail } from '../../../lib/api'
import { usePageCommands } from '../../../shell/commands'
import { hasCap, useSession } from '../../../shell/session'

const TABS = ['application', 'exams', 'naver', 'notes'] as const
type TabKey = (typeof TABS)[number]
type Notice = { message: string; key: number }

// 구매 건 상세. 맨 위에 지금 상태와 할 일을 크게 두고, 여기서 바로 센터에 예약을 요청한다.
// 아래 왼쪽은 고객과 기록, 오른쪽은 신청서·검사·주문 정보·메모. 회차가 여럿이면 하나씩 골라 본다
export default function PurchaseDetailPage() {
  const { id = '' } = useParams()
  const back = (useLocation().state as { back?: string } | null)?.back ?? '/admin/counsel/purchases'
  const { state } = useSession()
  const [detail, setDetail] = useState<PurchaseDetail | null>(null)
  const [centers, setCenters] = useState<Center[]>([])
  const [error, setError] = useState<CounselError | null>(null)
  const [tab, setTab] = useState<TabKey>('application')
  const [picked, setPicked] = useState<string | null>(null)
  const [dialog, setDialog] = useState<'request' | SessionAction | null>(null)
  const [menu, setMenu] = useState<HTMLElement | null>(null)
  const [type, setType] = useState<PurchaseType | ''>('')
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<CounselError | null>(null)
  const [behind, setBehind] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  usePageCommands(() => TABS.map((k) => ({ id: `tab-${k}`, label: t('palette.tab', { name: t(`purchaseDetail.tab.${k}` as CopyKey) }), run: () => setTab(k) })), [])

  const load = useCallback(async () => {
    const [d, c] = await Promise.all([getPurchaseDetail(id), listCenters()])
    setDetail(d)
    setCenters(c)
  }, [id])
  useEffect(() => { load().catch((e: unknown) => setError(toCounselError(e))) }, [load])

  // 다른 창에 다녀오면 그사이 센터가 바꾼 것을 다시 읽는다. 창을 열어 고치던 중이면 그대로 둔다
  const idle = dialog === null && !busy
  useEffect(() => {
    if (!idle) return
    const onVisible = () => { if (document.visibilityState === 'visible') load().catch(() => {}) }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [idle, load])

  // 바꾼 뒤에는 상세를 다시 읽고 나서야 다음 일을 받는다(옛 version 으로 두 번 보내지 않게)
  // 저장은 됐는데 다시 읽지 못했으면, 저장이 안 된 줄 알고 또 누르지 않게 따로 알린다
  const reload = useCallback(() => load().then(() => setBehind(false), () => setBehind(true)), [load])
  const refresh = useCallback(async (message: string) => {
    await reload()
    setNotice({ message, key: Date.now() })
  }, [reload])
  const act = async (work: () => Promise<unknown>, message: string) => {
    setBusy(true)
    setActionError(null)
    try {
      await work()
      await refresh(message)
    } catch (e) {
      setActionError(toCounselError(e))
    } finally {
      setBusy(false)
    }
  }

  if (error) return <ErrorBox message={errorText(error)} />
  if (!detail) return <Loading />

  const now = new Date()
  const today = formatKstDate(now.toISOString())
  const a = detail.application
  const text = (k: string) => (typeof a?.[k] === 'string' ? (a[k] as string) : null)
  const name = text('client_name') ?? text('guardian_name') ?? detail.orderer?.name_masked ?? t('center.empty')
  const canManage = hasCap(state, 'purchase.manage')
  const canSession = hasCap(state, 'session.manage')
  const canAssign = hasCap(state, 'session.assign')
  const block = requestBlock(a as Parameters<typeof requestBlock>[0])
  const submittedAt = a ? text('submitted_at') ?? detail.purchase.created_at : null
  const waited = dayDiff(formatKstDate(detail.purchase.paid_at ?? detail.purchase.created_at), today)

  const s = detail.sessions.find((x) => x.id === picked) ?? focusSession(detail.sessions, now)
  const request = s && requestState(s, detail.events)
  const due = request && requestDue(request, submittedAt, now)
  const center = centers.find((c) => c.id === s?.center_id) ?? null
  // 자주 쓰는 일은 단추로, 나머지는 더 보기에 둔다. 상담일이 지난 건의 상담 완료는 위 큰 칸에 있다
  const actions = s && canSession ? allowedActions(s.status) : []
  const more = actions.filter((x) => x !== 'reschedule' && !(x === 'complete' && s && isOver(s, now)))
  const openAction = (x: SessionAction) => { setMenu(null); setDialog(x) }
  const live = detail.sessions.filter((x) => x.status !== 'cancelled')

  return (
    <Stack useFlexGap spacing={2.25}>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1.25, flexWrap: 'wrap' }}>
        <IconButton component={Link} to={back} edge="start" aria-label={t('purchaseDetail.back')}><ArrowBackIcon /></IconButton>
        <Typography variant="h5" component="h1">{name}</Typography>
        {s && <SessionStatusChip status={s.status} />}
        <Chip size="small" label={purchaseTypeLabel(detail.purchase.purchase_type)} color={detail.purchase.purchase_type ? 'default' : 'warning'} variant="outlined" />
        <Box sx={{ flexGrow: 1 }} />
        {s?.status === 'requested' && canAssign && !block && <Button variant="outlined" onClick={() => setDialog('request')}>{t('request.change')}</Button>}
        {actions.includes('reschedule') && <Button variant="outlined" onClick={() => setDialog('reschedule')}>{t('session.action.reschedule')}</Button>}
        {more.length > 0 && <Button variant="outlined" aria-haspopup="menu" aria-expanded={!!menu} onClick={(e: MouseEvent<HTMLElement>) => setMenu(e.currentTarget)}>{t('request.more')}</Button>}
        <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)}>
          {more.map((x) => <MenuItem key={x} onClick={() => openAction(x)}>{t(`request.menu.${x}` as CopyKey)}</MenuItem>)}
        </Menu>
      </Stack>

      {actionError && <Alert severity="error">{errorText(actionError)}</Alert>}
      {behind && <Alert severity="warning" action={<Button size="small" color="inherit" onClick={() => void reload()}>{t('booking.reload')}</Button>}>{t('purchaseDetail.behind')}</Alert>}
      {detail.purchase.purchase_type === null && canManage && (
        <Alert severity="info" action={
          <Stack direction="row" sx={{ gap: 1, alignItems: 'center' }}>
            <TextField select size="small" label={t('purchase.field.type')} value={type} onChange={(e) => setType(e.target.value as PurchaseType)} sx={{ minWidth: 140 }}>
              {PURCHASE_TYPES.map((p) => <MenuItem key={p} value={p}>{purchaseTypeLabel(p)}</MenuItem>)}
            </TextField>
            <Button size="small" variant="contained" disabled={!type || busy}
              onClick={() => type && void act(() => setPurchaseType(id, detail.purchase.version, type), t('purchaseDetail.typeSaved'))}>
              {t('purchaseDetail.save')}
            </Button>
          </Stack>
        }>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>{t('purchaseDetail.setType')}</Typography>
          <Typography variant="caption">{t('purchaseDetail.setTypeHelp')}</Typography>
        </Alert>
      )}
      {detail.naver?.needs_review && (
        <Alert severity="warning" action={canManage
          ? <Button size="small" color="inherit" disabled={busy} onClick={() => void act(() => resolveNaverReview(id), t('naver.reviewResolved'))}>{t('naver.reviewResolve')}</Button>
          : undefined}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>{t('naver.review')}</Typography>
          <Typography variant="caption">{detail.naver.review_reason}</Typography>
        </Alert>
      )}

      {s && detail.sessions.length > 1 && (
        <ToggleButtonGroup exclusive size="small" value={s.id} aria-label={t('request.whichSession')} onChange={(_, v: string | null) => { if (v) setPicked(v) }} sx={{ flexWrap: 'wrap' }}>
          {detail.sessions.map((x) => <ToggleButton key={x.id} value={x.id} sx={{ px: 2 }}>{t('session.seq', { n: x.seq })} {sessionStatusLabel(x.status)}</ToggleButton>)}
        </ToggleButtonGroup>
      )}
      {!s && <Alert severity="info">{t('session.none')}</Alert>}
      {s && request && (
        <>
          <StatusSlot session={s} request={request} center={center} due={due ?? null} block={block} nudgeDays={waited >= APPLICATION_NUDGE_DAYS ? waited : null}
            canAssign={canAssign} canManage={canSession} onRequest={() => setDialog('request')} onComplete={() => setDialog('complete')} now={now} />
          {s.status === 'requested' && <NoticeBox sessionId={s.id} due={due ?? null} />}
          {(s.status === 'requested' || s.status === 'confirmed') && <CenterNote key={s.id} sessionId={s.id} note={request.note} canWrite={canAssign} onChanged={refresh} />}
          <StepLine steps={bookingSteps({ session: s, request, submittedAt, tests: detail.tests }, now)} />
        </>
      )}

      <Divider />
      <Stack direction={{ xs: 'column', md: 'row' }} sx={{ gap: 3.5 }}>
        <Stack divider={<Divider />} spacing={2} sx={{ width: { md: 270 }, flexShrink: 0 }}>
          <ClientInfo d={detail} seq={s?.seq ?? 1} />
          {s && <SessionLog events={detail.events.filter((e) => e.session_id === s.id)} centers={centers} names={detail.names} />}
        </Stack>
        <Divider orientation="vertical" flexItem sx={{ display: { xs: 'none', md: 'block' } }} />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Tabs value={tab} onChange={(_, v: TabKey) => setTab(v)} variant="scrollable" scrollButtons={false} sx={{ mb: 2, borderBottom: 1, borderColor: 'divider' }}>
            {TABS.map((k) => <Tab key={k} value={k} label={k === 'notes' && detail.notes.length > 0 ? `${t('purchaseDetail.tab.notes')} ${detail.notes.length}` : t(`purchaseDetail.tab.${k}` as CopyKey)} />)}
          </Tabs>
          {tab === 'application' && <ApplicationTab d={detail} seq={s?.seq ?? 1} />}
          {tab === 'exams' && (
            <Stack spacing={2}>
              {/* 검사는 구매 건 단위라 회차가 하나일 때만 기한선을 그린다 */}
              {s && live.length <= 1 && <ExamDeadline session={s} tests={detail.tests} paidAt={detail.purchase.paid_at} today={today} />}
              <ExamsTab d={detail} />
            </Stack>
          )}
          {tab === 'naver' && <OrderTab d={detail} showSettlement={hasCap(state, 'settlement.view')} />}
          {tab === 'notes' && <NotesPanel purchaseId={id} notes={detail.notes} names={detail.names} canWrite={hasCap(state, 'note.write')} onChanged={refresh} />}
        </Box>
      </Stack>

      {s && dialog === 'request' && (
        <RequestDialog session={s} centers={centers} wish={wishText({ preferred_schedule: text('preferred_schedule'), preferred_method: text('preferred_method') }, s.seq)}
          residence={text('residence')} product={detail.purchase.product_name ?? text('test_name')} onClose={() => setDialog(null)} onDone={async (m) => { await refresh(m); setDialog(null) }}
          onReload={() => { setDialog(null); void reload() }} />
      )}
      {s && dialog && dialog !== 'request' && (
        <SessionActionDialog session={s} action={dialog} onClose={() => setDialog(null)} onDone={async (m) => { await refresh(m); setDialog(null) }} />
      )}
      {notice && <Toast key={notice.key} message={notice.message} open onClose={() => setNotice(null)} />}
    </Stack>
  )
}
