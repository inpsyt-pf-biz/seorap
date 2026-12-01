import type { OpsEmergencyRow, OpsMarkResponse, OpsStateResponse, OpsSwitchKey } from '../../_shared/core/apiTypes.ts'
import { counsel } from '../lib/counsel.ts'
import { db, must } from '../lib/db.ts'
import { logEvent } from '../lib/events.ts'
import { ApiError, json, readJson } from '../lib/http.ts'
import { clearSettingsCache, getSettings } from '../lib/settings.ts'

// 서랍 운영(퇴로) 화면의 서버 쪽 (11-11, core/ops.ts). 상담 어드민의 "서랍 운영" 메뉴가 부른다.
// 지키는 것:
// - 상담 어드민 로그인 토큰(X-Counsel-Token)의 주인이 본사 관리자(능력 seorap.ops)일 때만 연다. 그 밖에는 모두 FORBIDDEN
// - 목록에 고객 이름·번호를 넣지 않는다 (주문번호로 인싸이트 어드민에서 찾는다)
// - 스위치를 바꾸거나 비상 발송함 표시를 하면 누가 했는지 남긴다

const SWITCHES: OpsSwitchKey[] = ['link_send_paused', 'maintenance_mode']
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MARK_MAX = 200

// can: 필요한 능력. 서랍 약관 처리(handlers/terms.ts)도 같은 확인을 쓴다
export async function requireStaff(req: Request, can: 'canOps' | 'canTerms' | 'canTests'): Promise<{ userId: string; name: string }> {
  const token = req.headers.get('x-counsel-token')
  if (!token) throw new ApiError('FORBIDDEN')
  const staff = await counsel(await getSettings()).staff(token)
  if (!staff?.[can]) throw new ApiError('FORBIDDEN')
  return { userId: staff.userId, name: staff.name }
}
const requireOps = (req: Request) => requireStaff(req, 'canOps')

type ListRow = {
  order_id: string; external_order_id: string; product_order_ids: string[]; product_names: string[]; quantity: number
  paid_at: string; state: 'unsent' | 'unopened'; is_test: boolean
}

async function state(): Promise<OpsStateResponse> {
  // 스위치는 캐시를 거치지 않고 표에서 바로 읽는다 (방금 바꾼 값과 누가 바꿨는지를 보여 준다)
  const rows = must(
    await db().from('settings').select('key, value, updated_by, updated_at').in('key', SWITCHES),
    'ops switches read',
  ) as { key: OpsSwitchKey; value: unknown; updated_by: string | null; updated_at: string }[]
  const of = (key: OpsSwitchKey) => {
    const r = rows.find((x) => x.key === key)
    return { on: r?.value === true, updatedBy: r?.updated_by ?? null, updatedAt: r?.updated_at ?? null }
  }
  const list = must(await db().rpc('ops_emergency_list'), 'ops emergency list') as ListRow[]
  const emergency: OpsEmergencyRow[] = list.map((r) => ({
    orderId: r.order_id, orderNo: r.external_order_id, productOrderNos: r.product_order_ids, productNames: r.product_names,
    quantity: r.quantity, paidAt: r.paid_at, state: r.state, isTest: r.is_test,
  }))
  return { linkSendPaused: of('link_send_paused'), maintenanceMode: of('maintenance_mode'), emergency }
}

export async function opsState(req: Request): Promise<Response> {
  await requireOps(req)
  return json(200, await state())
}

export async function opsSwitch(req: Request): Promise<Response> {
  const who = await requireOps(req)
  const { key, on } = await readJson<{ key: unknown; on: unknown }>(req)
  if (typeof key !== 'string' || !SWITCHES.includes(key as OpsSwitchKey)) throw new ApiError('VALIDATION', { field: 'key' })
  if (typeof on !== 'boolean') throw new ApiError('VALIDATION', { field: 'on' })
  must(
    await db().from('settings').upsert({ key, value: on, updated_by: who.name || who.userId, updated_at: new Date().toISOString() }),
    'ops switch write',
  )
  clearSettingsCache()
  await logEvent('ops_switch', { props: { key, on, by: who.userId } })
  return json(200, await state())
}

export async function opsEmergencyMark(req: Request): Promise<Response> {
  const who = await requireOps(req)
  const { orderIds } = await readJson<{ orderIds: unknown }>(req)
  if (!Array.isArray(orderIds) || orderIds.length < 1 || orderIds.length > MARK_MAX || !orderIds.every((x) => typeof x === 'string' && UUID_RE.test(x))) {
    throw new ApiError('VALIDATION', { field: 'orderIds' })
  }
  const marked = must(await db().rpc('ops_mark_emergency_sent', { p_order_ids: orderIds, p_by: who.name || who.userId }), 'ops emergency mark') as number
  await logEvent('ops_emergency_marked', { props: { count: marked, by: who.userId } })
  const body: OpsMarkResponse = { marked, ...(await state()) }
  return json(200, body)
}
