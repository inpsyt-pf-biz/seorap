import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SettingsPage from './SettingsPage'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const GENERIC = '잠시 문제가 생겼어요. 잠시 후 다시 시도해 주세요'

function open() {
  render(
    <MemoryRouter initialEntries={['/box/settings']}>
      <Routes>
        <Route path="/" element={<div>첫 화면</div>} />
        <Route path="/box" element={<div>서랍 화면</div>} />
        <Route path="/box/settings" element={<SettingsPage />} />
        <Route path="/box/settings/pin" element={<div>비밀번호 화면</div>} />
        <Route path="/help" element={<div>도움말 화면</div>} />
      </Routes>
    </MemoryRouter>,
  )
}

// 설정 (10-30 검수): 비밀번호 바꾸기, 로그아웃. 닉네임은 폐기, 나의 종합 보고서는 추후 오픈이라 아직 보이지 않는다
describe('SettingsPage', () => {
  it('비밀번호 바꾸기로 간다', async () => {
    open()
    await userEvent.click(screen.getByRole('button', { name: /비밀번호 바꾸기/ }))
    expect(await screen.findByText('비밀번호 화면')).toBeTruthy()
  })
  // 11-11: 보관 기간이 "삭제를 요청하실 때까지"라 요청할 길을 둔다. 출시 때는 문의로 받는다
  it('서랍 삭제 요청은 문의처가 있는 도움말로 간다', async () => {
    open()
    await userEvent.click(screen.getByRole('button', { name: /서랍 삭제 요청/ }))
    expect(await screen.findByText('도움말 화면')).toBeTruthy()
  })
  it('닉네임 설정과 종합 보고서는 없다', () => {
    open()
    expect(screen.queryByText(/닉네임/)).toBeNull()
    expect(screen.queryByText(/종합 보고서/)).toBeNull()
  })
  it('[메인으로]는 서랍으로 간다', async () => {
    open()
    await userEvent.click(screen.getByRole('button', { name: '메인으로' }))
    expect(await screen.findByText('서랍 화면')).toBeTruthy()
  })
  it('로그아웃하면 첫 화면으로 간다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(200, { ok: true })))
    open()
    await userEvent.click(screen.getByRole('button', { name: '로그아웃' }))
    expect(await screen.findByText('첫 화면')).toBeTruthy()
  })
  it('로그아웃이 실패하면 첫 화면으로 가지 않고 오류를 알린다 (함께 쓰는 휴대폰에서 서랍이 열린 채 남지 않게)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(502, { error: { code: 'UPSTREAM_FAILED' } })))
    open()
    await userEvent.click(screen.getByRole('button', { name: '로그아웃' }))
    expect(await screen.findByText(GENERIC)).toBeTruthy()
    expect(screen.queryByText('첫 화면')).toBeNull()
  })
})
