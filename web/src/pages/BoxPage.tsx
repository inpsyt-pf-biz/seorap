import { Accordion, AccordionDetails, AccordionSummary, Alert, Box, Button, Stack, Typography } from '@mui/material'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { BoxGroup, BoxLine, BoxResponse, ForwardResponse, LaunchResponse } from '@core/apiTypes.ts'
import { t } from '@core/copy.ko.ts'
import type { LineAction } from '@core/lineStatus.ts'
import { formatKstDate } from '@core/time.ts'
import { bookingWhen, testDueDay } from '@core/counselBooking.ts'
import ConfirmDialog from '../components/ConfirmDialog'
import ForwardSheet from '../components/ForwardSheet'
import LineRow from '../components/LineRow'
import ForwardedRow from '../components/ForwardedRow'
import { splitLines } from '../lib/lineOrder'
import Toast from '../components/Toast'
import BoxFloor from '../components/BoxFloor'
import BoxHeader from '../components/BoxHeader'
import { api, ApiError, isSessionEnd } from '../lib/api'
import { openInNewWindow } from '../lib/openInNewWindow'
import { failText } from '../lib/failText'
import { tokens } from '../theme/seorap'
import StatePage from './StatePage'

// 묶음 펼침 기억 (주문 ID → 펼침). 처음 본 묶음만 done 으로 정하고, 그 뒤에 서랍을 다시 불러와도(동작 뒤, 전달 이력 탭에
// 갔다 온 뒤) 사용자가 보던 상태를 바꾸지 않는다. 화면을 다시 열어도 이어지도록 모듈에 둔다. 주문 ID 만 담는다.
const expandedMemory = new Map<string, boolean>()

// 펼침 표시(▾). 아이콘 패키지 없이 그린다. 펼치면 MUI 가 뒤집는다.
function ExpandChevron() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

type Pending =
  | { kind: 'choose'; line: BoxLine; sibling: BoxLine }
  | { kind: 'resend'; line: BoxLine }
  | { kind: 'reforward'; line: BoxLine }
  | null

// 상담 신청서 카드 (B2). 패키지 주문 판 안 첫 자리에 놓인다.
// 아래 검사는 신청서를 내고 상담센터가 예약을 확정한 뒤에 열린다 (11-04, 시나리오 §5-1): 제출 전 → 연락 대기 → 예약 확정 → 상담 완료
function CounselCard({ c, onOpen }: { c: BoxResponse['counsel'][number]; onOpen: () => void }) {
  const b = c.booking
  const title = !c.submitted ? 'counsel.card.title'
    : b?.state === 'confirmed' ? 'counsel.card.bookedTitle'
    : b?.state === 'completed' ? 'counsel.card.completedTitle'
    : 'counsel.card.doneTitle'
  const muted = (text: string) => <Typography variant="body2" color="text.secondary">{text}</Typography>
  return (
    <Box sx={{ p: 2, borderRadius: tokens.radius.card, bgcolor: tokens.surface[0], border: `1px solid ${c.submitted ? tokens.surface[200] : tokens.teal[500]}` }}>
      <Stack spacing={1}>
        <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>{t(title)}</Typography>
        {!c.submitted && muted(t('counsel.card.bodyInGroup'))}
        {c.submitted && b?.state === 'confirmed' && (
          <>
            <Stack spacing={0.25}>
              {b.scheduledAt && <Typography variant="body1" sx={{ fontWeight: 600 }}>{bookingWhen(b.scheduledAt)}</Typography>}
              {b.centerName && <Typography variant="body2">{b.centerName}</Typography>}
            </Stack>
            {b.scheduledAt && muted(t('counsel.card.bookedDue', { due: testDueDay(b.scheduledAt) }))}
          </>
        )}
        {c.submitted && (!b || b.state === 'waiting') && muted(t(c.testsOpen ? 'counsel.card.rebookBody' : 'counsel.card.doneBody'))}
        {!c.submitted && <Button variant="contained" onClick={onOpen}>{t('counsel.card.button')}</Button>}
      </Stack>
    </Box>
  )
}

export default function BoxPage() {
  const navigate = useNavigate()
  const [box, setBox] = useState<BoxResponse | null>(null)
  const [expired, setExpired] = useState(false)
  // 오류는 화면 위 경고 창, 성공(전달·다시 보내기)은 아래 토스트. 새 토스트는 id 가 바뀌어 처음부터 3초를 센다.
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<{ id: number; text: string; open: boolean } | null>(null)
  const toastSeq = useRef(0)
  const [pending, setPending] = useState<Pending>(null)
  const [sheetLine, setSheetLine] = useState<BoxLine | null>(null)
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => Object.fromEntries(expandedMemory))
  // 서버를 부르는 동작이 진행 중인지. state 가 아니라 ref 인 이유: 화면이 다시 그려지기 전에 들어오는 연타도 막아야 한다
  const busyRef = useRef(false)

  // 실시 화면으로 이동한 뒤 뒤로 가기로 캐시된 이 화면이 되살아나면, 이동 중이라 잠가 둔 표시를 풀어 준다
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) busyRef.current = false }
    window.addEventListener('pageshow', onShow)
    return () => window.removeEventListener('pageshow', onShow)
  }, [])

  const showToast = (text: string) => setToast({ id: ++toastSeq.current, text, open: true })

  const load = useCallback(async () => {
    try {
      const r = await api<BoxResponse>('box')
      // OTP 로 들어와 PIN 을 아직 정하지 않았으면 PIN 부터 정한다 (build-spec §4-2a)
      if (!r.pinSet) { navigate('/pin', { replace: true }); return }
      for (const g of r.groups) if (!expandedMemory.has(g.orderId)) expandedMemory.set(g.orderId, !g.done)
      setExpanded(Object.fromEntries(expandedMemory))
      setBox(r)
    } catch (e) { if (isSessionEnd(e)) setExpired(true); else setError(t('error.generic')) }
  }, [navigate])
  const toggle = (orderId: string, open: boolean) => {
    expandedMemory.set(orderId, open)
    setExpanded(Object.fromEntries(expandedMemory))
  }
  // 화면이 열릴 때 서랍을 불러오는 것은 외부(서버)와의 동기화다
  // oxlint-disable-next-line react/set-state-in-effect
  useEffect(() => { void load() }, [load])

  // 세션이 끝난 채로 무엇을 누르든 "다시 인증" 화면으로 (Review Focus 3)
  // 처리 중에 들어온 두 번째 호출은 무시한다. 연타가 append-only events 에 중복 행을 남기면 지울 수 없다.
  // keepBusyOnSuccess: 성공하면 이 화면을 떠나므로(실시 이동) 잠금을 풀지 않는다.
  const guard = async (fn: () => Promise<void>, keepBusyOnSuccess = false) => {
    if (busyRef.current) return
    busyRef.current = true
    let ok = false
    setError(null)
    try { await fn(); ok = true }
    catch (e) {
      if (isSessionEnd(e)) { setExpired(true); return }
      setError(failText(e))
      // 409: 그사이 줄의 상태가 바뀌었다(방금 전달됨 등). 낡은 버튼이 남지 않게 다시 불러온다.
      if (e instanceof ApiError && e.code === 'CONFLICT') void load()
    } finally {
      if (!(ok && keepBusyOnSuccess)) busyRef.current = false
    }
  }

  // 검사는 새 창으로 연다. 서랍은 남아 있으므로 바뀐 상태(실시함)를 보이게 다시 불러온다 (10-29 검수)
  const launch = (voucherId: string) => guard(async () => {
    await openInNewWindow(async () => (await api<LaunchResponse>('voucher/launch', { voucherId })).url)
    void load()
  })

  const onAction = (a: LineAction, line: BoxLine, group: BoxGroup) => {
    // 결과 보기는 선택 창 없이 바로 플랫폼 주소를 연다. 플랫폼이 결과를, 아직 끝나지 않았으면 검사 화면을 보인다.
    if (a === 'result') void launch(line.voucherId)
    else if (a === 'launch' || a === 'continue') {
      // 새 1매를 쓰려는데 같은 검사에 응시 중(이어서 하기)인 줄이 있으면 어느 쪽인지 먼저 묻는다
      const sibling = group.lines.find((l) => l.testItemId === line.testItemId && l.voucherId !== line.voucherId && l.firstLaunchedAt && l.status.actions.includes('continue'))
      if (a === 'launch' && sibling) { setPending({ kind: 'choose', line, sibling }); return }
      void launch(line.voucherId)
    } else if (a === 'forward') setSheetLine(line)
    else if (a === 'resend') setPending({ kind: 'resend', line })
    else if (a === 'reforward') setPending({ kind: 'reforward', line })
  }

  if (expired) return <StatePage kind="sessionExpired" />
  if (!box) return error ? <StatePage kind="error" /> : null

  return (
    <Box component="main" sx={{ maxWidth: tokens.layout.maxWidth, mx: 'auto' }}>
      {/* 0매면 말할 것이 없다 (잠긴 줄·준비 중 줄만 있는 서랍에서 "실시 전 0매"가 오해를 부른다) */}
      <BoxHeader
        ownerName={box.ownerName}
        tab={0}
        onTab={(v) => v === 1 && navigate('/box/history', { state: { ownerName: box.ownerName } })}
        onSettings={() => navigate('/box/settings')}
      />
      {/* 내용(종이). 묶음끼리는 넓게(32px), 묶음 안 제목과 줄은 붙여서(8~12px) 리듬으로 덩어리를 보인다 */}
      <Stack data-region="content" spacing={3} sx={{ px: 2, pt: 3, pb: 5 }}>
        {box.notStartedCount > 0 && <Typography variant="body2" color="text.secondary" sx={{ mb: -1 }}>{t('box.summary', { n: box.notStartedCount })}</Typography>}
        {box.noticeBanner && <Alert severity="info">{box.noticeBanner}</Alert>}
        {error && <Alert severity="warning">{error}</Alert>}
        {box.groups.length === 0 && <Typography variant="body1" color="text.secondary">{t('box.empty')}</Typography>}
        {box.groups.map((g) => {
          // 1매이고 검사명이 상품명과 같은 주문은 묶음 층 없이 카드 하나로 (이름이 두 번 나오지 않게, 10-30 비평 ④)
          // 상담 패키지면 상담 카드가 이 주문의 첫 하위 요소다 (10-30 검수: 신청서는 산 패키지의 자식). 상담이 있으면 1매여도 판으로
          const counsel = box.counsel.find((c) => c.orderId === g.orderId)
          const only = !counsel && g.lines.length === 1 && g.lines[0].testName === g.productName ? g.lines[0] : null
          if (only) {
            return (
              <Box key={g.orderId} data-region="order">
                <LineRow line={only} meta={t('box.group', { date: formatKstDate(g.purchasedAt) })} onAction={(a, line) => onAction(a, line, g)} />
              </Box>
            )
          }
          // 주문 하나 = 제목 + 줄들. 판으로 감싸지 않고 간격(근접)으로 묶는다 (UX 진단 F4: 카드 안의 카드)
          return (
            // 여러 매 주문은 한 판 안에 제목과 하위 검사들을 담아 어디까지가 이 주문인지 보이게 한다 (10-30 검수: 종속 관계)
            <Box key={g.orderId} data-region="order" data-kind="group" sx={{ bgcolor: tokens.surface.group, borderRadius: tokens.radius.sheet, px: 1.5, py: 1 }}>
              <Accordion
                expanded={expanded[g.orderId] ?? !g.done} onChange={(_, open) => toggle(g.orderId, open)}
                disableGutters elevation={0} square
                sx={{ bgcolor: 'transparent', '&::before': { display: 'none' } }}
              >
                <AccordionSummary expandIcon={<ExpandChevron />} sx={{ px: 0.5, minHeight: 0, '& .MuiAccordionSummary-content': { my: 0.5 } }}>
                  <Box>
                    <Typography variant="h5">{g.productName}</Typography>
                    <Typography variant="body2" color="text.secondary">
                      {t('box.group', { date: formatKstDate(g.purchasedAt) })}
                    </Typography>
                  </Box>
                </AccordionSummary>
                <AccordionDetails sx={{ px: 0, pt: 1, pb: 0.5 }}>
                  <Stack data-region="children" spacing={1}>
                    {counsel && <CounselCard c={counsel} onOpen={() => navigate(`/box/counsel/${counsel.orderId}`)} />}
                    {/* 할 일 중심 (12-01 조각 ②): 남은 검사 → 내가 한 검사 → 쓸 수 없는 줄, 전달한 검사는 맨 아래 한 줄씩 */}
                    {(() => {
                      const { main, forwarded } = splitLines(g.lines)
                      return (
                        <>
                          {main.map((l) => <LineRow key={l.voucherId} line={l} onAction={(a, line) => onAction(a, line, g)} />)}
                          {forwarded.length > 0 && (
                            <Typography variant="body2" color="text.secondary" sx={{ pt: main.length ? 1 : 0, px: 0.5 }}>
                              {t('box.forwardedSection', { n: forwarded.length })}
                            </Typography>
                          )}
                          {forwarded.map((l) => <ForwardedRow key={l.voucherId} line={l} onAction={(a, line) => onAction(a, line, g)} />)}
                        </>
                      )
                    })()}
                  </Stack>
                </AccordionDetails>
              </Accordion>
            </Box>
          )
        })}
        <BoxFloor />
      </Stack>

      <ConfirmDialog
        open={pending?.kind === 'choose'}
        message={t('launch.choose')}
        confirmLabel={t('launch.continue')}
        cancelLabel={t('launch.new')}
        onConfirm={() => { if (pending?.kind === 'choose') void launch(pending.sibling.voucherId); setPending(null) }}
        onCancel={() => { if (pending?.kind === 'choose') void launch(pending.line.voucherId); setPending(null) }}
        onDismiss={() => setPending(null)}
      />
      <ConfirmDialog
        open={pending?.kind === 'resend'}
        message={pending?.kind === 'resend' ? t('forward.resend.confirm', { name: pending.line.forwardTo?.name ?? '' }) : ''}
        confirmLabel={t('forward.send')}
        cancelLabel={t('common.cancel')}
        onConfirm={() => {
          if (pending?.kind !== 'resend') return
          const line = pending.line
          setPending(null)
          void guard(async () => {
            await api<ForwardResponse>('forward/resend', { voucherId: line.voucherId, clientRequestId: crypto.randomUUID() })
            await load()
            showToast(t('forward.sent', { name: line.forwardTo?.name ?? '' }))
          })
        }}
        onCancel={() => setPending(null)}
      />
      <ConfirmDialog
        open={pending?.kind === 'reforward'}
        message={pending?.kind === 'reforward' ? (pending.line.forwardTo ? t('forward.reforward.confirm', { name: pending.line.forwardTo.name }) : t('forward.reforward.confirmDirect')) : ''}
        confirmLabel={t('common.confirm')}
        cancelLabel={t('common.cancel')}
        onConfirm={() => {
          if (pending?.kind !== 'reforward') return
          const line = pending.line
          setPending(null)
          void guard(async () => {
            await api<ForwardResponse>('forward/cancel', { voucherId: line.voucherId, clientRequestId: crypto.randomUUID() })
            await load()
            setSheetLine({ ...line, forwardTo: null })
          })
        }}
        onCancel={() => setPending(null)}
      />
      <ForwardSheet
        line={sheetLine}
        onClose={() => setSheetLine(null)}
        onDone={async (done) => {
          setSheetLine(null)
          await load()
          // 전달에 성공했다면 서랍 위에 토스트로 알린다 (다시 보내기와 같은 안내)
          if (done) showToast(done)
        }}
        onExpired={() => setExpired(true)}
      />
      {toast && <Toast key={toast.id} message={toast.text} open={toast.open} onClose={() => setToast((x) => x && { ...x, open: false })} />}
    </Box>
  )
}
