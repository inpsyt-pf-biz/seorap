import { useCallback, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Alert, Button, Stack } from '@mui/material'
import { sessionWhen } from '@counsel-core/booking.ts'
import { t, type CopyKey } from '@counsel-core/copy.ko.ts'
import { errorText, toCounselError, type CounselError } from '@counsel-core/errors.ts'
import { Loading } from '../../components/PageState'
import { usePhone } from '../../components/center/usePhone'
import { BackButton, PageHead, Sub } from '../../components/center/ui'
import { getCenterSession, type CenterDetail } from '../../lib/api'
import BookingView from './BookingView'
import { readOrder, useCenterHome, useReadOnReturn } from './centerHome'
import VisitView from './VisitView'

// 상담 한 건. 예약 요청이면 시간을 정하는 화면, 확정된 뒤에는 상담을 준비하는 화면을 보인다
export default function SessionPage() {
  const { id = '' } = useParams()
  return <SessionLoader key={id} id={id} />
}

// 저장됐는데 뒤이어 다시 읽기가 실패해도 저장된 것은 알려야 한다
const SAVED = {
  confirm: { done: 'booking.done', noReload: 'booking.doneNoReload' },
  change: { done: 'change.done', noReload: 'change.doneNoReload' },
} as const satisfies Record<string, { done: CopyKey; noReload: CopyKey }>

function SessionLoader({ id }: { id: string }) {
  const { reload, drop, notify } = useCenterHome()
  const navigate = useNavigate()
  const phone = usePhone()
  const [detail, setDetail] = useState<CenterDetail | null>(null)
  const [error, setError] = useState<CounselError | null>(null)
  const [saved, setSaved] = useState<keyof typeof SAVED | null>(null)
  // 다시 읽으면 고르던 값도 처음부터 시작한다
  const [round, setRound] = useState(0)

  // 지금 상담이 보이는지. 오류를 보이는 동안에는 false
  const seen = useRef(false)
  const [order] = useState(readOrder)

  // quiet: 창을 보다 돌아와서 읽는 것. 고르던 시간은 그대로 두고, 연결이 잠깐 끊긴 것이면 보던 화면도 그대로 둔다
  const load = useCallback(async ({ quiet = false, fresh = false } = {}) => {
    const mine = order.start(fresh)
    try {
      const next = await getCenterSession(id)
      if (order.late(mine)) return order.passed(mine) && seen.current
      order.show(mine)
      setDetail(next)
      setError(null)
      seen.current = true
      return true
    } catch (e) {
      if (order.late(mine)) return order.passed(mine) && seen.current
      const err = toCounselError(e)
      if (quiet && seen.current && err.code !== 'NOT_FOUND') return false
      // 연결이 끊긴 것이면 차례를 넘기지 않는다. 먼저 시작한 읽기가 뒤늦게 성공하면 그것을 보인다
      if (err.code === 'NOT_FOUND') order.show(mine)
      setError(err)
      seen.current = false
      return false
    }
  }, [id, order])
  useReadOnReturn(useCallback(async () => { await load({ quiet: true }) }, [load]))

  const refresh = async () => {
    const [ok] = await Promise.all([load({ fresh: true }), reload(true)])
    setRound((n) => n + 1)
    return ok
  }
  const [again, setAgain] = useState(false)
  // 저장한 뒤 새로 읽는다. 읽기가 실패하면 '새로 불러오기'로 이어서 한다
  const finish = async (what: keyof typeof SAVED | null) => {
    setSaved(what)
    if (!await refresh() || !what) return
    setSaved(null)
    notify(t(SAVED[what].done))
  }

  // 없는 건, 다른 센터의 건, 주소가 잘못된 건을 모두 똑같이 알린다
  if (error) {
    return (
      <>
        {phone && <BackButton />}
        {error.code === 'NOT_FOUND' || error.code === 'generic' && !/^[0-9a-f-]{36}$/i.test(id)
          ? <Alert severity="info" action={<Button component={Link} to="/center" size="small" color="inherit">{t('nav.todo')}</Button>}>{t('centerApp.notFound')}</Alert>
          : <Alert severity={saved ? 'success' : 'error'} action={<Button size="small" color="inherit" disabled={again} onClick={() => { setAgain(true); void finish(saved).finally(() => setAgain(false)) }}>{t('booking.reload')}</Button>}>{saved ? t(SAVED[saved].noReload) : errorText(error)}</Alert>}
      </>
    )
  }
  if (!detail) return <Loading />
  if (detail.status === 'requested') {
    return (
      <BookingView key={round} session={detail} onConfirmed={() => finish('confirm')} onReload={refresh}
        onDeclined={() => { drop(id); void reload(true); notify(t('decline.done')); void navigate('/center', { replace: true }) }}
        onCalled={async () => { await Promise.all([load({ quiet: true }), reload()]) }} />
    )
  }
  if (detail.status !== 'cancelled') return <VisitView key={round} session={detail} onChanged={() => finish('change')} onReload={refresh} />
  return (
    <Stack useFlexGap spacing={2}>
      <PageHead name={detail.client_name} status={detail.status} seq={detail.seq} seqCount={detail.seq_count} />
      <Alert severity="info">{t('visit.cancelled')}</Alert>
      {detail.scheduled_at && <Sub>{t('booking.slot')} {sessionWhen(detail.scheduled_at, detail.duration_min)}</Sub>}
    </Stack>
  )
}
