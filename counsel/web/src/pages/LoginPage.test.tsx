import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import SessionProvider from '../shell/SessionProvider'
import { supabase } from '../shell/supabaseClient'
import LoginPage from './LoginPage'

vi.mock('../lib/api', () => ({ getMyContext: vi.fn() }))
vi.mock('../shell/supabaseClient', () => ({
  supabase: { auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), signInWithPassword: vi.fn(), signOut: vi.fn() } },
}))
afterEach(cleanup)

describe('로그인하지 못한 까닭', () => {
  it.each([
    ['비밀번호가 틀리면', 400, '이메일 또는 비밀번호가 맞지 않아요'],
    ['연결이 끊기면', 0, '연결이 되지 않아 로그인하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요'],
    ['서버가 답하지 못하면', 503, '연결이 되지 않아 로그인하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요'],
    ['너무 여러 번 시도하면', 429, '로그인을 여러 번 시도해서 잠시 막혔어요. 몇 분 뒤에 다시 시도해 주세요'],
  ])('%s 그에 맞게 알린다', async (_, status, message) => {
    vi.mocked(supabase.auth.signInWithPassword).mockResolvedValue({ data: { user: null, session: null }, error: { status } } as never)
    render(<SessionProvider><MemoryRouter><LoginPage /></MemoryRouter></SessionProvider>)
    fireEvent.change(screen.getByLabelText(/이메일/), { target: { value: 'a@example.test' } })
    fireEvent.change(screen.getByLabelText(/비밀번호/), { target: { value: 'x' } })
    fireEvent.click(screen.getByRole('button', { name: '로그인' }))
    expect((await screen.findByRole('alert')).textContent).toBe(message)
  })
})
