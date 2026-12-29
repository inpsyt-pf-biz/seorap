import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Alert, Box, Button, Stack, Typography } from '@mui/material'
import Toast from '@seorap-web/components/Toast.tsx'
import { FOLDED, GROUPS, board } from '@counsel-core/board.ts'
import type { Center } from '@counsel-core/centers.ts'
import { t } from '@counsel-core/copy.ko.ts'
import { errorText, toCounselError, type CounselError } from '@counsel-core/errors.ts'
import type { PurchaseRow } from '@counsel-core/purchases.ts'
import BoardGroup from '../../../components/BoardGroup'
import ImportDialog from '../../../components/ImportDialog'
import { ErrorBox, Loading } from '../../../components/PageState'
import { countInbox, listCenters, listPurchases } from '../../../lib/api'
import { usePageCommands } from '../../../shell/commands'
import { hasCap, useSession } from '../../../shell/session'

type Notice = { message: string; key: number }
type Data = { rows: PurchaseRow[]; centers: Center[]; inbox: number; now: Date }

// 구매 건 목록. 내가 할 일부터 할 일 순서로 묶어 보인다. 찾기는 위의 검색(Ctrl+K)으로 한다
export default function PurchasesListPage() {
  const { state } = useSession()
  const navigate = useNavigate()
  const location = useLocation()
  // ?group=completed 처럼 주소로 묶음을 펼쳐 열 수 있다(Ctrl+K 의 '상담 완료 보기')
  const [params] = useSearchParams()
  const canManage = hasCap(state, 'purchase.manage')
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<CounselError | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const initialToast = (location.state as { toast?: string } | null)?.toast
  const [notice, setNotice] = useState<Notice | null>(initialToast ? { message: initialToast, key: 0 } : null)

  // 여러 번 겹쳐 읽으면 마지막에 시작한 것만 화면에 쓴다
  const turn = useRef(0)
  const load = useCallback(() => {
    const mine = ++turn.current
    return Promise.all([listPurchases(), listCenters(), countInbox()]).then(
      ([rows, centers, inbox]) => { if (mine === turn.current) { setData({ rows, centers, inbox, now: new Date() }); setError(null) } },
      (e: unknown) => { if (mine === turn.current) setError(toCounselError(e)) },
    )
  }, [])
  useEffect(() => { void load() }, [load])
  // 다른 창에 다녀오면 그사이 센터가 바꾼 것을 다시 읽는다
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') void load() }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [load])
  usePageCommands(() => (canManage ? [{ id: 'import', label: t('purchases.import'), run: () => setImportOpen(true) }] : []), [canManage])

  const groups = useMemo(() => data && board(data.rows, data.now), [data])
  const centerName = useMemo(() => {
    const names = new Map(data?.centers.map((c) => [c.id, c.name]))
    return (id: string) => names.get(id)
  }, [data])

  return (
    <Stack spacing={2.5}>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Typography variant="h5" component="h1">{t('purchases.title')}</Typography>
        {data && <Typography variant="body2" color="text.secondary">{t('purchases.count', { n: data.rows.length })}</Typography>}
        <Box sx={{ flexGrow: 1 }} />
        {canManage && (
          <>
            <Button variant="outlined" color={data?.inbox ? 'warning' : 'primary'} onClick={() => navigate('/admin/counsel/purchases/inbox')}>{t('purchases.inbox', { n: data?.inbox ?? 0 })}</Button>
            <Button variant="outlined" onClick={() => setImportOpen(true)}>{t('purchases.import')}</Button>
            <Button variant="outlined" onClick={() => navigate('/admin/counsel/purchases/new')}>{t('purchases.create')}</Button>
          </>
        )}
      </Stack>

      {/* 이미 보이는 목록이 있으면 그대로 두고, 새로 읽지 못했다는 것만 알린다 */}
      {error && (data
        ? <Alert severity="warning" action={<Button size="small" color="inherit" onClick={() => void load()}>{t('booking.reload')}</Button>}>{t('purchaseDetail.behind.read')}</Alert>
        : <ErrorBox message={errorText(error)} />)}
      {!data && !error && <Loading />}
      {data && data.rows.length === 0 && <Typography variant="body2" color="text.secondary">{t('board.none')}</Typography>}
      {data && groups && data.rows.length > 0 && GROUPS
        .filter((g) => groups[g].length > 0 || g === 'todo' || (FOLDED.includes(g) && g !== 'testOnly') || params.get('group') === g)
        .map((g) => <BoardGroup key={g} group={g} items={groups[g]} centerName={centerName} now={data.now} target={params.get('group') === g} />)}

      <ImportDialog open={importOpen} onClose={() => setImportOpen(false)}
        onDone={(m) => { setImportOpen(false); setNotice({ message: m, key: Date.now() }); void load() }} />
      {notice && <Toast key={notice.key} message={notice.message} open onClose={() => setNotice(null)} />}
    </Stack>
  )
}
