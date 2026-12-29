import { useEffect, useId, useState } from 'react'
import { Box, Typography } from '@mui/material'
import { bookingWarnings, changeUntil, sessionWhen, testDue } from '@counsel-core/booking.ts'
import { t } from '@counsel-core/copy.ko.ts'
import { toCounselError, type CounselError } from '@counsel-core/errors.ts'
import { methodLabel, type SessionMethod } from '@counsel-core/sessions.ts'
import { confirmCenterSession, type CenterRequestDetail } from '../../lib/api'
import type { Plan } from '../../pages/center/usePlan'
import { Point, SayBox, WarnBox } from './notes'
import SheetDialog from './SheetDialog'
import { Slot } from './ui'

type Props = {
  session: CenterRequestDetail
  plan: Plan
  // 고른 일시와 상담 방식
  at: string
  method: SessionMethod
  onClose: () => void
  onDone: () => Promise<void>
  // 그사이 인싸이트가 건을 바꿔 확정할 수 없을 때 최신 내용을 다시 읽는다
  onReload: () => void
}

// 잡힌 상담을 새로 읽는 동안 기다리는 시간. 연결이 느려도 확정을 막지 않는다
const CHECK_MS = 2500

// 확정하기 전에 한 번 더 보는 창. 통화 중에 고객에게 말할 내용과 확정하면 생기는 일을 보여 준다.
// 이미 지난 기한은 말하지 않는다.
export default function ConfirmBookingDialog({ session, plan, at, method, onClose, onDone, onReload }: Props) {
  const { center, duration, booked, free, reload } = plan
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<CounselError | null>(null)
  const [checking, setChecking] = useState(true)
  const warnId = useId()
  // 통화하는 사이 같은 센터의 다른 직원이나 인싸이트가 일정을 바꿨을 수 있다. 창을 열 때 다시 읽어 겹치는지 본다
  useEffect(() => {
    let on = true
    const done = () => { if (on) setChecking(false) }
    const limit = setTimeout(done, CHECK_MS)
    void reload().then(done)
    return () => { on = false; clearTimeout(limit) }
  }, [reload])
  const now = new Date()
  const due = testDue(at, now)
  const change = changeUntil(at, now)
  const warnings = bookingWarnings({ at, duration, free, booked, testsPending: session.tests_pending }, now)
  const say = [
    session.tests_pending && (due ? t('booking.sayTest', { date: due }) : t('booking.sayTestSoon')),
    change && t('booking.sayChange', { date: change }),
    method === 'offline' && center.address && t('booking.sayPlace', { address: center.address }),
  ].filter((x): x is string => !!x)

  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      await confirmCenterSession(session.id, session.version, at, duration, method)
    } catch (e) {
      setError(toCounselError(e))
      setBusy(false)
      return
    }
    await onDone()
  }

  return (
    <SheetDialog title={session.client_name ? t('booking.dialogTitle', { name: session.client_name }) : t('booking.dialogTitleNoName')} submit={t('booking.submit')} cancel={t('booking.again')}
      busy={busy} disabled={checking} error={error} onReload={onReload} onClose={onClose} onSubmit={() => void submit()} describedBy={warnings.length ? warnId : undefined}>
      <Slot small state="pick" main={`${sessionWhen(at, duration)}, ${methodLabel(method)}`} />
      <WarnBox id={warnId} items={warnings} />
      <SayBox items={say} />
      <Box>
        <Typography variant="body2" sx={{ fontWeight: 700, mb: 0.5 }}>{t('booking.after')}</Typography>
        <Point>{t('booking.afterShare')}</Point>
        {session.tests_locked && <Point>{t('booking.afterTest')}</Point>}
      </Box>
    </SheetDialog>
  )
}
