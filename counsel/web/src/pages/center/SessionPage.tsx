import { useCallback, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Alert, Button, Stack } from '@mui/material'
import Toast from '@seorap-web/components/Toast.tsx'
import { sessionWhen } from '@counsel-core/booking.ts'
import { t } from '@counsel-core/copy.ko.ts'
import { errorText, toCounselError, type CounselError } from '@counsel-core/errors.ts'
import { Loading } from '../../components/PageState'
import { PageHead, Sub } from '../../components/center/ui'
import { getCenterSession, type CenterDetail } from '../../lib/api'
import BookingView from './BookingView'
import { useCenterHome, useReadOnReturn } from './centerHome'
import VisitView from './VisitView'

// 상담 한 건. 예약 요청이면 시간을 정하는 화면, 확정된 뒤에는 상담을 준비하는 화면을 보인다
export default function SessionPage() {
  const { id = '' } = useParams()
  return <SessionLoader key={id} id={id} />
}

function SessionLoader({ id }: { id: string }) {
  const { reload } = useCenterHome()
  const [detail, setDetail] = useState<CenterDetail | null>(null)
  const [error, setError] = useState<CounselError | null>(null)
  // 확정이 저장됐다. 뒤이어 다시 읽기가 실패해도 확정된 것은 알려야 한다
  const [saved, setSaved] = useState(false)
  // 다시 읽으면 고르던 값도 처음부터 시작한다
  const [round, setRound] = useState(0)

  const seen = useRef(false)

  // quiet: 창을 보다 돌아와서 읽는 것. 고르던 시간은 그대로 두고, 연결이 잠깐 끊긴 것이면 보던 화면도 그대로 둔다
  const load = useCallback(async (quiet = false) => {
    try {
      setDetail(await getCenterSession(id))
      setError(null)
      seen.current = true
    } catch (e) {
      const err = toCounselError(e)
      if (!quiet || !seen.current || err.code === 'NOT_FOUND') setError(err)
    }
  }, [id])
  useReadOnReturn(useCallback(() => load(true), [load]))

  const refresh = async () => { await Promise.all([load(), reload()]); setRound((n) => n + 1) }
  const again = <Button size="small" color="inherit" onClick={() => void refresh()}>{t('booking.reload')}</Button>

  // 없는 건, 다른 센터의 건, 주소가 잘못된 건을 모두 똑같이 알린다
  if (error) {
    return error.code === 'NOT_FOUND' || error.code === 'generic' && !/^[0-9a-f-]{36}$/i.test(id)
      ? <Alert severity="info" action={<Button component={Link} to="/center" size="small" color="inherit">{t('nav.todo')}</Button>}>{t('centerApp.notFound')}</Alert>
      : <Alert severity={saved ? 'success' : 'error'} action={again}>{saved ? t('booking.doneNoReload') : errorText(error)}</Alert>
  }
  if (!detail) return <Loading />
  return (
    <>
      {detail.status === 'requested' && <BookingView key={round} session={detail} onConfirmed={async () => { setSaved(true); await refresh() }} onReload={() => void refresh()} />}
      {(detail.status === 'confirmed' || detail.status === 'completed') && <VisitView session={detail} />}
      {detail.status === 'cancelled' && (
        <Stack spacing={2}>
          <PageHead name={detail.client_name} status={detail.status} seq={detail.seq} seqCount={detail.seq_count} />
          <Alert severity="info">{t('visit.cancelled')}</Alert>
          {detail.scheduled_at && <Sub>{t('booking.slot')} {sessionWhen(detail.scheduled_at, detail.duration_min)}</Sub>}
        </Stack>
      )}
      {saved && detail.status !== 'requested' && <Toast message={t('booking.done')} open onClose={() => setSaved(false)} />}
    </>
  )
}
