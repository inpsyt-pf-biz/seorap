import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { getMyContext } from '../lib/api'
import { SessionContext, signInProblem, type SessionState, type SessionValue } from './session'
import { supabase } from './supabaseClient'

export default function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ status: 'loading' })
  const leaving = useRef(false)

  const load = useCallback(async (signedIn: boolean) => {
    if (!signedIn) {
      setState({ status: 'signedOut', byUser: leaving.current })
      leaving.current = false
      return
    }
    try {
      setState({ status: 'ready', ctx: await getMyContext() })
    } catch {
      setState({ status: 'error' })
    }
  }, [])

  useEffect(() => {
    // 콜백 안에서 바로 Supabase 를 다시 부르면 잠금이 걸릴 수 있어 한 박자 미룬다
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION' || event === 'SIGNED_OUT') setTimeout(() => { void load(!!session) }, 0)
    })
    return () => data.subscription.unsubscribe()
  }, [load])

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) return signInProblem(error.status)
    setState({ status: 'loading' })
    await load(true)
    return null
  }, [load])

  const signOut = useCallback(async () => {
    // 이 기기만 로그아웃한다. 센터는 한 계정을 PC와 휴대폰에서 함께 쓴다
    leaving.current = true
    const { error } = await supabase.auth.signOut({ scope: 'local' })
    if (error) leaving.current = false
  }, [])

  const value = useMemo<SessionValue>(() => ({ state, signIn, signOut }), [state, signIn, signOut])
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}
