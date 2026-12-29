import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { Alert, Box, Button, Chip, Divider, IconButton, Menu, MenuItem, Stack, Tab, Tabs, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import Toast from '@seorap-web/components/Toast.tsx'
import { formatKstDate } from '@seorap-core/time.ts'
import { leadSession, orderTodo } from '@counsel-core/board.ts'
import type { Center } from '@counsel-core/centers.ts'
import { t, type CopyKey } from '@counsel-core/copy.ko.ts'
import { dayDiff } from '@counsel-core/dateRange.ts'
import { CounselError, errorText, toCounselError } from '@counsel-core/errors.ts'
import { orderStatusText, orderTone } from '@counsel-core/naverOrder.ts'
import { APPLICATION_NUDGE_DAYS, PURCHASE_TYPES, purchaseTypeLabel, requestBlock, sessionStatusLabel, type ApplicationSummary, type PurchaseType } from '@counsel-core/purchases.ts'
import { bookingSteps, isFresh, isOver, requestDue, requestState, wishText } from '@counsel-core/request.ts'
import { allowedActions, takesCenterNote, type SessionAction } from '@counsel-core/sessions.ts'
import ExamDeadline from '../../../components/ExamDeadline'
import ExamsTab from '../../../components/ExamsTab'
import NotesPanel from '../../../components/NotesPanel'
import { ErrorBox, Loading } from '../../../components/PageState'
import { ApplicationTab, OrderTab } from '../../../components/PurchaseSections'
import CenterNote, { NoteDialog, NoticeBox } from '../../../components/request/CenterNote'
import ClientInfo from '../../../components/request/ClientInfo'
import RequestDialog from '../../../components/request/RequestDialog'
import SessionLog from '../../../components/request/SessionLog'
import StatusSlot from '../../../components/request/StatusSlot'
import SessionActionDialog from '../../../components/SessionActionDialog'
import SessionStatusChip from '../../../components/SessionStatusChip'
import StepLine from '../../../components/StepLine'
import { getPurchaseDetail, listCenters, markSessionSeen, resolveNaverReview, setPurchaseType, type PurchaseDetail, type SessionDetail } from '../../../lib/api'
import { usePageCommands } from '../../../shell/commands'
import { hasCap, useSession } from '../../../shell/session'

const TABS = ['application', 'exams', 'naver', 'notes'] as const
type TabKey = (typeof TABS)[number]
type Notice = { message: string; key: number }
// 열어 둔 창. 여는 때의 회차와 센터에 남긴 말을 붙잡아 두어, 뒤에서 다시 읽어도 하려던 일의 대상이 바뀌지 않는다
type Opened = { kind: 'request' | 'note' | SessionAction; session: SessionDetail; note: string | null }

// 목록과 같은 순서로 먼저 볼 회차를 고르려고 목록의 한 줄과 같은 모양으로 바꾼다
const asRow = (d: PurchaseDetail) => ({
  paid_at: d.purchase.paid_at, created_at: d.purchase.created_at, purchase_tests: d.tests, applications: d.application as ApplicationSummary | null,
  sessions: d.sessions.map((s) => ({ ...s, events: d.events.filter((e) => e.session_id === s.id) })),
})

// 구매 건 상세. 맨 위에 지금 상태와 할 일을 크게 두고, 여기서 바로 센터에 예약을 요청한다.
// 아래 왼쪽은 고객과 기록, 오른쪽은 신청서·검사·주문 정보·메모. 회차가 여럿이면 하나씩 골라 본다
export default function PurchaseDetailPage() {
  const { id = '' } = useParams()
  const from = useLocation().state as { back?: string } | null
  // 보고 있는 회차는 주소에 적는다. 새로 고치거나 주소를 보내도 같은 회차가 열린다
  const [params, setParams] = useSearchParams()
  const showSession = (v: string) => setParams({ session: v }, { replace: true, state: from })
  const back = from?.back ?? '/admin/counsel/purchases'
  const { state } = useSession()
  const [detail, setDetail] = useState<PurchaseDetail | null>(null)
  const [centers, setCenters] = useState<Center[]>([])
  const [error, setError] = useState<CounselError | null>(null)
  const [tab, setTab] = useState<TabKey>('application')
  // 주소에 회차가 없을 때 보일 회차. 처음 읽었을 때 먼저 볼 회차를 골라 붙잡아 둔다
  const [lead, setLead] = useState<string | null>(null)
  const [dialog, setDialog] = useState<Opened | null>(null)
  const [menu, setMenu] = useState<HTMLElement | null>(null)
  const [type, setType] = useState<PurchaseType | ''>('')
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<CounselError | null>(null)
  // 화면이 예전 것일 때: 저장은 됐는데 다시 읽지 못했거나(saved), 그냥 다시 읽지 못했거나(read)
  const [behind, setBehind] = useState<'saved' | 'read' | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  usePageCommands(() => TABS.map((k) => ({ id: `tab-${k}`, label: t('palette.tab', { name: t(`purchaseDetail.tab.${k}` as CopyKey) }), run: () => setTab(k) })), [])

  // 여러 번 겹쳐 읽으면 마지막에 시작한 것만 화면에 쓴다
  const turn = useRef(0)
  const load = useCallback(async () => {
    const mine = ++turn.current
    const read = await Promise.all([getPurchaseDetail(id), listCenters()]).catch((e: unknown) => { if (mine === turn.current) throw e })
    if (!read || mine !== turn.current) return null
    const [d, c] = read
    setDetail(d)
    setCenters(c)
    setBehind(null)
    setLead((p) => (d.sessions.some((x) => x.id === p) ? p : leadSession(asRow(d), new Date())?.id ?? null))
    return d
  }, [id])
  const reread = useCallback(() => load().catch((e: unknown) => { setBehind((b) => b ?? 'read'); setError(toCounselError(e)) }), [load])
  useEffect(() => { load().catch((e: unknown) => setError(toCounselError(e))) }, [load])

  // 다른 창에 다녀오면 그사이 센터가 바꾼 것을 다시 읽는다. 창을 열어 고치던 중이면 그대로 둔다
  const idle = dialog === null && !busy
  useEffect(() => {
    if (!idle) return
    const onVisible = () => { if (document.visibilityState === 'visible') void reread() }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [idle, reread])

  // 바꾼 뒤에는 상세를 다시 읽고 나서야 다음 일을 받는다(옛 version 으로 두 번 보내지 않게)
  // 저장은 됐는데 다시 읽지 못했으면, 저장이 안 된 줄 알고 또 누르지 않게 따로 알린다
  const refresh = useCallback(async (message: string) => {
    await load().catch(() => setBehind('saved'))
    setNotice({ message, key: Date.now() })
  }, [load])
  // 저장하고 나면 창을 연 단추가 없어지기도 한다. 그때는 키보드 초점을 바뀐 상태가 적힌 큰 칸으로 옮긴다
  const saved = useRef(false)
  const onDone = async (message: string) => { await refresh(message); saved.current = true; setDialog(null) }
  // 열어 둔 창에서 새로 불러온다. 적던 글이 남게 창은 두고 회차만 새것으로 바꾼다
  const renew = async (opened: Opened) => {
    const d = await load()
    const s = d?.sessions.find((x) => x.id === opened.session.id)
    if (!d || !s) throw new CounselError('generic')
    setDialog((now) => (now === opened ? { ...opened, session: s, note: requestState(s, d.events).note } : now))
    return s
  }
  useEffect(() => {
    if (dialog || !saved.current) return
    saved.current = false
    if (document.activeElement === document.body) document.querySelector<HTMLElement>('[data-region="status"]')?.focus()
  }, [dialog])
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

  const now = new Date()
  const s = detail?.sessions.find((x) => x.id === params.get('session')) ?? detail?.sessions.find((x) => x.id === lead) ?? null
  const request = detail && s && requestState(s, detail.events)
  // 센터가 확정하거나 바꾼 일정을 여기서 봤으니 목록의 '새로 확정된 일정'에서 내린다. 남기지 못해도 다음에 열 때 다시 한다
  const canAssign = hasCap(state, 'session.assign')
  const freshId = s && request && canAssign && isFresh(s, request) ? request.booked!.id : null
  const shownId = s?.id
  // 뒤에 열어 둔 탭은 아직 본 것이 아니다. 화면이 보일 때 남긴다
  const [visible, setVisible] = useState(document.visibilityState === 'visible')
  useEffect(() => {
    const onChange = () => setVisible(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  }, [])
  useEffect(() => { if (visible && shownId && freshId) markSessionSeen(shownId, freshId).catch(() => {}) }, [visible, shownId, freshId])

  if (!detail) return error ? <ErrorBox message={errorText(error)} /> : <Loading />

  const today = formatKstDate(now.toISOString())
  const a = detail.application
  const text = (k: string) => (typeof a?.[k] === 'string' ? (a[k] as string) : null)
  const name = text('client_name') ?? text('guardian_name') ?? detail.orderer?.name_masked ?? t('center.empty')
  const canManage = hasCap(state, 'purchase.manage')
  const canSession = hasCap(state, 'session.manage')
  const block = requestBlock(a as Parameters<typeof requestBlock>[0])
  const submittedAt = a ? text('submitted_at') ?? detail.purchase.created_at : null
  const waited = dayDiff(formatKstDate(detail.purchase.paid_at ?? detail.purchase.created_at), today)

  const due = request && requestDue(request, submittedAt, now)
  const center = centers.find((c) => c.id === s?.center_id) ?? null
  const dialogCenter = centers.find((c) => c.id === dialog?.session.center_id)?.name ?? null
  // 자주 쓰는 일은 단추로, 나머지는 더 보기에 둔다. 상담일이 지난 건의 상담 완료는 위 큰 칸에 있다
  const actions = s && canSession ? allowedActions(s.status) : []
  const more = actions.filter((x) => x !== 'reschedule' && !(x === 'complete' && s && isOver(s, now)))
  const openDialog = (kind: Opened['kind']) => { setMenu(null); if (s) setDialog({ kind, session: s, note: request?.note ?? null }) }
  const live = detail.sessions.filter((x) => x.status !== 'cancelled')
  // 취소나 반품은 상담을 이어 가기 전에 알아야 하므로 맨 위에 알린다. 확인이 필요한 까닭은 바로 아래 알림에 따로 나온다
  const n = detail.naver
  const orderText = n && orderStatusText(n.product_order_status, n.claim_status)
  const closedOrder = n && orderText && orderTone(n.product_order_status, n.claim_status) === 'closed' ? t('request.orderStatus', { status: orderText }) : null
  const order = orderTodo(n, detail.sessions)
  // 센터를 정하지 않은 회차를 보고 있으면 큰 칸이 상담 취소를 알리므로 되풀이하지 않는다
  const orderNote = order === 'claim' || (order === 'closed' && s?.status !== 'unassigned' && s?.status !== 'unable') ? order : null

  return (
    <Stack useFlexGap spacing={2.25}>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1.25, flexWrap: 'wrap' }}>
        <IconButton component={Link} to={back} edge="start" aria-label={t('purchaseDetail.back')}><ArrowBackIcon /></IconButton>
        <Typography variant="h5" component="h1">{name}</Typography>
        {s && <SessionStatusChip status={s.status} />}
        <Chip size="small" label={purchaseTypeLabel(detail.purchase.purchase_type)} color={detail.purchase.purchase_type ? 'default' : 'warning'} variant="outlined" />
        <Box sx={{ flexGrow: 1 }} />
        {s?.status === 'requested' && canAssign && !block && !closedOrder && <Button variant="outlined" onClick={() => openDialog('request')}>{t('request.change')}</Button>}
        {actions.includes('reschedule') && <Button variant="outlined" onClick={() => openDialog('reschedule')}>{t('session.action.reschedule')}</Button>}
        {more.length > 0 && <Button variant="outlined" aria-haspopup="menu" aria-expanded={!!menu} onClick={(e: MouseEvent<HTMLElement>) => setMenu(e.currentTarget)}>{t('request.more')}</Button>}
        <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)}>
          {more.map((x) => <MenuItem key={x} onClick={() => openDialog(x)}>{t(`request.menu.${x}` as CopyKey)}</MenuItem>)}
        </Menu>
      </Stack>

      {actionError && <Alert severity="error">{errorText(actionError)}</Alert>}
      {behind && <Alert severity="warning" action={<Button size="small" color="inherit" onClick={() => void reread()}>{t('booking.reload')}</Button>}>{t(`purchaseDetail.behind.${behind}`)}</Alert>}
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
      {orderNote && (
        <Alert severity="warning" action={orderNote === 'closed' && actions.includes('cancel') && <Button size="small" color="inherit" onClick={() => openDialog('cancel')}>{t('request.menu.cancel')}</Button>}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>{closedOrder ?? orderText}</Typography>
          <Typography variant="caption">{t(`purchaseDetail.order.${orderNote}`)}</Typography>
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
        <ToggleButtonGroup exclusive size="small" value={s.id} aria-label={t('request.whichSession')} onChange={(_, v: string | null) => { if (v) showSession(v) }} sx={{ flexWrap: 'wrap' }}>
          {detail.sessions.map((x) => <ToggleButton key={x.id} value={x.id} sx={{ px: 2 }}>{t('session.seq', { n: x.seq })} {sessionStatusLabel(x.status)}</ToggleButton>)}
        </ToggleButtonGroup>
      )}
      {!s && <Alert severity="info">{t('session.none')}</Alert>}
      {s && request && (
        <>
          <StatusSlot session={s} request={request} center={center} due={due ?? null} block={block} nudgeDays={waited >= APPLICATION_NUDGE_DAYS ? waited : null}
            closedOrder={closedOrder} canAssign={canAssign} canManage={canSession} onRequest={() => openDialog('request')} onCancel={() => openDialog('cancel')} onComplete={() => openDialog('complete')} now={now} />
          {s.status === 'requested' && <NoticeBox sessionId={s.id} due={due ?? null} />}
          {takesCenterNote(s.status) && <CenterNote note={request.note} canWrite={canAssign} onOpen={() => openDialog('note')} />}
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

      {dialog?.kind === 'request' && (
        <RequestDialog session={dialog.session} sentBack={!!requestState(dialog.session, detail.events).stopped?.byCenter} guardian={!!(text('guardian_name') || text('guardian_phone'))} centers={centers} wish={wishText({ preferred_schedule: text('preferred_schedule'), preferred_method: text('preferred_method') }, dialog.session.seq)}
          residence={text('residence')} product={detail.purchase.product_name ?? text('test_name')} onClose={() => setDialog(null)} onDone={onDone}
          onReload={() => { setDialog(null); void reread() }} />
      )}
      {dialog?.kind === 'note' && <NoteDialog session={dialog.session} center={dialogCenter} note={dialog.note} onClose={() => setDialog(null)} onDone={onDone} onReload={() => renew(dialog)} />}
      {dialog && dialog.kind !== 'request' && dialog.kind !== 'note' && <SessionActionDialog session={dialog.session} center={dialogCenter} action={dialog.kind} onClose={() => setDialog(null)} onDone={onDone} onReload={() => renew(dialog)} />}
      {notice && <Toast key={notice.key} message={notice.message} open onClose={() => setNotice(null)} />}
    </Stack>
  )
}
