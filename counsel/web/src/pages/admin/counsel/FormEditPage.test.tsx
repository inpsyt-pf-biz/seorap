import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WISH_AVAILABILITY, type FormField } from '@seorap-core/counselForm.ts'
import { t as seorapT } from '@seorap-core/copy.ko.ts'
import { t } from '@counsel-core/copy.ko.ts'
import { getFormTemplate } from '../../../lib/api'
import { SessionContext, type SessionState } from '../../../shell/session'
import FormEditPage from './FormEditPage'

vi.mock('../../../lib/api', () => ({
  getFormTemplate: vi.fn(), listCenters: vi.fn(async () => []), duplicateFormTemplate: vi.fn(), publishFormTemplate: vi.fn(), saveFormDraft: vi.fn(),
}))
vi.mock('../../../lib/supabase', () => ({ supabase: {} }))

const WHEN: FormField = { id: 'when', type: 'availability', label: '가능한 시간', required: true, mapsTo: 'preferred_schedule', availability: WISH_AVAILABILITY }
const ready = {
  status: 'ready',
  ctx: { user_id: 'u', display_name: '시험', caps: ['form.manage'], membership: { center_id: 'c', center_name: '인싸이트', is_headquarters: true, role: 'hq_manager' } },
} as unknown as SessionState
async function open(field: FormField) {
  vi.mocked(getFormTemplate).mockResolvedValue({ id: 'f', name: '신청서', draft: { intro: '', fields: [field] }, published_version: null, version: 1 })
  render(
    <SessionContext value={{ state: ready, signIn: async () => true, signOut: async () => {} }}>
      <MemoryRouter initialEntries={['/f']}><Routes><Route path="/:id" element={<FormEditPage />} /></Routes></MemoryRouter>
    </SessionContext>,
  )
  await screen.findByText(t('forms.edit.avail.title'))
}
// 편집 칸의 배지와 미리보기의 버튼은 이름이 같을 수 있다. 미리보기가 뒤에 있다
const click = async (name: string) => fireEvent.click((await screen.findAllByRole('button', { name })).at(-1)!)

beforeEach(() => { vi.useFakeTimers({ now: new Date('2026-12-29T10:00:00+09:00'), shouldAdvanceTime: true, toFake: ['Date'] }) })
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.useRealTimers() })

describe('신청서 편집: 가능 시간대', () => {
  it('센터 시간표에 칠할 수 없는 배지와, 희망 일정에 연결되지 않은 문항을 알린다', async () => {
    await open(WHEN)
    expect(screen.queryByText(/칠할 수 없는 배지/)).toBeNull()
    expect(screen.queryByText(t('forms.edit.avail.unlinked'))).toBeNull()
    cleanup()
    await open({ ...WHEN, mapsTo: undefined, availability: { ...WISH_AVAILABILITY, days: [{ id: 'd1', label: '월~금' }, { id: 'd2', label: '격주 토요일' }], slots: [{ id: 's1', label: '낮', hours: '1~5시' }] } })
    expect(screen.getByText(/칠할 수 없는 배지가 있어요: 격주 토요일, 낮 1~5시\./)).toBeTruthy()
    expect(screen.getByText(t('forms.edit.avail.unlinked'))).toBeTruthy()
  })

  it('미리보기에서 희망일을 고른 뒤 그 질문을 꺼도, 미리보기를 끝까지 넘길 수 있다', async () => {
    await open(WHEN)
    await click(t('forms.edit.previewPage'))
    await click('12월 31일(목)')
    fireEvent.click(screen.getByLabelText(t('forms.edit.avail.askWish')))
    await click(t('forms.edit.previewSteps'))
    await click(seorapT('steps.begin'))
    await click('대면')
    await click('평일 저녁 상담 가능')
    await click(seorapT('steps.next'))
    await waitFor(() => expect(screen.queryByText(seorapT('form.error.format'))).toBeNull())
    await click('평일 저녁')
    expect(await screen.findByText(seorapT('steps.review.title'))).toBeTruthy()
  })
})
