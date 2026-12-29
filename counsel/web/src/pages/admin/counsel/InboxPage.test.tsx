import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { InboxItem } from '@counsel-core/inbox.ts'
import type { PurchaseRow } from '@counsel-core/purchases.ts'
import { createFromInbox, listInbox, listPurchases } from '../../../lib/api'
import InboxPage from './InboxPage'

vi.mock('../../../lib/api', async () => ({
  ...Object.fromEntries(Object.entries(await vi.importActual<Record<string, unknown>>('../../../lib/api')).map(([k, v]) => [k, typeof v === 'function' ? vi.fn(async () => []) : v])),
}))
vi.mock('../../../lib/supabase', () => ({ supabase: {} }))
vi.mock('../../../shell/session', () => ({ useSession: () => ({ state: { status: 'ready' } }), hasCap: () => true }))

const item = (id: string, client_name: string, client_phone: string): InboxItem =>
  ({ id, purchase_type: 'test_main', submitted_at: '2026-12-29T00:00:00Z', client_name, guardian_name: null, client_phone, guardian_phone: null, test_name: null, naver_product_order_id: null, created_at: '2026-12-29T00:00:00Z' })
const applied: PurchaseRow = {
  id: 'p1', purchase_type: 'test_main', product_name: 'STS', paid_at: null, source: 'manual', created_at: '2026-12-20T00:00:00Z', naver_product_orders: null, naver_orderers: null, purchase_tests: [], sessions: [],
  applications: { client_name: '김예시', client_phone: '010-0000-0001', guardian_name: null, guardian_phone: null, test_name: null, submitted_at: '2026-12-20T00:00:00Z', residence: null, preferred_method: null, preferred_schedule: null, consent_third_party: true },
}
const create = () => screen.getByRole('button', { name: '새 구매 건으로 등록' })

beforeEach(async () => {
  vi.mocked(listInbox).mockResolvedValue([item('i1', '김 예시', '01000000001'), item('i2', '박예시', '010-0000-0002')])
  vi.mocked(listPurchases).mockResolvedValue([applied])
  vi.mocked(createFromInbox).mockResolvedValue(1)
  render(<MemoryRouter><InboxPage /></MemoryRouter>)
  await screen.findByText('김 예시')
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

describe('신청서 대기함: 두 번 신청한 고객', () => {
  it('이미 신청한 고객이면 알리고, 새 구매 건으로 등록하기 전에 한 번 더 묻는다', async () => {
    const row = within(screen.getByText('김 예시').closest('tr')!)
    expect(row.getByText('이미 신청한 고객이에요 (2026-12-20 신청)')).toBeTruthy()
    expect(row.getByRole('link', { name: '그 신청 보기' }).getAttribute('href')).toBe('/admin/counsel/purchases/p1')
    fireEvent.click(row.getByRole('checkbox'))
    fireEvent.click(create())
    const dialog = within(await screen.findByRole('dialog'))
    expect(createFromInbox).not.toHaveBeenCalled()
    fireEvent.click(dialog.getByRole('button', { name: '새 구매 건으로 등록' }))
    await waitFor(() => expect(createFromInbox).toHaveBeenCalledWith(['i1']))
  })
  it('같은 고객의 신청서가 대기함에 둘 있으면 알리고, 함께 등록하기 전에 묻는다', async () => {
    cleanup()
    vi.mocked(listPurchases).mockResolvedValue([])
    render(<MemoryRouter><InboxPage /></MemoryRouter>)
    await screen.findByText('김 예시')
    expect(screen.queryByText(/대기함에 또 있어요/)).toBeNull()
    cleanup()
    vi.mocked(listInbox).mockResolvedValue([item('i1', '김 예시', '01000000001'), item('i2', '박예시', '010-0000-0002'), item('i3', '김예시', '010-0000-0001')])
    render(<MemoryRouter><InboxPage /></MemoryRouter>)
    expect(await screen.findAllByText('같은 고객의 신청서가 대기함에 또 있어요')).toHaveLength(2)
    fireEvent.click(screen.getByRole('checkbox', { name: '모두 선택' }))
    fireEvent.click(create())
    expect((await screen.findByRole('dialog')).textContent).toContain('고른 신청서 가운데 1건은')
    expect(createFromInbox).not.toHaveBeenCalled()
  })
  it('처음 신청한 고객은 묻지 않고 바로 등록한다', async () => {
    const row = within(screen.getByText('박예시').closest('tr')!)
    expect(row.queryByText(/이미 신청한 고객/)).toBeNull()
    fireEvent.click(row.getByRole('checkbox'))
    fireEvent.click(create())
    await waitFor(() => expect(createFromInbox).toHaveBeenCalledWith(['i2']))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
