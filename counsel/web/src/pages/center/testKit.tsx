import { afterEach, beforeEach, expect, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import App from '../../App'
import { confirmCenterSession, getCenterHome, getCenterSession, type CenterDetail, type CenterHome, type CenterRequestDetail } from '../../lib/api'
import { SessionContext, type MyContext, type SessionState } from '../../shell/session'

// 센터 화면 시험이 함께 쓰는 고객과 누르는 동작. 서버 부르는 곳은 시험 파일마다 vi.mock 으로 바꾼다
export const NOW = new Date('2026-12-29T10:00:00+09:00')
export const request = {
  id: 'r1', seq: 1, seq_count: 1, status: 'requested' as const, first_contact: true, client_name: '김서연', scheduled_at: null, duration_min: null, method: null,
  client_phone: '010-0000-2841', guardian_name: null, guardian_phone: null, submitted_at: '2026-12-28T21:14:00+09:00', product_name: 'STS 커플 기질검사',
  preferred_schedule: '평일 저녁', preferred_method: '대면', note: '주차가 되는지 물어보셨어요', missed_calls: 0, missed_at: null,
}
export const booked = { id: 'b1', seq: 1, seq_count: 1, status: 'confirmed' as const, client_name: '박지호', scheduled_at: '2027-01-06T15:00:00+09:00', duration_min: 60, method: 'offline', tests_total: 2, tests_left: 1 }
export const home = (over: Partial<CenterHome> = {}): CenterHome => ({
  center: { name: '마음숲 상담센터', phone: '02-0000-0001', address: '서울 가상구 1', operating_hours: '평일 10:00~19:00' }, hq_phone: '02-0000-0100', sessions: [request, booked], ...over,
})
export const detail: CenterRequestDetail = { ...request, version: 2, client_birth: '1994-03-11', tests_pending: true, tests_locked: true, events: [], availability: null }
// 서랍 신청서에서 평일 저녁과 토요일 오전, 희망일 1월 6일(수)을 고른 고객
export const wished: CenterRequestDetail = {
  ...detail, preferred_schedule: '평일 저녁, 토요일 오전 / 희망일: 1월 6일(수) / 대면 / 연락: 평일 저녁',
  availability: { cells: [{ day: '평일', slot: '저녁', hours: '18~21시' }, { day: '토요일', slot: '오전', hours: '9~12시' }], start_date: null, wish_date: '2027-01-06' },
}
export const confirmed: CenterDetail = {
  ...request, status: 'confirmed', version: 3, client_birth: null, tests_pending: true, tests_locked: false, scheduled_at: '2027-01-06T19:00:00+09:00', duration_min: 60, method: 'offline', reason: '진로가 고민이에요', expectation: null, counsel_field: null, together: '연애 2년', tests: [],
  events: [{ id: 2, at: '2026-12-29T01:00:00Z', kind: 'status_changed', to_status: 'confirmed', to_scheduled_at: '2027-01-06T19:00:00+09:00', to_duration_min: 60, to_method: 'offline', by_center: true }],
}

export const ctx = (hq: boolean): MyContext => ({
  user_id: 'u', display_name: '시험', caps: hq ? ['session.assign'] : ['session.book'],
  membership: { center_id: 'c', center_name: hq ? '인싸이트' : '마음숲 상담센터', is_headquarters: hq, role: hq ? 'hq_manager' : 'center_scheduler' },
})
const Address = () => { const at = useLocation(); return <output>{at.pathname + at.search}</output> }
export const app = (path: string, state: SessionState) => (
  <SessionContext value={{ state, signIn: async () => true, signOut: async () => {} }}><MemoryRouter initialEntries={[path]}><App /><Address /></MemoryRouter></SessionContext>
)
export const ready = (hq: boolean): SessionState => ({ status: 'ready', ctx: ctx(hq) })
export const open = (path: string, state: SessionState = ready(false)) => render(app(path, state))
export const address = () => document.querySelector('output')!.textContent
export const comeBack = () => fireEvent(document, new Event('visibilitychange'))

// 시험마다 처음 상태로 되돌린다
export function setupCenterApp() {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, shouldAdvanceTime: true, toFake: ['Date'] })
    vi.stubGlobal('scrollTo', () => {})
    vi.mocked(getCenterHome).mockResolvedValue(home())
    vi.mocked(getCenterSession).mockResolvedValue(detail)
    vi.mocked(confirmCenterSession).mockResolvedValue(3)
  })
  afterEach(() => { cleanup(); vi.clearAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals() })
}

export const cell = (name: string) => screen.getByRole('button', { name })
// 확인 창은 잡힌 상담을 새로 읽은 뒤에 확정할 수 있다
export async function submit() {
  const b = await screen.findByRole<HTMLButtonElement>('button', { name: '확정하고 공유하기' })
  await waitFor(() => expect(b.disabled).toBe(false))
  fireEvent.click(b)
}
export const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name })
export async function pickSeven() {
  await screen.findByText('정한 시간을 눌러 주세요')
  fireEvent.click(button('다음 주'))
  fireEvent.click(cell('1월 6일(수) 오후 7시'))
}
