import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import type { Center } from '@counsel-core/centers.ts'
import { CounselError } from '@counsel-core/errors.ts'
import type { ListedSession, PurchaseRow } from '@counsel-core/purchases.ts'
import App from '../../../App'
import { countInbox, listCenters, listPurchases } from '../../../lib/api'
import { SessionContext } from '../../../shell/session'

vi.mock('../../../lib/api', async () => ({
  ...Object.fromEntries(Object.entries(await vi.importActual<Record<string, unknown>>('../../../lib/api')).map(([k, v]) => [k, typeof v === 'function' ? vi.fn(async () => []) : v])),
  countInbox: vi.fn(async () => 2), getPurchaseDetail: vi.fn(() => new Promise(() => {})),
}))
vi.mock('../../../lib/supabase', () => ({ supabase: {} }))

const NOW = new Date('2026-12-29T10:00:00+09:00')
const session = (status: ListedSession['status'], over: Partial<ListedSession> = {}): ListedSession => ({
  id: 's', seq: 1, status, center_id: status === 'unassigned' ? null : 'a', scheduled_at: status === 'confirmed' || status === 'completed' ? '2027-01-06T10:00:00Z' : null, duration_min: null, events: [], seen: null, ...over,
})
const row = (name: string, sessions: ListedSession[], over: Partial<PurchaseRow> = {}): PurchaseRow => ({
  id: name, purchase_type: 'test_main', product_name: 'STS 커플 기질검사', paid_at: '2026-12-28T00:00:00Z', source: 'manual', created_at: '2026-12-28T00:00:00Z', sessions, naver_product_orders: null, naver_orderers: null, purchase_tests: [],
  applications: { client_name: name, client_phone: '010-0000-0001', guardian_name: null, guardian_phone: null, test_name: null, submitted_at: '2026-12-28T00:00:00Z', residence: null, preferred_method: null, preferred_schedule: null, consent_third_party: true }, ...over,
})
const confirmed = { id: 7, session_id: 's', at: '2026-12-29T00:00:00Z', kind: 'status_changed' as const, to_status: 'confirmed', to_center: 'a', undo_of: null, note: null, by_center: true }
const rows = [
  row('가요청', [session('unassigned')]), row('나연락', [session('requested')]), row('다새일정', [session('confirmed', { events: [confirmed] })]), row('라확정', [session('confirmed')]),
  row('마완료', [session('completed')]), row('바미분류', [session('unassigned')], { purchase_type: null, applications: null, naver_orderers: { name_masked: '바**', tel_masked: '010-****-0001' } }),
]
const plain = (el: Element | null) => el!.textContent!.replace(/\u00a0/g, ' ')
const section = (name: RegExp) => screen.getByRole('region', { name })
let at: ReturnType<typeof useLocation>
let go: ReturnType<typeof useNavigate>
function Where() { at = useLocation(); go = useNavigate(); return null }
const open = async (path = '/admin/counsel/purchases', caps = ['purchase.manage', 'session.assign']) => {
  render(
    <SessionContext value={{ state: { status: 'ready', ctx: { user_id: 'u', display_name: '이담당', caps, membership: { center_id: 'h', center_name: '인싸이트', is_headquarters: true, role: 'hq_manager' } } }, signIn: async () => true, signOut: async () => {} }}>
      <MemoryRouter initialEntries={[path]}><App /><Where /></MemoryRouter>
    </SessionContext>,
  )
  await screen.findByRole('region', { name: /내가 할 일/ })
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, shouldAdvanceTime: true, toFake: ['Date'] })
  vi.stubGlobal('scrollTo', () => {})
  Element.prototype.scrollIntoView = vi.fn()
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('min-width'), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }))
  vi.mocked(listCenters).mockResolvedValue([{ id: 'a', name: '마음숲' } as Center])
  vi.mocked(listPurchases).mockResolvedValue(rows)
})
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals() })

describe('구매 건 목록', () => {
  it('할 일 순서로 묶이고, 끝난 묶음은 접혀 있다', async () => {
    await open()
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['내가 할 일1', '센터가 연락 중1', '새로 확정된 일정1', '예약 확정1', '신청서 기다리는 중1', '상담 완료1', '취소0'])
    expect(plain(section(/내가 할 일/))).toContain('센터에 예약을 요청해 주세요')
    expect(plain(section(/새로 확정된 일정/))).toContain('1월 6일(수) 오후 7시마음숲')
    expect(screen.queryByText('마완료')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /상담 완료/ }))
    expect(within(section(/상담 완료/)).getByText('마완료')).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: /취소/ }).disabled).toBe(true)
    // 여러 건 고르기와 거르기는 없다
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.queryByRole('combobox')).toBeNull()
  })
  it('구매 구분이 비어 있으면 알려 준다', async () => {
    await open()
    expect(plain(section(/신청서 기다리는 중/))).toContain('구매 구분을 정해 주세요')
  })
  it('줄을 누르면 그 회차의 상세로 간다', async () => {
    await open()
    fireEvent.click(within(section(/새로 확정된 일정/)).getByRole('link'))
    await waitFor(() => expect(decodeURI(at.pathname)).toBe('/admin/counsel/purchases/다새일정'))
    expect(at.search).toBe('?session=s')
    expect(at.state).toEqual({ back: '/admin/counsel/purchases' })
  })
  it('주소로 고른 묶음은 펼쳐서 보인다', async () => {
    await open('/admin/counsel/purchases?group=completed')
    expect(screen.getByText('마완료')).toBeTruthy()
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled()
  })
  it('펼쳤다 접은 묶음을 다시 골라도 펼쳐지고, 비어 있는 묶음도 비었다고 알린다', async () => {
    vi.mocked(listPurchases).mockResolvedValue(rows.filter((r) => r.id !== '다새일정'))
    await open('/admin/counsel/purchases?group=completed')
    fireEvent.click(screen.getByRole('button', { name: /상담 완료/ }))
    expect(screen.queryByText('마완료')).toBeNull()
    act(() => { go('/admin/counsel/purchases?group=completed') })
    expect(screen.getByText('마완료')).toBeTruthy()
    act(() => { go('/admin/counsel/purchases?group=fresh') })
    expect(plain(section(/새로 확정된 일정/))).toContain('지금은 없어요')
  })
  it('다른 창에 다녀오면 다시 읽고, 못 읽어도 보이던 목록은 남는다', async () => {
    await open()
    vi.mocked(listPurchases).mockRejectedValue(new CounselError('generic', null))
    fireEvent(document, new Event('visibilitychange'))
    expect(plain(await screen.findByRole('alert'))).toContain('지금 보이는 내용이 예전 것일 수 있어요')
    expect(screen.getByText('가요청')).toBeTruthy()
    vi.mocked(listPurchases).mockResolvedValue([rows[3]])
    fireEvent.click(screen.getByRole('button', { name: '새로 불러오기' }))
    await waitFor(() => expect(screen.queryByText('가요청')).toBeNull())
    expect(screen.queryByRole('alert')).toBeNull()
  })
  it('겹쳐 읽으면 늦게 도착한 앞선 읽기를 버린다', async () => {
    await open()
    let slow!: (v: PurchaseRow[]) => void
    vi.mocked(listPurchases).mockImplementationOnce(() => new Promise((r) => { slow = r })).mockResolvedValueOnce([rows[3]])
    fireEvent(document, new Event('visibilitychange'))
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect(screen.queryByText('가요청')).toBeNull())
    await act(async () => { slow(rows) })
    expect(screen.queryByText('가요청')).toBeNull()
  })
  it('같은 고객이 두 번 신청했으면 두 건에 모두 알린다', async () => {
    const twin = row('가요청', [session('unassigned')], { id: '다른건' })
    vi.mocked(listPurchases).mockResolvedValue([...rows, twin])
    await open()
    expect(screen.getAllByText('같은 고객의 신청이 또 있어요')).toHaveLength(2)
  })
  it('할 일이 없으면 없다고 알리고, 대기함 건수가 보인다', async () => {
    vi.mocked(listPurchases).mockResolvedValue([rows[3]])
    await open()
    expect(screen.getByText('지금 할 일이 없어요')).toBeTruthy()
    expect(screen.getByRole('button', { name: '신청서 대기함 2' })).toBeTruthy()
    expect(countInbox).toHaveBeenCalled()
  })
})
