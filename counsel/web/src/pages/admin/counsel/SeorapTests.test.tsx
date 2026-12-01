import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { OpsTestRow, OpsTestsResponse } from '@seorap-core/apiTypes.ts'
import { t } from '@counsel-core/copy.ko.ts'
import * as ops from '../../../lib/seorapOps'
import SeorapTestsPage from './SeorapTestsPage'

// 서랍 검사 설정 (12-01). 서버 통로만 가짜로 바꾼다
vi.mock('../../../lib/seorapOps', () => {
  class SeorapOpsError extends Error {
    status: number
    problems: string[]
    constructor(status: number, problems: string[] = []) { super(`seorap ops ${status}`); this.status = status; this.problems = problems }
  }
  return { SeorapOpsError, getTests: vi.fn(), saveTest: vi.fn() }
})

const row = (over: Partial<OpsTestRow>): OpsTestRow => ({
  testItemId: 'PSY-STS-ADULT', testName: 'STS 성인 기질검사', allowLaunch: true, allowForward: true, recipientLabels: ['연인', '배우자'],
  firstSeenAt: '2026-10-22T01:00:00Z', updatedAt: '2026-11-25T01:00:00Z', updatedBy: '김건우', unusedCount: 12, ...over,
})
const LIST: OpsTestsResponse = {
  tests: [
    row({}),
    row({ testItemId: 'PSY-STS-INFANT', testName: 'STS 영유아 기질검사', allowForward: false, recipientLabels: [], unusedCount: 3 }),
    row({ testItemId: 'PSY-GOLDEN', testName: 'GOLDEN 성격유형검사', recipientLabels: [], updatedAt: null, updatedBy: null, unusedCount: 0 }),
  ],
}

beforeEach(() => { vi.mocked(ops.getTests).mockResolvedValue(LIST) })
afterEach(() => { cleanup(); vi.clearAllMocks() })

const rowOf = async (name: string) => (await screen.findByText(name)).closest('tr') as HTMLElement
const switchIn = (tr: HTMLElement, col: 'launch' | 'forward') =>
  within(tr).getByRole('switch', { name: t(`tests.col.${col}`) }) as HTMLInputElement

describe('서랍 검사 설정', () => {
  it('검사마다 이름 · 검사상품 ID · 스위치 · 호칭 · 마지막 변경을 보이고, 바꾼 적 없는 검사는 [새 검사]', async () => {
    render(<SeorapTestsPage />)
    const adult = await rowOf('STS 성인 기질검사')
    expect(within(adult).getByText('PSY-STS-ADULT')).toBeTruthy()
    expect(within(adult).getByText('연인 · 배우자')).toBeTruthy()
    expect(within(adult).getByText(t('tests.changed', { at: '11-25', who: '김건우' }))).toBeTruthy()
    expect(switchIn(adult, 'launch').checked).toBe(true)
    const infant = await rowOf('STS 영유아 기질검사')
    expect(switchIn(infant, 'forward').checked).toBe(false)
    expect(within(infant).getByText(t('tests.labels.forwardOff'))).toBeTruthy()
    const golden = await rowOf('GOLDEN 성격유형검사')
    expect(within(golden).getByText(t('tests.new'))).toBeTruthy()
    expect(within(golden).getByText(t('tests.neverChanged'))).toBeTruthy()
    expect(within(golden).getByText(t('tests.labels.none'))).toBeTruthy()
  })

  it('켜진 것이 하나뿐이면 그 스위치는 누를 수 없고 이유를 보인다', async () => {
    render(<SeorapTestsPage />)
    const infant = await rowOf('STS 영유아 기질검사')
    expect(switchIn(infant, 'launch').disabled).toBe(true)
    expect(within(infant).getByText(t('tests.keepOne'))).toBeTruthy()
    expect(switchIn(infant, 'forward').disabled).toBe(false)
  })

  it('스위치를 누르면 쓰지 않은 발송권 수를 담은 확인 창, 그만두면 아무것도 저장하지 않는다', async () => {
    render(<SeorapTestsPage />)
    fireEvent.click(switchIn(await rowOf('STS 성인 기질검사'), 'forward'))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(t('tests.ask.off', { name: 'STS 성인 기질검사', button: '전달하기' }))).toBeTruthy()
    expect(within(dialog).getByText(t('tests.confirm.off', { n: 12, button: '전달하기' }))).toBeTruthy()
    expect(within(dialog).getByText(t('tests.confirm.forwardOffKeep'))).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: t('tests.cancel') }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(ops.saveTest).not.toHaveBeenCalled()
    expect(switchIn(await rowOf('STS 성인 기질검사'), 'forward').checked).toBe(true)
  })

  it('저장에 성공했을 때만 스위치가 바뀐다', async () => {
    vi.mocked(ops.saveTest).mockResolvedValue({ tests: [row({ allowForward: false, updatedBy: '김건우' }), ...LIST.tests.slice(1)] })
    render(<SeorapTestsPage />)
    fireEvent.click(switchIn(await rowOf('STS 성인 기질검사'), 'forward'))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: t('tests.do.off') }))
    await waitFor(() => expect(switchIn(screen.getByText('STS 성인 기질검사').closest('tr')!, 'forward').checked).toBe(false))
    expect(ops.saveTest).toHaveBeenCalledWith({ testItemId: 'PSY-STS-ADULT', allowLaunch: true, allowForward: false, recipientLabels: ['연인', '배우자'] })
    expect(await screen.findByText(t('tests.saved', { name: 'STS 성인 기질검사' }))).toBeTruthy()
  })

  it('저장에 실패하면 원래 상태로 두고 "저장하지 못했어요"를 보인다', async () => {
    vi.mocked(ops.saveTest).mockRejectedValue(new ops.SeorapOpsError(502))
    render(<SeorapTestsPage />)
    fireEvent.click(switchIn(await rowOf('STS 성인 기질검사'), 'forward'))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: t('tests.do.off') }))
    expect(await screen.findByText(t('tests.failed'))).toBeTruthy()
    // 확인 창이 닫히는 동안에는 배경이 가려져 있으므로 닫힐 때까지 기다린다
    await waitFor(() => expect(switchIn(screen.getByText('STS 성인 기질검사').closest('tr')!, 'forward').checked).toBe(true))
  })

  it('호칭 고치기: 쉼표로 나눠 저장하고, 12개를 넘으면 저장 버튼이 꺼진다', async () => {
    vi.mocked(ops.saveTest).mockResolvedValue({ tests: [row({ recipientLabels: ['친구', '연인'] }), ...LIST.tests.slice(1)] })
    render(<SeorapTestsPage />)
    fireEvent.click(within(await rowOf('STS 성인 기질검사')).getByRole('button', { name: t('tests.labels.edit') }))
    const dialog = await screen.findByRole('dialog')
    const field = within(dialog).getByLabelText(t('tests.labels.field')) as HTMLInputElement
    expect(field.value).toBe('연인, 배우자')
    fireEvent.change(field, { target: { value: Array.from({ length: 13 }, (_, i) => `호칭${i}`).join(', ') } })
    expect((within(dialog).getByRole('button', { name: t('tests.save') }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(field, { target: { value: ' 친구 , 연인 ,, ' } })
    fireEvent.click(within(dialog).getByRole('button', { name: t('tests.save') }))
    await waitFor(() => expect(ops.saveTest).toHaveBeenCalledWith({ testItemId: 'PSY-STS-ADULT', allowLaunch: true, allowForward: true, recipientLabels: ['친구', '연인'] }))
    expect(await screen.findByText('친구 · 연인')).toBeTruthy()
  })

  it('권한이 없으면 안내만 보인다', async () => {
    vi.mocked(ops.getTests).mockRejectedValue(new ops.SeorapOpsError(403))
    render(<SeorapTestsPage />)
    expect(await screen.findByText(t('terms.forbidden'))).toBeTruthy()
  })
})
