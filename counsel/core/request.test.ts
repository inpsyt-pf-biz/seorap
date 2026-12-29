import { assertEquals } from '@std/assert'
import { bookingSteps, byNearness, callsText, focusSession, isFresh, isOver, nearness, noticeText, requestDue, requestState, wishText, type RequestEvent, type RequestSession } from './request.ts'

const NOW = new Date('2026-12-29T10:00:00+09:00')
const session = (over: Partial<RequestSession> = {}): RequestSession => ({ id: 's', seq: 1, status: 'requested', center_id: 'a', scheduled_at: null, duration_min: null, ...over })
let id = 0
const ev = (kind: RequestEvent['kind'], over: Partial<RequestEvent> = {}): RequestEvent =>
  ({ id: ++id, session_id: 's', at: '2026-12-28T10:00:00+09:00', kind, to_status: null, to_center: 'a', undo_of: null, note: null, by_center: false, ...over })
const sent = (over: Partial<RequestEvent> = {}) => ev('assigned', { to_status: 'requested', note: '희망일에 맞춰 주세요', ...over })

Deno.test('요청 상황: 지금 센터에 보낸 뒤의 전화만 세고, 되돌린 전화는 뺀다', () => {
  const first = sent({ to_center: 'b' })
  const old = ev('missed_call', { to_center: 'b' })
  const again = ev('reassigned', { to_status: 'requested', at: '2026-12-28T18:00:00+09:00', note: '새로 남긴 말' })
  const call = ev('missed_call', { at: '2026-12-29T09:00:00+09:00', by_center: true })
  const wrong = ev('missed_call', { by_center: true })
  const events = [first, old, again, call, wrong, ev('call_undone', { undo_of: wrong.id })]
  const r = requestState(session(), [...events].reverse())
  assertEquals(r, {
    requestedAt: '2026-12-28T18:00:00+09:00', note: '새로 남긴 말', missedCalls: 1, missedAt: '2026-12-29T09:00:00+09:00', firstContact: true, booked: null, stopped: null,
  })
  assertEquals(callsText(r, NOW), '1번 전화했는데 안 받으셨어요. 오늘 오전 9시')
  assertEquals(callsText({ missedCalls: 0, missedAt: null }, NOW), '아직 전화한 기록이 없어요')
})

Deno.test('요청 상황: 센터에 남긴 말은 마지막에 쓴 것이고, 비우면 없는 것이다', () => {
  const s = sent()
  assertEquals(requestState(session(), [s]).note, '희망일에 맞춰 주세요')
  assertEquals(requestState(session(), [s, ev('center_note', { note: '주차 안내도 부탁드려요' })]).note, '주차 안내도 부탁드려요')
  assertEquals(requestState(session(), [s, ev('center_note', { note: '주차' }), ev('center_note')]).note, null)
  // 다른 센터로 바꾸면 앞 센터에 남긴 말은 따라가지 않는다
  assertEquals(requestState(session({ center_id: 'b' }), [s, ev('center_note', { note: '주차' }), ev('reassigned', { to_center: 'b', to_status: 'requested' })]).note, null)
})

Deno.test('요청 상황: 확정과 멈춘 이유, 한 번 확정한 건은 처음 연락이 아니다', () => {
  const ok = ev('status_changed', { to_status: 'confirmed', by_center: true, at: '2026-12-29T09:30:00+09:00' })
  const booked = requestState(session({ status: 'confirmed' }), [sent(), ok])
  assertEquals([booked.booked, booked.firstContact], [{ id: ok.id, at: '2026-12-29T09:30:00+09:00', byCenter: true, moved: false }, false])
  const moved = ev('rescheduled', { to_status: 'confirmed' })
  const after = requestState(session({ status: 'confirmed' }), [ok, moved])
  assertEquals([after.booked?.id, after.booked?.moved], [moved.id, true])
  // 센터가 확정한 일정은 열어 보기 전까지 새 일정이고, 센터가 또 바꾸면 다시 새 일정이다. 인싸이트가 한 것은 아니다
  const fresh = (r: typeof booked, seen: number | null, status: 'confirmed' | 'completed' = 'confirmed') => isFresh({ status, seen }, r)
  const again = requestState(session({ status: 'confirmed' }), [ok, ev('rescheduled', { to_status: 'confirmed', by_center: true })])
  assertEquals([fresh(booked, null), fresh(booked, ok.id), fresh(again, ok.id), fresh(after, null), fresh(booked, null, 'completed')], [true, false, true, false, false])
  const no = ev('status_changed', { to_status: 'unable', note: '맡을 상담사가 없어요', by_center: true })
  assertEquals(requestState(session({ status: 'unable' }), [sent(), no]).stopped, { at: '2026-12-28T10:00:00+09:00', reason: '맡을 상담사가 없어요', byCenter: true })
  assertEquals(requestDue(booked, '2026-12-28T10:00:00+09:00', NOW), null)
  assertEquals(requestDue(requestState(session(), [sent()]), null, NOW), null)
})

Deno.test('다섯 단계: 끝난 것, 지금 할 것, 아래에 적는 글', () => {
  const tests = [{ exam_status: 'completed', exam_completed_at: '2026-12-28T12:00:00+09:00' }, { exam_status: 'unused', exam_completed_at: null }]
  const steps = (s: RequestSession, events: RequestEvent[], submittedAt: string | null = '2026-12-27T10:00:00+09:00', t = tests) =>
    bookingSteps({ session: s, request: requestState(s, events), submittedAt, tests: t }, NOW).map((x) => `${x.state} ${x.note}`.trim())
  assertEquals(steps(session({ status: 'unassigned', center_id: null }), [], null), ['now 아직 안 냈어요', 'todo', 'todo', 'todo 검사 2개 중 1개 남았어요', 'todo'])
  assertEquals(steps(session({ status: 'unassigned', center_id: null }), []), ['done 12월 27일(일)', 'now', 'todo', 'todo 검사 2개 중 1개 남았어요', 'todo'])
  assertEquals(steps(session(), [sent()]), ['done 12월 27일(일)', 'done 12월 28일(월)', 'now 센터가 연락 중', 'todo 검사 2개 중 1개 남았어요', 'todo'])
  const ok = ev('status_changed', { to_status: 'confirmed', at: '2026-12-29T09:30:00+09:00' })
  const confirmed = session({ status: 'confirmed', scheduled_at: '2027-01-06T19:00:00+09:00' })
  assertEquals(steps(confirmed, [sent(), ok]), ['done 12월 27일(일)', 'done 12월 28일(월)', 'done 12월 29일(화)', 'now 1월 3일(일)까지', 'todo 1월 6일(수)'])
  assertEquals(steps(confirmed, [sent(), ok], undefined, [tests[0]]), ['done 12월 27일(일)', 'done 12월 28일(월)', 'done 12월 29일(화)', 'done 12월 28일(월)', 'now 1월 6일(수)'])
  const no = ev('status_changed', { to_status: 'unable' })
  assertEquals(steps(session({ status: 'unable' }), [sent(), no])[1], 'now 다시 요청해 주세요')
  // 신청서 없이 등록한 지난 건: 이미 확정했으면 신청서를 지금 할 일로 세우지 않는다
  assertEquals(steps(confirmed, [sent(), ok], null, []), ['todo 아직 안 냈어요', 'done 12월 28일(월)', 'done 12월 29일(화)', 'todo', 'now 1월 6일(수)'])
  assertEquals(steps(session({ status: 'cancelled' }), []).some((x) => x.startsWith('now')), false)
})

Deno.test('먼저 보일 회차: 다시 요청할 것, 상담일이 지난 것, 끝나지 않은 첫 회차', () => {
  const a = session({ id: '1', seq: 1, status: 'confirmed', scheduled_at: '2027-01-06T19:00:00+09:00' })
  const b = session({ id: '2', seq: 2, status: 'unable' })
  const old = session({ id: '3', seq: 3, status: 'confirmed', scheduled_at: '2026-12-28T19:00:00+09:00' })
  assertEquals([focusSession([a, b, old], NOW)?.id, focusSession([a, old], NOW)?.id, focusSession([a], NOW)?.id, focusSession([], NOW)], ['2', '3', '1', null])
  const all = (...st: RequestSession['status'][]) => st.map((status, i) => session({ id: `${i + 1}`, seq: i + 1, status }))
  assertEquals([focusSession(all('completed', 'unassigned'), NOW)?.id, focusSession(all('completed', 'completed', 'cancelled'), NOW)?.id, focusSession(all('cancelled', 'cancelled'), NOW)?.id], ['2', '2', '1'])
  // 상담하는 중에는 끝난 것으로 보지 않는다. 길이가 없으면 한 시간
  const going = (duration_min: number | null) => session({ status: 'confirmed', scheduled_at: new Date(NOW.getTime() - 90 * 60_000).toISOString(), duration_min })
  assertEquals([going(120), going(90), going(null)].map((x) => isOver(x, NOW)), [false, true, true])
  assertEquals([isOver(old, NOW), isOver(a, NOW), isOver(b, NOW)], [true, false, false])
})

Deno.test('가까운 센터: 자유롭게 적은 사는 곳에서 시·도와 구·시를 찾는다', () => {
  const c = (location_sido: string | null, location_sigungu: string | null) => ({ location_sido, location_sigungu })
  assertEquals([nearness('서울 강남구', c('서울', '강남')), nearness('서울특별시 서초구', c('서울', '강남')), nearness('경기도 수원시', c('경기', '수원')), nearness('충청남도 천안시', c('충남', '천안'))], [2, 1, 2, 2])
  assertEquals([nearness('경기 광주시', c('광주', '광산')), nearness('부산 해운대구', c('서울', '강남')), nearness(null, c('서울', '강남')), nearness('강남구', c('서울', '강남')), nearness('서울', c(null, null))], [0, 0, 0, 0, 0])
  const list = [{ name: '먼 곳', ...c('부산', '해운대'), open_count: 0 }, { name: '바쁜 곳', ...c('서울', '마포'), open_count: 5 }, { name: '한가한 곳', ...c('서울', '강남'), open_count: 1 }, { name: '같은 구', ...c('서울', '서초'), open_count: 9 }]
  assertEquals(byNearness(list, '서울 서초구').map((x) => x.name), ['같은 구', '한가한 곳', '바쁜 곳', '먼 곳'])
})

Deno.test('고객이 원하는 때와 센터에 알릴 글', () => {
  const a = { preferred_schedule: '평일 저녁, 토요일 오전 / 희망일: 1월 6일(수) / 대면 / 연락: 평일 저녁', preferred_method: '대면' }
  assertEquals(wishText(a, 1), '1월 6일(수), 평일 저녁, 토요일 오전, 대면')
  assertEquals(wishText(a, 2), '평일 저녁, 토요일 오전, 대면')
  assertEquals(wishText({ preferred_schedule: '상관없음', preferred_method: '상관없음' }, 1), '언제든 괜찮아요, 대면과 비대면 모두 괜찮아요')
  assertEquals(wishText({ preferred_schedule: null, preferred_method: null }, 1), null)
  assertEquals(noticeText({ date: '12월 31일(목)', late: false }, 'http://x'), '상담 예약 요청이 1건 왔어요. 12월 31일(목)까지 고객에게 전화해 주세요. http://x')
  assertEquals(noticeText({ date: '12월 20일(일)', late: true }, 'http://x'), '상담 예약 요청이 1건 왔어요. 고객에게 전화해 일정을 잡아 주세요. http://x')
})
