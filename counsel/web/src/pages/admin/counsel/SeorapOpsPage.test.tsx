import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { OpsStateResponse } from '@seorap-core/apiTypes.ts'
import { t } from '@counsel-core/copy.ko.ts'
import * as ops from '../../../lib/seorapOps'
import SeorapOpsPage, { emergencyCsv } from './SeorapOpsPage'

// 서버 통로만 가짜로 바꾼다. 오류 클래스는 상태 번호를 그대로 들고 있어야 화면이 403 을 가려낸다
vi.mock('../../../lib/seorapOps', () => {
  class SeorapOpsError extends Error {
    status: number
    constructor(status: number) { super(`seorap ops ${status}`); this.status = status }
  }
  return { SeorapOpsError, getOpsState: vi.fn(), setOpsSwitch: vi.fn(), markEmergencySent: vi.fn() }
})
// 확인 창이 떠 있는 동안과 닫히는 동안에는 뒤 화면이 가려진다 → 창이 사라진 뒤에 스위치를 다시 읽는다
const switchOf = async (name: string) => {
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  return screen.getByRole('switch', { name })
}

const off = { on: false, updatedBy: null, updatedAt: null }
const STATE: OpsStateResponse = {
  linkSendPaused: off, maintenanceMode: off,
  emergency: [
    { orderId: 'o1', orderNo: '2026110500017', productOrderNos: ['202611050001701'], productNames: ['STS 성인 기질검사'], quantity: 1, paidAt: '2026-11-05T01:00:00Z', state: 'unopened', isTest: false },
    { orderId: 'o2', orderNo: '2026110600018', productOrderNos: ['202611060001801'], productNames: ['GOLDEN 성격유형검사'], quantity: 2, paidAt: '2026-11-06T01:00:00Z', state: 'unsent', isTest: true },
  ],
}
beforeEach(() => {
  vi.mocked(ops.getOpsState).mockResolvedValue(STATE)
})
afterEach(() => { cleanup(); vi.clearAllMocks() })
const open = () => render(<MemoryRouter><SeorapOpsPage /></MemoryRouter>)

describe('서랍 운영 (퇴로 화면)', () => {
  it('스위치 둘과 아직 코드를 받지 못한 주문 목록을 보여 준다. 고객 이름·번호 칸은 없다', async () => {
    open()
    const table = await screen.findByRole('table')
    expect(screen.getByRole('switch', { name: t('ops.pause.title') })).toHaveProperty('checked', false)
    expect(screen.getByRole('switch', { name: t('ops.maint.title') })).toHaveProperty('checked', false)
    const heads = within(table).getAllByRole('columnheader').map((h) => h.textContent)
    expect(heads.slice(1)).toEqual([t('ops.col.orderNo'), t('ops.col.productOrderNo'), t('ops.col.product'), t('ops.col.quantity'), t('ops.col.paidAt'), t('ops.col.state')])
    expect(within(table).getByText('2026110500017')).toBeTruthy()
    expect(within(table).getByText(t('ops.state.unopened'))).toBeTruthy()
    expect(within(table).getByText(t('ops.state.unsent'))).toBeTruthy()
  })

  it('스위치는 확인 창을 거쳐서만 바뀌고, 바꾼 사람과 시각이 보인다', async () => {
    vi.mocked(ops.setOpsSwitch).mockResolvedValue({ ...STATE, linkSendPaused: { on: true, updatedBy: '김건우', updatedAt: '2026-11-13T00:40:00Z' } })
    open()
    fireEvent.click(await screen.findByRole('switch', { name: t('ops.pause.title') }))
    expect(ops.setOpsSwitch).not.toHaveBeenCalled()
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/켜면 새로 들어오는 주문에 서랍 링크를 보내지 않고 발송 대기로 쌓아요/)).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: t('ops.confirm.on') }))
    await waitFor(() => expect(ops.setOpsSwitch).toHaveBeenCalledWith('link_send_paused', true))
    expect(await switchOf(t('ops.pause.title'))).toHaveProperty('checked', true)
    expect(screen.getByText(/김건우/)).toBeTruthy()
  })

  it('확인 창에서 그만두면 아무것도 바뀌지 않는다', async () => {
    open()
    fireEvent.click(await screen.findByRole('switch', { name: t('ops.maint.title') }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: t('ops.cancel') }))
    expect(ops.setOpsSwitch).not.toHaveBeenCalled()
    expect(await switchOf(t('ops.maint.title'))).toHaveProperty('checked', false)
  })

  it('고른 주문만 비상 발송함으로 표시하고, 서버가 실제로 표시한 수를 알려 준다', async () => {
    vi.mocked(ops.markEmergencySent).mockResolvedValue({ ...STATE, emergency: [STATE.emergency[1]], marked: 1 })
    open()
    const table = await screen.findByRole('table')
    const mark = screen.getByRole('button', { name: t('ops.mark') })
    expect(mark).toHaveProperty('disabled', true)
    fireEvent.click(within(table).getByRole('checkbox', { name: '2026110500017' }))
    fireEvent.click(mark)
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: t('ops.mark.confirmYes') }))
    await waitFor(() => expect(ops.markEmergencySent).toHaveBeenCalledWith(['o1']))
    expect(await screen.findByText(t('ops.marked', { n: 1 }))).toBeTruthy()
    await waitFor(() => expect(within(screen.getByRole('table')).queryByText('2026110500017')).toBeNull())
  })

  it('서버가 실패하면 성공처럼 보이지 않고, 스위치도 그대로다', async () => {
    vi.mocked(ops.setOpsSwitch).mockRejectedValue(new ops.SeorapOpsError(502))
    open()
    fireEvent.click(await screen.findByRole('switch', { name: t('ops.pause.title') }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: t('ops.confirm.on') }))
    expect(await screen.findByText(t('ops.failed'))).toBeTruthy()
    expect(await switchOf(t('ops.pause.title'))).toHaveProperty('checked', false)
  })

  it('본사 관리자가 아니면(403) 권한 안내만 보인다', async () => {
    vi.mocked(ops.getOpsState).mockRejectedValue(new ops.SeorapOpsError(403))
    open()
    expect(await screen.findByText(t('ops.forbidden'))).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('목록이 비면 표 대신 한 줄 안내를 보인다', async () => {
    vi.mocked(ops.getOpsState).mockResolvedValue({ ...STATE, emergency: [] })
    open()
    expect(await screen.findByText(t('ops.empty'))).toBeTruthy()
  })
})

describe('비상 발송 목록 내려받기', () => {
  it('엑셀에서 한글이 깨지지 않게 BOM 을 붙이고, 주문번호가 숫자로 바뀌지 않게 글자로 넣는다', () => {
    const csv = emergencyCsv(STATE.emergency)
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    const lines = csv.slice(1).split('\r\n')
    expect(lines[0]).toBe('주문번호,상품주문번호,상품,수량,결제일시,상태')
    expect(lines[1]).toBe('="2026110500017",="202611050001701","STS 성인 기질검사",1,2026-11-05 10:00,열지 않음')
    expect(lines.length).toBe(3)
  })
})
