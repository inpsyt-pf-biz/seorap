import type { OpsMarkResponse, OpsStateResponse, OpsSwitchKey } from '@seorap-core/apiTypes.ts'
import { supabase } from '../shell/supabaseClient'

// 서랍 운영(퇴로) 화면이 서랍 서버를 부르는 통로 (11-11).
// 스위치와 비상 발송 목록은 서랍 DB 에 있다. 로그인 토큰을 X-Counsel-Token 으로 실어 보내면
// 서랍 서버가 상담 어드민에 토큰의 주인을 물어 본사 관리자일 때만 연다.
// 주소: 개발 서버는 vite.config 의 /seorap-api 프록시(로컬 서랍 함수), 배포할 때는 같은 경로를 서랍 함수로 넘기는 규칙을 둔다
const BASE = import.meta.env.VITE_SEORAP_API ?? '/seorap-api'

export class SeorapOpsError extends Error {
  status: number
  constructor(status: number) {
    super(`seorap ops ${status}`)
    this.status = status
  }
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new SeorapOpsError(401)
  let res: Response
  try {
    res = await fetch(`${BASE}/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'X-Counsel-Token': token, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new SeorapOpsError(0)
  }
  if (!res.ok) throw new SeorapOpsError(res.status)
  return await res.json() as T
}

export const getOpsState = () => call<OpsStateResponse>('ops/state')
export const setOpsSwitch = (key: OpsSwitchKey, on: boolean) => call<OpsStateResponse>('ops/switch', { key, on })
export const markEmergencySent = (orderIds: string[]) => call<OpsMarkResponse>('ops/emergency/mark', { orderIds })
