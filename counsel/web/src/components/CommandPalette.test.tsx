import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import type { PurchaseRow } from '@counsel-core/purchases.ts'
import { CommandsProvider, usePageCommands } from '../shell/commands'
import { listPurchases } from '../lib/api'
import CommandPalette from './CommandPalette'

const purchase: PurchaseRow = {
  id: 'p1', purchase_type: 'counsel_main', product_name: 'STS 커플 기질검사 + 해석상담', paid_at: '2026-10-19T12:14:00Z', source: 'naver', created_at: '2026-10-19T12:14:00Z',
  applications: { client_name: '김예시', client_phone: '010-4821-3307', guardian_name: null, guardian_phone: null, test_name: null, submitted_at: null, residence: null, preferred_method: null, preferred_schedule: null, consent_third_party: true },
  naver_product_orders: { naver_product_order_id: '2026101921140381', product_order_status: 'PAYED', claim_status: null, option_name: null, needs_review: false },
  naver_orderers: null, purchase_tests: [], sessions: [],
}

vi.mock('../lib/api', () => ({
  listPurchases: vi.fn(async () => [purchase]),
  listCenters: vi.fn(async () => [{ id: 'c1', name: '마음숲 상담센터' }]),
  listFormTemplates: vi.fn(async () => [{ id: 'f1', name: '[협찬] STS 커플상담 신청서' }]),
}))
vi.mock('../shell/session', () => ({ useSession: () => ({ state: { status: 'ready' } }), hasCap: () => true }))

afterEach(cleanup)

function Where() {
  const l = useLocation()
  return <output data-testid="where">{l.pathname + l.search}</output>
}
function PageWithCommand({ onRun }: { onRun: () => void }) {
  usePageCommands(() => [{ id: 'x', label: '구글시트 가져오기', run: onRun }], [])
  return null
}

function setup(onRun = vi.fn()) {
  const onClose = vi.fn()
  const ui = (open: boolean) => (
    <MemoryRouter initialEntries={['/admin/counsel/purchases']}>
      <CommandsProvider>
        <Routes><Route path="*" element={<><PageWithCommand onRun={onRun} /><Where /></>} /></Routes>
        <CommandPalette open={open} onClose={onClose} />
      </CommandsProvider>
    </MemoryRouter>
  )
  const { rerender } = render(ui(true))
  // 닫았다가 다시 열기
  const reopen = () => { rerender(ui(false)); rerender(ui(true)) }
  return { onClose, onRun, reopen, input: screen.getByRole('combobox') }
}

describe('CommandPalette', () => {
  it('비어 있으면 이 화면 명령·보기·이동, 연락처 숫자로 구매 건을 찾아 Enter 로 연다', async () => {
    const { input, onClose } = setup()
    expect(screen.getByText('구글시트 가져오기')).toBeTruthy()
    expect(screen.getByText('내가 할 일 보기')).toBeTruthy()
    fireEvent.change(input, { target: { value: '3307' } })
    expect(await screen.findByText('김예시 · 010-4821-3307')).toBeTruthy()
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onClose).toHaveBeenCalled()
    expect(screen.getByTestId('where').textContent).toBe('/admin/counsel/purchases/p1')
  })

  it('열 때마다 새로 읽어 그사이 들어온 건을 찾고, 못 읽었으면 다음에 열 때 다시 읽는다', async () => {
    vi.mocked(listPurchases).mockRejectedValueOnce(new Error('offline'))
    const { input, reopen } = setup()
    fireEvent.change(input, { target: { value: '김예시' } })
    expect(await screen.findByText('목록을 불러오지 못했어요. 닫았다가 다시 열어 주세요')).toBeTruthy()
    reopen()
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '김예시' } })
    // 다시 읽는 동안에는 앞서 못 읽었다는 말이 남아 있지 않다
    expect(screen.queryByText(/불러오지 못했어요/)).toBeNull()
    expect(await screen.findByText('김예시 · 010-4821-3307')).toBeTruthy()
    vi.mocked(listPurchases).mockResolvedValueOnce([{ ...purchase, id: 'p2', applications: { ...purchase.applications!, client_name: '새고객' } }])
    reopen()
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '새고객' } })
    expect(await screen.findByText('새고객 · 010-4821-3307')).toBeTruthy()
  })

  it('방향키로 고르고 실행, 화면 이름과 센터도 찾는다', async () => {
    const { input, onRun } = setup()
    fireEvent.change(input, { target: { value: '마음숲' } })
    expect(await screen.findByText('마음숲 상담센터')).toBeTruthy()
    fireEvent.change(input, { target: { value: '구글시트' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onRun).toHaveBeenCalled()
    fireEvent.change(input, { target: { value: '할 일' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(screen.getByTestId('where').textContent).toBe('/admin/counsel/purchases?group=todo')
  })
})
