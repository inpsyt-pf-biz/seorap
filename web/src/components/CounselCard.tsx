import { Box, Button, Stack, Typography } from '@mui/material'
import type { ReactNode } from 'react'
import type { BoxResponse } from '@core/apiTypes.ts'
import { t } from '@core/copy.ko.ts'
import { bookingWhen, changeUntil, durationText, testDue } from '@core/counselBooking.ts'
import { dayLabel } from '@core/counselForm.ts'
import type { TestsLeft } from '@core/lineStatus.ts'
import { formatKstDate } from '@core/time.ts'
import { CONTACT_WORKDAYS, contactDue } from '@core/workdays.ts'
import { tokens } from '../theme/seorap'

type Counsel = BoxResponse['counsel'][number]
type Booking = NonNullable<Counsel['booking']>

const Muted = ({ children }: { children: ReactNode }) => <Typography variant="body2" color="text.secondary" sx={{ wordBreak: 'keep-all' }}>{children}</Typography>
const Heading = ({ size, children }: { size: number; children: ReactNode }) => (
  <Typography sx={{ fontWeight: 700, fontSize: size, lineHeight: 1.4, color: tokens.teal[900], whiteSpace: 'pre-line', wordBreak: 'keep-all' }}>{children}</Typography>
)
// '오후'와 '7시', '1시간'과 '30분' 사이에서 줄이 갈라지지 않게 날짜와 시각 사이에서만 바뀌게 한다
const tidy = (when: string) => when.split(') ').map((x) => x.replaceAll(' ', '\u00a0')).join(') ')

function Answer({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null
  return (
    <Stack direction="row" sx={{ gap: 1, py: 0.25 }}>
      <Typography component="dt" variant="body2" sx={{ width: 96, flexShrink: 0, color: 'text.secondary' }}>{label}</Typography>
      <Typography component="dd" variant="body2" sx={{ m: 0, fontWeight: 600, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{value.replace(/월 (?=\d+일)/g, '월\u00a0')}</Typography>
    </Stack>
  )
}

// 신청서를 낸 뒤 센터의 전화를 기다리는 동안: 언제까지 전화가 오는지와 내가 적은 가능한 때
function Waiting({ c, now }: { c: Counsel; now: Date }) {
  const due = c.submittedAt ? contactDue(c.submittedAt) : null
  const late = !!due && due < formatKstDate(now.toISOString())
  const mine = c.booking?.schedule
  return (
    <Stack spacing={1.25}>
      <Box>
        <Muted>{t('counsel.card.received')}</Muted>
        <Heading size={20}>{due && !late ? t('counsel.card.callBy', { due: dayLabel(due) }) : late ? t('counsel.card.callSoon') : t('counsel.card.callWithin', { n: CONTACT_WORKDAYS })}</Heading>
      </Box>
      <Muted>{t('counsel.card.pickUp')}</Muted>
      {mine && (mine.wish || mine.times || mine.call) && (
        <Box component="dl" sx={{ m: 0, bgcolor: tokens.surface[50], borderRadius: tokens.radius.control, px: 1.5, py: 1 }}>
          <Answer label={t('counsel.card.wish')} value={mine.wish} />
          <Answer label={t('counsel.card.times')} value={mine.times} />
          <Answer label={t('counsel.card.call')} value={mine.call} />
        </Box>
      )}
    </Stack>
  )
}

// 예약이 확정된 뒤: 언제, 어디로, 무엇을 해 두면 되는지. 상담 시각이 지나면 해 둘 일은 보이지 않는다
function Booked({ b, testsLeft, now }: { b: Booking; testsLeft: TestsLeft; now: Date }) {
  const at = b.scheduledAt
  const ahead = !!at && Date.parse(at) > now.getTime()
  const due = ahead ? testDue(at, now) : null
  const tests = ahead && testsLeft !== 'no' && (testsLeft === 'yes'
    ? due ? t('counsel.card.testsBy', { due }) : t('counsel.card.testsSoon')
    : due ? t('counsel.card.testsMaybeBy', { due }) : t('counsel.card.testsMaybeSoon'))
  const until = ahead ? changeUntil(at, now) : null
  const place = [b.centerName, b.method && t(`counsel.card.${b.method}`), b.durationMin && tidy(durationText(b.durationMin))].filter(Boolean).join(', ')
  // 비대면이면 찾아갈 곳이 아니므로 주소를 보이지 않는다. 방식을 정하지 않은 예약은 찾아갈 수도 있어 보인다
  const address = b.method === 'online' ? null : b.address
  const tel = b.phone?.replace(/[^0-9+]/g, '')
  return (
    <Stack spacing={1.25}>
      <Box>
        <Muted>{t('counsel.card.bookedTitle')}</Muted>
        {at && <Heading size={26}>{tidy(bookingWhen(at))}</Heading>}
      </Box>
      <Box>
        {place && <Typography sx={{ fontWeight: 600, wordBreak: 'keep-all' }}>{place}</Typography>}
        {address && <Muted>{address}</Muted>}
        {b.phone && <Muted>{b.phone}</Muted>}
      </Box>
      {(address || tel) && (
        <Stack direction="row" sx={{ gap: 1 }}>
          {/* 층수까지 넣으면 지도가 찾지 못해 쉼표 앞까지만 넘긴다 */}
          {address && <Button variant="outlined" sx={{ flex: 1 }} href={`https://map.naver.com/p/search/${encodeURIComponent(address.split(',')[0])}`} target="_blank" rel="noreferrer">{t('counsel.card.map')}</Button>}
          {tel && <Button variant="outlined" sx={{ flex: 1 }} href={`tel:${tel}`}>{t('counsel.card.phone')}</Button>}
        </Stack>
      )}
      {(tests || until) && (
        <Box sx={{ borderTop: `1px solid ${tokens.surface[200]}`, pt: 1.25 }}>
          {tests && <Typography variant="body2" sx={{ fontWeight: 600, wordBreak: 'keep-all' }}>{tests}</Typography>}
          {until && <Typography variant="body2" color="text.secondary" sx={{ mt: tests ? 0.5 : 0, wordBreak: 'keep-all' }}>{t(tel ? 'counsel.card.changeUntil' : 'counsel.card.changeUntilNoPhone', { when: tidy(until) })}</Typography>}
        </Box>
      )}
    </Stack>
  )
}

const Note = ({ title, body, children }: { title: string; body?: string; children?: ReactNode }) => (
  <Stack spacing={1}>
    <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>{title}</Typography>
    {body && <Muted>{body}</Muted>}
    {children}
  </Stack>
)

// 상담 신청서 카드 (B2). 패키지 주문 판 안 첫 자리에 놓인다.
// 아래 검사는 신청서를 내고 상담센터가 예약을 확정한 뒤에 열린다 (11-04, 시나리오 §5-1): 제출 전 → 연락 대기 → 예약 확정 → 상담 완료
export default function CounselCard({ c, testsLeft, onOpen, now = new Date() }: {
  c: Counsel
  // 이 주문에 아직 마치지 않은 검사가 있는지
  testsLeft: TestsLeft
  onOpen: () => void
  now?: Date
}) {
  const b = c.booking
  // 한 번 잡혔던 예약이 취소됐거나 다음 회차를 기다리는 때. 상담 DB 가 알려 주지 않으면 검사가 이미 열렸는지로 안다
  const again = b?.firstContact == null ? c.testsOpen : !b.firstContact
  return (
    <Box sx={{ p: 2, borderRadius: tokens.radius.card, bgcolor: tokens.surface[0], border: `1px solid ${c.submitted ? tokens.surface[200] : tokens.teal[500]}` }}>
      {!c.submitted
        ? <Note title={t('counsel.card.title')} body={t('counsel.card.bodyInGroup')}><Button variant="contained" onClick={onOpen}>{t('counsel.card.button')}</Button></Note>
        : b?.state === 'confirmed' ? <Booked b={b} testsLeft={testsLeft} now={now} />
        : b?.state === 'completed' ? <Note title={t('counsel.card.completedTitle')} />
        : b?.state === 'cancelled' ? <Note title={t('counsel.card.cancelledTitle')} />
        : again ? <Note title={t('counsel.card.rebookTitle')} body={t('counsel.card.pickUp')} />
        : <Waiting c={c} now={now} />}
    </Box>
  )
}
