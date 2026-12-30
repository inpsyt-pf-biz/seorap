import { createClient } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EMPTY_CENTER_INPUT } from '@counsel-core/centers.ts'
import { EMPTY_PURCHASE_INPUT } from '@counsel-core/purchases.ts'

// DB 를 부르는 곳(api.ts)만 본다: 부르는 함수와 칸 이름이 SQL 에 있는지, 읽은 줄을 화면이 쓰는 모양으로 바꾸는지.
// 권한과 상태 규칙은 실제 DB 로 도는 counsel/tests 가 본다
type Call = { path: string; query: URLSearchParams; body: Record<string, unknown> | null }
const server = vi.hoisted(() => ({ calls: [] as unknown[], reply: (_path: string): unknown => null }))
vi.mock('../shell/supabaseClient', () => ({
  supabase: createClient('http://127.0.0.1:1', 'test', {
    db: { schema: 'counsel' },
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        const url = new URL(String(input))
        const path = url.pathname.replace('/rest/v1/', '')
        server.calls.push({ path, query: url.searchParams, body: init?.body ? JSON.parse(String(init.body)) : null })
        const reply = server.reply(path)
        return reply instanceof Response ? reply : new Response(JSON.stringify(reply), { status: 200, headers: { 'content-type': 'application/json' } })
      },
    },
  }),
}))
const api = await import('./api')
const calls = server.calls as Call[]
const tables = (rows: Record<string, unknown>) => { server.reply = (path) => rows[path] ?? [] }

beforeEach(() => {
  calls.length = 0
  server.reply = () => null
})

// 마이그레이션을 차례로 읽어 지금 살아 있는 함수의 칸 이름을 모은다. 기본값이 있는 칸은 안 보내도 된다
function sqlFunctions(): Map<string, { all: string[]; required: string[] }> {
  const files = import.meta.glob<string>('../../../supabase/migrations/*.sql', { query: '?raw', import: 'default', eager: true })
  const sql = Object.keys(files).sort().map((k) => files[k]).join('\n').replace(/--.*$/gm, '')
  const found = new Map<string, { all: string[]; required: string[] }>()
  for (const m of sql.matchAll(/create (?:or replace )?function counsel\.(\w+)\s*\(([\s\S]*?)\)\s*returns\b/g)) {
    const params = m[2].split(/,\s*(?=p_)/).map((x) => x.trim()).filter(Boolean)
    const name = (x: string) => x.split(/\s/)[0]
    found.set(m[1], { all: params.map(name).sort(), required: params.filter((x) => !/\sdefault\s/.test(x)).map(name).sort() })
  }
  return found
}

describe('쓰기: 부르는 함수와 칸 이름이 SQL 과 같다', () => {
  const form = { sections: [] } as never
  const plan = { scheduledAt: '2027-01-06T19:00:00+09:00', duration: 90, method: 'offline' as const }
  const writes: [string, () => Promise<unknown>][] = [
    ['my_context', () => api.getMyContext()],
    ['rpc_create_form_template', () => api.createFormTemplate('이름', form)],
    ['rpc_duplicate_form_template', () => api.duplicateFormTemplate('t', '이름')],
    ['rpc_save_form_draft', () => api.saveFormDraft('t', 1, null, form)],
    ['rpc_publish_form_template', () => api.publishFormTemplate('t', 1)],
    ['rpc_set_form_link', () => api.setFormLink({ manage_code: 'A', template_id: 't', purchase_type: 'sponsored', enabled: true, label: '' })],
    ['rpc_update_session', () => api.updateSession('s', 1, 'confirm', plan.scheduledAt, 90, 'offline', '')],
    ['rpc_mark_session_seen', () => api.markSessionSeen('s', 1)],
    ['rpc_set_center_note', () => api.setCenterNote('s', 'c', '말')],
    ['rpc_add_purchase_note', () => api.addPurchaseNote('p', '메모')],
    ['rpc_attach_inbox', () => api.attachInbox('i', 'p')],
    ['rpc_create_from_inbox', () => api.createFromInbox(['i'])],
    ['rpc_dismiss_inbox', () => api.dismissInbox(['i'])],
    ['rpc_save_counselor', () => api.saveCounselor('c', { id: null, version: 1, name: '이름', memo: '', active: true })],
    ['rpc_set_purchase_type', () => api.setPurchaseType('p', 1, 'sponsored')],
    ['rpc_resolve_naver_review', () => api.resolveNaverReview('p')],
    ['rpc_create_purchase', () => api.createPurchase(EMPTY_PURCHASE_INPUT)],
    ['rpc_import_applications', () => api.importApplications('sponsored', [])],
    ['rpc_assign_sessions', () => api.assignSessions(['s'], 'c', '')],
    ['rpc_create_center', () => api.createCenter(EMPTY_CENTER_INPUT)],
    ['rpc_update_center', () => api.updateCenter('c', 1, EMPTY_CENTER_INPUT)],
    ['rpc_center_sessions', () => api.getCenterHome()],
    ['rpc_center_session', () => api.getCenterSession('s')],
    ['rpc_center_update_session', () => api.confirmCenterSession('s', 1, plan.scheduledAt, plan.duration, plan.method)],
    ['rpc_center_update_session', () => api.rescheduleCenterSession('s', 1, plan, '사정')],
    ['rpc_center_update_session', () => api.declineCenterSession('s', 1, '사유')],
    ['rpc_center_missed_call', () => api.logMissedCall('s')],
    ['rpc_center_undo_missed_call', () => api.undoMissedCall('s', 1)],
    ['rpc_save_help_item', () => api.saveHelpItem({ id: null, question: '질문', answer_md: '답', buttons: [], hidden: false })],
    ['rpc_delete_help_item', () => api.deleteHelpItem('h')],
    ['rpc_reorder_help_items', () => api.reorderHelpItems(['h'])],
    ['rpc_save_help_contact', () => api.saveHelpContact('문의')],
  ]
  const sql = sqlFunctions()
  it.each(writes)('%s', async (name, call) => {
    await call()
    expect(calls.map((c) => c.path)).toEqual([`rpc/${name}`])
    const sent = Object.keys(calls[0].body ?? {})
    const { all, required } = sql.get(name)!
    expect(sent.filter((x) => !all.includes(x))).toEqual([])
    expect(required.filter((x) => !sent.includes(x))).toEqual([])
  })

  it('센터가 확정하고 바꾸고 돌려보낼 때 보내는 값', async () => {
    await api.confirmCenterSession('s', 2, plan.scheduledAt, plan.duration, plan.method)
    await api.rescheduleCenterSession('s', 3, plan, '사정')
    await api.declineCenterSession('s', 4, '사유')
    const at = { p_scheduled_at: plan.scheduledAt, p_duration_min: 90, p_method: 'offline' }
    expect(calls.map((c) => c.body)).toEqual([
      { p_session_id: 's', p_version: 2, p_action: 'confirm', ...at, p_reason: null },
      { p_session_id: 's', p_version: 3, p_action: 'reschedule', ...at, p_reason: '사정' },
      { p_session_id: 's', p_version: 4, p_action: 'decline', p_scheduled_at: null, p_duration_min: null, p_method: null, p_reason: '사유' },
    ])
  })

  it('구매 건 등록: 결제일은 한국 시각 0시로, 신청서는 함께 적을 때만 보낸다', async () => {
    await api.createPurchase({ ...EMPTY_PURCHASE_INPUT, paid_on: '2026-12-30', with_application: true })
    await api.createPurchase({ ...EMPTY_PURCHASE_INPUT, paid_on: '', with_application: false })
    expect(calls.map((c) => [c.body!.p_paid_at, c.body!.p_application])).toEqual([['2026-12-30T00:00:00+09:00', EMPTY_PURCHASE_INPUT.application], [null, null]])
  })

  it('DB 가 거부하면 그 까닭을 오류 코드로 돌려준다', async () => {
    server.reply = () => new Response(JSON.stringify({ code: 'P0001', message: 'COUNSEL:VERSION_CONFLICT', details: null, hint: null }), { status: 400, headers: { 'content-type': 'application/json' } })
    await expect(api.setPurchaseType('p', 1, 'sponsored')).rejects.toMatchObject({ code: 'VERSION_CONFLICT' })
    await expect(api.listInbox()).rejects.toMatchObject({ code: 'VERSION_CONFLICT' })
  })
})

describe('읽기: 화면이 쓰는 모양으로 바꾼다', () => {
  const members = [{ user_id: 'u-hq', center_id: 'c-hq' }, { user_id: 'u-maum', center_id: 'c-maum' }]
  const event = (id: number, at: string, actor: string | null) => ({ id, at, actor, kind: 'status_changed', to_center: 'c-maum' })

  it('구매 건 목록: 열어 본 기록의 번호를 꺼내고, 센터가 남긴 기록인지 붙인다', async () => {
    tables({
      center_members: members,
      purchases: [{ id: 'p1', sessions: [
        { id: 's1', session_seen: { event_id: 3 }, session_events: [event(3, '2026-10-03T00:00:00Z', 'u-maum'), event(2, '2026-10-02T00:00:00Z', 'u-hq')] },
        { id: 's2', session_seen: null, session_events: [] },
      ] }],
    })
    const [row] = await api.listPurchases()
    expect(row.sessions.map((s) => [s.id, s.seen, s.events.map((e) => [e.id, e.by_center])])).toEqual([['s1', 3, [[3, true], [2, false]]], ['s2', null, []]])
    expect(calls.find((c) => c.path === 'purchases')!.query.get('order')).toBe('created_at.desc')
  })

  it('구매 건 상세: 회차들의 기록을 최근 것부터 모으고, 기록과 메모를 남긴 사람의 이름을 읽는다', async () => {
    tables({
      center_members: members,
      purchases: { version: 1 }, applications: null,
      application_answers: [{ template_id: 't', template_version: 2, extra: [], availability: null, form_templates: { name: '커플상담' } }],
      sessions: [
        { id: 's1', seq: 1, session_seen: null, session_events: [event(1, '2026-10-01T00:00:00Z', 'u-hq'), event(4, '2026-10-02T00:00:00Z', null)] },
        { id: 's2', seq: 2, session_seen: { event_id: 5 }, session_events: [event(5, '2026-10-02T00:00:00Z', 'u-maum')] },
      ],
      purchase_notes: [{ id: 1, body: '메모', author: 'u-hq', created_at: '2026-10-01T00:00:00Z' }],
      profiles: [{ user_id: 'u-hq', display_name: '김관리' }, { user_id: 'u-maum', display_name: '마음숲' }],
    })
    const d = await api.getPurchaseDetail('p1')
    expect(d.events.map((e) => [e.id, e.by_center])).toEqual([[5, true], [4, false], [1, false]])
    expect(d.sessions).toEqual([{ id: 's1', seq: 1, seen: null }, { id: 's2', seq: 2, seen: 5 }])
    expect(d.answers).toMatchObject({ template_name: '커플상담', template_version: 2 })
    expect(d.names).toEqual({ 'u-hq': '김관리', 'u-maum': '마음숲' })
    expect(calls.find((c) => c.path === 'profiles')!.query.get('user_id')).toBe('in.(u-maum,u-hq)')
  })

  it('센터: 본사는 빼고 상담 건수를 붙인다. 없는 센터는 찾을 수 없다고 알린다', async () => {
    tables({ centers: [{ id: 'c1', name: '마음숲' }], center_stats: [{ center_id: 'c1', assigned_count: 3, completed_count: 1, open_count: 2 }] })
    expect(await api.listCenters()).toEqual([{ id: 'c1', name: '마음숲', assigned_count: 3, completed_count: 1, open_count: 2 }])
    expect(calls.find((c) => c.path === 'centers')!.query.get('is_headquarters')).toBe('eq.false')
    tables({})
    await expect(api.getCenter('c-hq')).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('대기함: 기다리는 건수, 상품주문번호로 찾을 때는 신청서가 없는 건만', async () => {
    server.reply = () => new Response(null, { status: 200, headers: { 'content-range': '0-1/2' } })
    expect(await api.countInbox()).toBe(2)
    tables({ naver_product_orders: [{ purchase_id: 'p1', purchases: { applications: { purchase_id: 'p1' } } }, { purchase_id: 'p2', purchases: { applications: null } }] })
    expect(await api.findPurchaseByOrderId('2026-10 01')).toBe('p2')
    expect(calls.at(-1)!.query.get('naver_product_order_id')).toBe('eq.20261001')
    tables({})
    expect(await api.findPurchaseByOrderId('1')).toBeNull()
  })
})
