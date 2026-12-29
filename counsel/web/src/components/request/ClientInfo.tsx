import { Box } from '@mui/material'
import { birthText, splitSchedule } from '@counsel-core/booking.ts'
import { t } from '@counsel-core/copy.ko.ts'
import type { PurchaseDetail } from '../../lib/api'
import CopyButton from '../CopyButton'
import { Field, H2, Sub } from '../center/ui'

const Phone = ({ phone }: { phone: string }) => (
  <CopyButton value={phone} variant="text" done={t('client.phoneCopied', { phone })} failed={t('centerApp.phoneCopyFailed')} aria-label={t('centerApp.phoneCopy', { phone })}
    sx={{ px: 0.75, ml: -0.75, py: 0, minHeight: 28, fontSize: 'inherit', fontWeight: 600 }}>{phone}</CopyButton>
)

// 상세 왼쪽: 고객이 누구이고 언제 전화하면 좋은지
export default function ClientInfo({ d, seq }: { d: PurchaseDetail; seq: number }) {
  const a = d.application
  const text = (k: string) => (typeof a?.[k] === 'string' ? (a[k] as string).trim() || null : null)
  const phone = text('client_phone')
  const guardian = [text('guardian_name'), text('guardian_phone')]
  // 신청서의 만난 기간. 센터 화면(rpc_center_session)과 같은 답을 쓴다
  const together = d.answers?.extra.find((x) => x.id === 'dating')?.value
  return (
    <Box>
      <H2>{t('client.title')}</H2>
      {!a && <Sub sx={{ pt: 1 }}>{t('client.none')}</Sub>}
      <Field label={t('client.phone')}>{phone ? <Phone phone={phone} /> : !a && d.orderer?.tel_masked}</Field>
      <Field label={t('client.guardian')}>{(guardian[0] || guardian[1]) && <>{guardian[0]}{guardian[1] && <Box><Phone phone={guardian[1]} /></Box>}</>}</Field>
      <Field label={t('client.callTime')}>{splitSchedule(text('preferred_schedule'), text('preferred_method'), seq).call}</Field>
      <Field label={t('client.birth')}>{birthText(text('client_birth'))}</Field>
      <Field label={t('client.residence')}>{text('residence')}</Field>
      <Field label={t('client.school')}>{text('school')}</Field>
      <Field label={t('client.together')}>{together}</Field>
    </Box>
  )
}
