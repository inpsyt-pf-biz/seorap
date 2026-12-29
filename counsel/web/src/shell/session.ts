import { createContext, useContext } from 'react'
import type { CopyKey } from '@counsel-core/copy.ko.ts'

export type Membership = { center_id: string; center_name: string; is_headquarters: boolean; role: string }
export type MyContext = { user_id: string; display_name: string | null; membership: Membership | null; caps: string[] }

export type SessionState =
  | { status: 'loading' }
  // byUser: 로그아웃을 눌러 나갔다. 다음에 들어오는 사람은 보던 주소가 아니라 첫 화면에서 시작한다
  | { status: 'signedOut'; byUser?: boolean }
  | { status: 'error' }
  | { status: 'ready'; ctx: MyContext }

export type SessionValue = {
  state: SessionState
  // 들어가지 못했으면 그 까닭의 문구, 들어갔으면 null
  signIn: (email: string, password: string) => Promise<CopyKey | null>
  signOut: () => Promise<void>
}

// 로그인이 거절된 것(4xx)과 서버에 닿지 못한 것을 가른다. 연결이 끊기면 supabase-js 는 상태 번호 0 을 준다
export function signInProblem(status: number | undefined): CopyKey {
  if (status === 429) return 'auth.tooMany'
  return status && status >= 400 && status < 500 ? 'auth.failed' : 'auth.offline'
}

export const SessionContext = createContext<SessionValue | null>(null)

export function useSession(): SessionValue {
  const v = useContext(SessionContext)
  if (!v) throw new Error('SessionProvider 가 없다')
  return v
}

// 메뉴·버튼을 보일지 정할 때만 쓴다. 실제 허용 여부는 DB 함수가 다시 판정한다.
export function hasCap(state: SessionState, cap: string): boolean {
  return state.status === 'ready' && state.ctx.caps.includes(cap)
}

// 센터 공용 계정(예약을 확정할 수 있는 센터 소속)
export function isCenter(state: SessionState): boolean {
  return hasCap(state, 'session.book')
}

export function isHq(state: SessionState): boolean {
  return state.status === 'ready' && state.ctx.membership?.is_headquarters === true
}
