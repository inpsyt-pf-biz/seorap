// 센터 공용 계정이 자기 센터 건만, 정해진 칸만 보고 바꾸는지 DB 수준에서 확인한다. 화면을 거치지 않는 직접 호출도 같은 결과여야 한다.
// 시험이 만든 구매 건은 구매 시 메모가 '[시험3]'이고, 끝나면 지운다(시연 시드는 건드리지 않는다).
import { assert, assertEquals } from '@std/assert'
import { createClient } from '@supabase/supabase-js'
import postgres from 'postgres'
import { requestBlock } from '../core/purchases.ts'
import { CENTER_SEES, CENTER_SEES_LATER, requestState, type RequestEvent, type RequestSession } from '../core/request.ts'
import { SESSION_EVENT_COLUMNS } from '../core/sessions.ts'
import { localEnv, localStatus, SEED_ACCOUNTS } from '../scripts/local.ts'

const status = await localStatus()
const { password } = await localEnv()
const opts = { db: { schema: 'counsel' }, auth: { persistSession: false, autoRefreshToken: false } }
type Key = (typeof SEED_ACCOUNTS)[number]['key']
const account = (key: Key) => SEED_ACCOUNTS.find((a) => a.key === key)!

async function as(key: Key) {
  const c = createClient(status.apiUrl, status.publishableKey, opts)
  const { error } = await c.auth.signInWithPassword({ email: account(key).email, password })
  if (error) throw error
  return c
}

const anon = createClient(status.apiUrl, status.publishableKey, opts)
const [admin, manager, nobody, one, two] = await Promise.all((['admin', 'manager', 'nobody', 'center1', 'center2'] as const).map(as))
const sql = postgres(status.dbUrl, { max: 1, onnotice: () => {} })
const MARK = '[시험3]'

async function cleanup() {
  await sql.begin(async (tx) => {
    await tx`set local session_replication_role = replica`
    await tx`create temp table gone on commit drop as select id from counsel.purchases where purchase_memo = ${MARK}`
    await tx`create temp table gone_sessions on commit drop as select id from counsel.sessions where purchase_id in (select id from gone)`
    await tx`delete from counsel.center_access_log where session_ids && (select coalesce(array_agg(id), '{}') from gone_sessions)`
    await tx`delete from counsel.session_seen where session_id in (select id from gone_sessions)`
    await tx`delete from counsel.session_events where session_id in (select id from gone_sessions)`
    for (const table of ['sessions', 'purchase_tests', 'purchase_notes', 'application_answers', 'application_sensitive', 'application_marketing', 'applications']) {
      await tx`delete from ${tx('counsel.' + table)} where purchase_id in (select id from gone)`
    }
    await tx`delete from counsel.purchases where id in (select id from gone)`
  })
}

// 신청서의 모든 칸을 서로 다른 글로 채워, 어느 칸이 새는지 글자로 찾을 수 있게 한다
const APP = {
  submitted_at: '2026-12-21T21:14:00+09:00', client_name: '시험고객', client_phone: '010-0000-7301', client_birth: '1994-03-11', residence: '비밀거주지', school: '비밀학교',
  guardian_name: '시험보호자', guardian_phone: '010-0000-7302', test_name: '시험검사', counsel_field: '비밀주제', reason: '비밀이유', preferred_schedule: '평일 저녁',
  preferred_method: '대면', counseling_experience: '비밀경험', expectation: '비밀기대', request_note: '비밀요청', consent_third_party: true, refund_policy_checked: true,
  medication_diagnosis: '비밀약물', result_file_url: 'https://example.com/secret-result', referral_source: '비밀유입',
}
async function create(application: Record<string, unknown> | null = APP) {
  const r = await manager.rpc('rpc_create_purchase', {
    p_purchase_type: 'test_main', p_naver_product_order_id: null, p_product_name: '시험상품', p_test_option: '비밀검사옵션', p_counsel_option: '비밀상담옵션', p_paid_at: null,
    p_purchase_memo: MARK, p_admin_memo: '비밀본사메모', p_application: application,
  })
  if (r.error) throw new Error(r.error.message)
  const [s] = await sql<{ id: string; purchase_id: string }[]>`select id, purchase_id from counsel.sessions where purchase_id = ${r.data as string}`
  return s
}
const assign = (who: typeof admin, ids: string[], center: string, note = '') => who.rpc('rpc_assign_sessions', { p_session_ids: ids, p_center_id: center, p_note: note })
const versionOf = async (id: string) => (await sql<{ version: number }[]>`select version from counsel.sessions where id = ${id}`)[0].version
async function hqUpdate(id: string, action: string, at: string | null = null, reason = '') {
  const r = await manager.rpc('rpc_update_session', { p_session_id: id, p_version: await versionOf(id), p_action: action, p_scheduled_at: at, p_duration_min: at ? 90 : null, p_method: at ? 'offline' : null, p_reason: reason })
  assertEquals(r.error, null)
}
const book = async (who: typeof admin, id: string, over: Record<string, unknown> = {}) =>
  who.rpc('rpc_center_update_session', { p_session_id: id, p_version: await versionOf(id), p_action: 'confirm', p_scheduled_at: slot(3), p_duration_min: 90, p_method: 'offline', p_reason: null, ...over })
// 며칠 뒤 오후 7시(한국 시각)
const slot = (days: number, time = '19:00') => {
  const day = new Date(Date.now() + 9 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10)
  return `${day}T${time}:00+09:00`
}
const list = async (who: typeof admin) => {
  const r = await who.rpc('rpc_center_sessions')
  assertEquals(r.error, null)
  return r.data as { center: Record<string, unknown>; hq_phone: string | null; sessions: (Record<string, unknown> & { id: string })[] }
}
const seen = async (who: typeof admin, id: string) => (await list(who)).sessions.find((s) => s.id === id)
const detail = (who: typeof admin, id: string) => who.rpc('rpc_center_session', { p_session_id: id })
const missed = (who: typeof admin, id: string) => who.rpc('rpc_center_missed_call', { p_session_id: id })
const undo = (who: typeof admin, id: string, event: number) => who.rpc('rpc_center_undo_missed_call', { p_session_id: id, p_event_id: event })
const decline = (who: typeof admin, id: string, reason: string | null) => book(who, id, { p_action: 'decline', p_scheduled_at: null, p_duration_min: null, p_method: null, p_reason: reason })
const keys = (o: unknown) => Object.keys(o as Record<string, unknown>).sort()
const code = (r: { error: { message: string } | null }) => r.error?.message

const LIST_BASE = ['client_name', 'duration_min', 'id', 'method', 'scheduled_at', 'seq', 'seq_count', 'status']
const LIST_REQUESTED = [...LIST_BASE, 'client_phone', 'first_contact', 'guardian_name', 'guardian_phone', 'missed_at', 'missed_calls', 'note', 'preferred_method', 'preferred_schedule', 'product_name', 'submitted_at'].sort()
const LIST_CONFIRMED = [...LIST_BASE, 'tests_left', 'tests_total'].sort()
const DETAIL_CANCELLED = [...LIST_BASE, 'version'].sort()
const ONLY_REQUESTED = ['first_contact', 'missed_at', 'missed_calls']
const DETAIL_COMMON = [...LIST_REQUESTED.filter((k) => !ONLY_REQUESTED.includes(k)), 'client_birth', 'events', 'tests_locked', 'tests_pending', 'version']
const DETAIL_REQUESTED = [...DETAIL_COMMON, 'availability', ...ONLY_REQUESTED].sort()
const DETAIL_COMPLETED = [...DETAIL_COMMON, 'counsel_field', 'expectation', 'reason', 'tests', 'together'].sort()
const DETAIL_CONFIRMED = [...DETAIL_COMPLETED, 'availability'].sort()
// 고객이 적은 내용이 아닌 칸: 회차와 진행 상황, 상품
const PROGRESS = ['duration_min', 'events', 'id', 'method', 'note', 'product_name', 'scheduled_at', 'seq', 'seq_count', 'status', 'submitted_at', 'tests_locked', 'tests_pending', 'version', ...ONLY_REQUESTED]

Deno.test('요청 창에 적은 센터에 보이는 내용이 실제로 보내는 칸과 같다', () => {
  const columns = (list: typeof CENTER_SEES) => [...new Set(list.flatMap((r) => r.columns))].sort()
  const personal = (all: string[]) => all.filter((k) => !PROGRESS.includes(k)).sort()
  assertEquals(columns(CENTER_SEES), personal(DETAIL_REQUESTED))
  assertEquals(columns([...CENTER_SEES, ...CENTER_SEES_LATER]), personal(DETAIL_CONFIRMED))
})

Deno.test({
  name: 'counsel 센터 공용 계정',
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async (t) => {
    await cleanup()
    const centers = await sql<{ id: string; name: string }[]>`select id, name from counsel.centers`
    const idOf = (key: Key) => centers.find((c) => c.name === account(key).center)!.id
    const [A, B] = [idOf('center1'), idOf('center2')]
    try {
      await t.step('센터 맥락: 자기 센터 소속과 예약 확정 능력 하나만 있다', async () => {
        const ctx = (await one.rpc('my_context')).data
        assertEquals([ctx.membership.center_id, ctx.membership.is_headquarters, ctx.membership.role], [A, false, 'center_scheduler'])
        assertEquals(ctx.caps, ['session.book'])
      })

      await t.step('표를 바로 읽으면 자기 이름표와 소속 한 줄 말고는 아무것도 나오지 않는다', async () => {
        const s = await create()
        await assign(manager, [s.id], A)
        const tables = await sql<{ name: string }[]>`select table_name as name from information_schema.tables where table_schema = 'counsel' order by 1`
        assert(tables.length > 20)
        for (const { name } of tables) {
          const r = await one.from(name).select('*')
          if (name === 'profiles' || name === 'center_members') assertEquals(r.data?.length, 1, name)
          else assertEquals(r.error ? r.error.code : r.data, r.error ? '42501' : [], name)
        }
        // 읽을 수 있는 표에도 쓸 수는 없다
        assertEquals((await one.from('center_members').update({ center_id: B }).eq('center_id', A)).error?.code, '42501')
        assertEquals((await one.from('sessions').update({ status: 'confirmed' }).eq('id', s.id)).error?.code, '42501')
      })

      await t.step('본사 함수는 센터 계정으로 부를 수 없다', async () => {
        const s = await create()
        await assign(manager, [s.id], A)
        assertEquals(code(await assign(one, [s.id], B)), 'COUNSEL:FORBIDDEN')
        const bad = await one.rpc('rpc_update_session', { p_session_id: s.id, p_version: await versionOf(s.id), p_action: 'confirm', p_scheduled_at: slot(3), p_duration_min: 90, p_method: 'offline', p_reason: '' })
        assertEquals(code(bad), 'COUNSEL:FORBIDDEN')
        assertEquals(code(await one.rpc('rpc_add_purchase_note', { p_purchase_id: s.purchase_id, p_body: 'x' })), 'COUNSEL:FORBIDDEN')
        // 로그인한 사람이 부를 수 있는 함수는 모두 능력을 확인하거나 센터 전용이다
        const open = await sql<{ name: string; body: string }[]>`
          select p.proname as name, pg_get_functiondef(p.oid) as body from pg_proc p
          where p.pronamespace = 'counsel'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute')`
        assert(open.length > 10)
        for (const f of open) assert(f.name === 'my_context' || /has_cap\(|_require_/.test(f.body), f.name)
      })

      await t.step('센터 함수는 센터 계정만 부른다: 본사·소속 없음은 거부, 로그인하지 않으면 실행 권한이 없다', async () => {
        const id = crypto.randomUUID()
        for (const who of [admin, manager, nobody]) {
          assertEquals(code(await who.rpc('rpc_center_sessions')), 'COUNSEL:FORBIDDEN')
          assertEquals(code(await detail(who, id)), 'COUNSEL:FORBIDDEN')
          assertEquals(code(await who.rpc('rpc_center_update_session', { p_session_id: id, p_version: 1, p_action: 'confirm', p_scheduled_at: slot(3), p_duration_min: 90, p_method: 'offline', p_reason: null })), 'COUNSEL:FORBIDDEN')
          assertEquals([code(await missed(who, id)), code(await undo(who, id, 1))], ['COUNSEL:FORBIDDEN', 'COUNSEL:FORBIDDEN'])
        }
        assertEquals((await anon.rpc('rpc_center_sessions')).error?.code, '42501')
        assertEquals((await detail(anon, id)).error?.code, '42501')
        assertEquals([(await missed(anon, id)).error?.code, (await undo(anon, id, 1)).error?.code], ['42501', '42501'])
        assertEquals((await anon.rpc('rpc_center_update_session', { p_session_id: id, p_version: 1, p_action: 'confirm', p_scheduled_at: slot(3), p_duration_min: 90, p_method: 'offline', p_reason: null })).error?.code, '42501')
      })

      await t.step('요청할 수 없는 회차: 신청서·동의·전화번호가 없으면 배정하지 않고 이유를 돌려준다. 화면 규칙과 같다', async () => {
        const cases = [
          { app: null, reason: 'no_application' },
          { app: { ...APP, consent_third_party: false }, reason: 'no_consent' },
          { app: { ...APP, client_phone: '', guardian_phone: ' ' }, reason: 'no_phone' },
        ]
        for (const { app, reason } of cases) {
          const s = await create(app)
          assertEquals((await assign(manager, [s.id], A)).data, { assigned: 0, skipped: 0, blocked: [{ session_id: s.id, reason }] })
          assertEquals(requestBlock(app as Parameters<typeof requestBlock>[0]), reason)
          assertEquals((await sql`select status, center_id from counsel.sessions where id = ${s.id}`)[0], { status: 'unassigned', center_id: null })
          assertEquals(await seen(one, s.id), undefined)
        }
        // 보호자 번호만 있어도 전화할 수 있다
        const s = await create({ ...APP, client_phone: '' })
        assertEquals((await assign(manager, [s.id, crypto.randomUUID()], A)).data, { assigned: 1, skipped: 1, blocked: [] })
      })

      await t.step('예약 요청: 받은 센터의 목록과 상세에만 나오고, 확정 전에는 신청 이유·주제의 칸 이름도 없다', async () => {
        const s = await create()
        assertEquals(await seen(one, s.id), undefined)
        await assign(manager, [s.id], A, '희망하신 날에 맞춰 주세요')
        const row = await seen(one, s.id)
        assertEquals(keys(row), LIST_REQUESTED)
        assertEquals([row!.client_name, row!.client_phone, row!.guardian_phone, row!.note, row!.product_name, row!.seq_count], ['시험고객', '010-0000-7301', '010-0000-7302', '희망하신 날에 맞춰 주세요', '시험상품', 1])
        const d = await detail(one, s.id)
        assertEquals(keys(d.data), DETAIL_REQUESTED)
        assertEquals(d.data.events.map((e: { kind: string; by_center: boolean }) => [e.kind, e.by_center]), [['assigned', false]])
        assertEquals(keys(d.data.events[0]), ['at', 'by_center', 'id', 'kind', 'to_duration_min', 'to_method', 'to_scheduled_at', 'to_status'])
        assert(!JSON.stringify([row, d.data]).includes('비밀') && !JSON.stringify([row, d.data]).includes('secret'))
        // 다른 센터에는 없는 건과 똑같이 보인다
        assertEquals(await seen(two, s.id), undefined)
        const [other, none] = [await detail(two, s.id), await detail(two, crypto.randomUUID())]
        assertEquals([other.error, other.data], [none.error, none.data])
        assertEquals(code(other), 'COUNSEL:NOT_FOUND')
        assertEquals(code(await book(two, s.id)), 'COUNSEL:NOT_FOUND')
      })

      await t.step('자기 센터 정보와 인싸이트 대표 전화만 함께 온다', async () => {
        const r = await list(one)
        assertEquals(keys(r), ['center', 'hq_phone', 'sessions'])
        assertEquals(keys(r.center), ['address', 'name', 'operating_hours', 'phone'])
        assertEquals([r.center.name, r.hq_phone], [account('center1').name, '02-0000-0100'])
      })

      await t.step('예약 확정: 방식·일시·길이를 꼭 받고, 지난 시각·1년 뒤·30분 단위가 아닌 시각·자정을 넘기는 길이와 다른 일은 거부한다', async () => {
        const s = await create()
        await assign(manager, [s.id], A)
        const bad = [
          { p_method: null }, { p_scheduled_at: null }, { p_duration_min: null }, { p_duration_min: 45 }, { p_duration_min: 510 }, { p_scheduled_at: slot(3, '23:00') }, { p_method: 'phone' }, { p_scheduled_at: slot(-1) }, { p_scheduled_at: slot(400) }, { p_scheduled_at: 'infinity' },
          { p_scheduled_at: slot(3, '19:15') }, { p_scheduled_at: slot(3, '19:00').replace(':00+', ':01+') },
          { p_action: 'cancel' }, { p_action: 'complete' }, { p_action: 'unable' }, { p_action: null },
        ]
        for (const over of bad) assertEquals(code(await book(one, s.id, over)), 'COUNSEL:INVALID_INPUT', JSON.stringify(over))
        for (const p_version of [99, null]) assertEquals(code(await book(one, s.id, { p_version })), 'COUNSEL:VERSION_CONFLICT')
        assertEquals((await sql`select status from counsel.sessions where id = ${s.id}`)[0].status, 'requested')

        assertEquals((await book(one, s.id)).data, await versionOf(s.id))
        // 확정한 건을 다시 확정하지 못한다
        assertEquals(code(await book(one, s.id)), 'COUNSEL:INVALID_TRANSITION')
        // 인싸이트에 바로 보인다: 상태·일시·방식과, 누가 바꿨는지
        const hq = await manager.from('sessions').select('status, scheduled_at, duration_min, method, center_id').eq('id', s.id).single()
        assertEquals([hq.data!.status, Date.parse(hq.data!.scheduled_at), hq.data!.duration_min, hq.data!.method, hq.data!.center_id], ['confirmed', Date.parse(slot(3)), 90, 'offline', A])
        const ev = await manager.from('session_events').select('kind, from_status, to_status, actor, to_scheduled_at').eq('session_id', s.id).order('id', { ascending: false }).limit(1).single()
        assertEquals([ev.data!.kind, ev.data!.from_status, ev.data!.to_status, ev.data!.actor], ['status_changed', 'requested', 'confirmed', (await one.auth.getUser()).data.user!.id])
      })

      await t.step('두 창에서 함께 확정하면 한 번만 되고, 늦은 쪽은 거부된다', async () => {
        const s = await create()
        await assign(manager, [s.id], A)
        const both = await Promise.all([book(one, s.id, { p_scheduled_at: slot(3) }), book(one, s.id, { p_scheduled_at: slot(4) })])
        assertEquals(both.map((r) => code(r) ?? 'ok').sort(), ['COUNSEL:VERSION_CONFLICT', 'ok'])
        assertEquals((await sql`select count(*)::int as n from counsel.session_events where session_id = ${s.id} and to_status = 'confirmed'`)[0].n, 1)
      })

      await t.step('안 받으셨어요: 지금 요청에서 전화한 횟수가 쌓이고, 잘못 누른 것은 한 번만 되돌린다. 회차의 상태와 version 은 그대로다', async () => {
        const s = await create()
        await assign(manager, [s.id], A)
        const calls = async (who = one) => { const [row, d] = [await seen(who, s.id), (await detail(who, s.id)).data]; return [row!.missed_calls, d.missed_calls, row!.missed_at === d.missed_at && row!.missed_at !== null] }
        const version = await versionOf(s.id)
        assertEquals((await calls()).slice(0, 2), [0, 0])
        const first = (await missed(one, s.id)).data as number
        const second = (await missed(one, s.id)).data as number
        assertEquals(await calls(), [2, 2, true])
        assertEquals([(await undo(one, s.id, second)).error, (await undo(one, s.id, second)).error], [null, null])
        assertEquals(await calls(), [1, 1, true])
        // 되돌린 전화는 센터의 기록에서 사라지고, 인싸이트의 기록에는 되돌린 것까지 남는다
        assertEquals((await detail(one, s.id)).data.events.map((e: { kind: string }) => e.kind), ['missed_call', 'assigned'])
        const hq = await manager.from('session_events').select('kind, undo_of').eq('session_id', s.id).order('id')
        assertEquals(hq.data!.map((e) => [e.kind, e.undo_of]), [['created', null], ['assigned', null], ['missed_call', null], ['missed_call', null], ['call_undone', second]])
        assertEquals([await versionOf(s.id), (await sql`select status from counsel.sessions where id = ${s.id}`)[0].status], [version, 'requested'])
        // 다른 센터는 남기지도 되돌리지도 못하고, 전화 기록이 아닌 것은 되돌릴 수 없다
        const [assigned] = await sql<{ id: number }[]>`select id from counsel.session_events where session_id = ${s.id} and kind = 'assigned'`
        for (const r of [await missed(two, s.id), await undo(two, s.id, first), await undo(one, s.id, assigned.id), await undo(one, s.id, 0)]) assertEquals(code(r), 'COUNSEL:NOT_FOUND')
        // 다른 센터로 넘기면 그 센터는 0부터 세고, 앞 센터가 전화한 일은 모른다
        await assign(manager, [s.id], B)
        assertEquals((await calls(two)).slice(0, 2), [0, 0])
        assertEquals((await detail(two, s.id)).data.events.length, 1)
        assertEquals(code(await undo(two, s.id, first)), 'COUNSEL:NOT_FOUND')
        // 확정한 뒤에는 남기지 않는다
        assertEquals((await book(two, s.id)).error, null)
        assertEquals(code(await missed(two, s.id)), 'COUNSEL:INVALID_TRANSITION')
      })

      await t.step('맡기 어려워요: 이유를 꼭 받고, 보내면 그 센터에서 바로 사라지며 인싸이트에는 이유가 보인다. 확정한 뒤에는 할 수 없다', async () => {
        const s = await create()
        await assign(manager, [s.id], A)
        for (const reason of [null, '', '  ']) assertEquals(code(await decline(one, s.id, reason)), 'COUNSEL:INVALID_INPUT', JSON.stringify(reason))
        assertEquals(code(await decline(two, s.id, '이유')), 'COUNSEL:NOT_FOUND')
        assertEquals(code(await book(one, s.id, { p_action: 'decline', p_version: 99, p_reason: '이유' })), 'COUNSEL:VERSION_CONFLICT')
        assertEquals((await decline(one, s.id, '맡을 상담사가 없어요')).error, null)
        assertEquals([await seen(one, s.id), code(await detail(one, s.id)), code(await book(one, s.id))], [undefined, 'COUNSEL:NOT_FOUND', 'COUNSEL:NOT_FOUND'])
        assertEquals((await sql`select status from counsel.sessions where id = ${s.id}`)[0].status, 'unable')
        const ev = await manager.from('session_events').select('to_status, note, actor').eq('session_id', s.id).order('id', { ascending: false }).limit(1).single()
        assertEquals([ev.data!.to_status, ev.data!.note, ev.data!.actor], ['unable', '맡을 상담사가 없어요', (await one.auth.getUser()).data.user!.id])
        // 다른 센터에 다시 요청할 수 있고, 앞 센터가 돌려보낸 이유는 보이지 않는다
        assertEquals((await assign(manager, [s.id], B)).data.assigned, 1)
        assert(!JSON.stringify((await detail(two, s.id)).data).includes('맡을 상담사가 없어요'))
        assertEquals((await book(two, s.id)).error, null)
        assertEquals(code(await decline(two, s.id, '이유')), 'COUNSEL:INVALID_TRANSITION')
      })

      await t.step('맡기 어렵다고 한 센터에도 다시 요청할 수 있고, 그 센터는 앞의 이유와 전화 기록 없이 새 요청으로 받는다', async () => {
        const s = await create()
        await assign(manager, [s.id], A)
        await missed(one, s.id)
        assertEquals((await assign(manager, [s.id], A)).data, { assigned: 0, skipped: 1, blocked: [] })
        assertEquals((await decline(one, s.id, '원하는 시간에 빈자리가 없어요')).error, null)
        // 돌려보낸 상담은 진행 중인 건수에서 빠지고, 다시 요청하면 들어간다
        const open = async () => (await manager.from('center_stats').select('open_count').eq('center_id', A).single()).data!.open_count as number
        const before = await open()
        assertEquals((await assign(manager, [s.id], A, '다음 주도 괜찮대요')).data, { assigned: 1, skipped: 0, blocked: [] })
        assertEquals(await open(), before + 1)
        const d = (await detail(one, s.id)).data
        assertEquals([d.status, d.note, d.missed_calls, d.events.map((e: { kind: string }) => e.kind)], ['requested', '다음 주도 괜찮대요', 0, ['reassigned']])
      })

      await t.step('센터에 남긴 말: 인싸이트가 요청 뒤에 고치면 목록과 상세에 마지막 말만 보이고, 고르던 시간은 그대로 확정된다', async () => {
        const s = await create()
        const say = (who: typeof admin, note: string | null, center = A) => who.rpc('rpc_set_center_note', { p_session_id: s.id, p_center_id: center, p_note: note })
        const notes = async () => [(await seen(one, s.id))!.note, (await detail(one, s.id)).data.note]
        assertEquals(code(await say(manager, '아직')), 'COUNSEL:INVALID_TRANSITION')
        await assign(manager, [s.id], A, '처음 말')
        assertEquals(await notes(), ['처음 말', '처음 말'])
        const version = await versionOf(s.id)
        assertEquals((await say(manager, ' 고친 말 ')).error, null)
        assertEquals([await notes(), await versionOf(s.id)], [['고친 말', '고친 말'], version])
        assertEquals((await say(manager, ' ')).error, null)
        assertEquals(await notes(), [null, null])
        assertEquals([code(await say(one, '말')), code(await say(nobody, '말')), code(await say(manager, '가'.repeat(501)))], ['COUNSEL:FORBIDDEN', 'COUNSEL:FORBIDDEN', 'COUNSEL:INVALID_INPUT'])
        // 화면을 열어 둔 사이 센터가 바뀌었으면, 앞 센터에 하려던 말이 새 센터에 가지 않는다
        assertEquals([code(await say(manager, '온담에 할 말', B)), await notes()], ['COUNSEL:VERSION_CONFLICT', [null, null]])
        assertEquals((await book(one, s.id, { p_version: version })).error, null)
        assertEquals((await say(manager, '확정 뒤 말')).error, null)
        assertEquals((await detail(one, s.id)).data.note, '확정 뒤 말')
        // 다른 센터로 바꾸면 앞 센터에 남긴 말은 보이지 않는다
        const moved = await create()
        await assign(manager, [moved.id], A, '첫 센터에 한 말')
        await assign(manager, [moved.id], B)
        assertEquals((await detail(two, moved.id)).data.note, null)
      })

      await t.step('열어 본 일정: 인싸이트만 남기고, 앞의 기록으로 되돌아가지 않으며, 회차의 version 은 그대로다', async () => {
        const s = await create()
        await assign(manager, [s.id], A)
        assertEquals((await book(one, s.id)).error, null)
        const version = await versionOf(s.id)
        const [first, last] = (await sql<{ id: number }[]>`select id::int from counsel.session_events where session_id = ${s.id} order by id`).slice(-2).map((e) => e.id)
        const mark = (who: typeof admin, event: number, session = s.id) => who.rpc('rpc_mark_session_seen', { p_session_id: session, p_event_id: event })
        const seenEvent = async () => (await manager.from('session_seen').select('event_id').eq('session_id', s.id).maybeSingle()).data?.event_id ?? null
        assertEquals([code(await mark(one, last)), code(await mark(nobody, last)), (await mark(anon, last)).error?.code], ['COUNSEL:FORBIDDEN', 'COUNSEL:FORBIDDEN', '42501'])
        assertEquals([code(await mark(manager, last, (await create()).id)), await seenEvent()], ['COUNSEL:NOT_FOUND', null])
        assertEquals([(await mark(manager, last)).error, await seenEvent()], [null, last])
        assertEquals([(await mark(admin, first)).error, await seenEvent(), await versionOf(s.id)], [null, last, version])
      })

      await t.step('인싸이트 화면의 계산(core/request.ts)이 센터에 보내는 답과 같다', async () => {
        const members = (await manager.from('center_members').select('user_id, center_id')).data!
        const compare = async (who: typeof admin, id: string) => {
          const s = (await manager.from('sessions').select('id, seq, status, center_id, scheduled_at, duration_min').eq('id', id).single()).data as RequestSession
          const events = (await manager.from('session_events').select(SESSION_EVENT_COLUMNS).eq('session_id', id)).data as unknown as (RequestEvent & { actor: string })[]
          const r = requestState(s, events.map((e) => ({ ...e, by_center: members.some((m) => m.user_id === e.actor && m.center_id === e.to_center) })))
          const d = (await detail(who, id)).data
          assertEquals(r.note, d.note)
          if (d.status === 'requested') assertEquals([r.missedCalls, r.missedAt, r.firstContact], [d.missed_calls, d.missed_at, d.first_contact])
          return r
        }
        const s = await create()
        await assign(manager, [s.id], A, '처음 말')
        await missed(one, s.id)
        await undo(one, s.id, (await missed(one, s.id)).data as number)
        await manager.rpc('rpc_set_center_note', { p_session_id: s.id, p_center_id: A, p_note: '고친 말' })
        assertEquals((await compare(one, s.id)).missedCalls, 1)
        await assign(manager, [s.id], B)
        assertEquals((await compare(two, s.id)).missedCalls, 0)
        await missed(two, s.id)
        await book(two, s.id)
        assertEquals((await compare(two, s.id)).booked?.byCenter, true)
        await hqUpdate(s.id, 'unable', null, '센터 휴무')
        await assign(manager, [s.id], A)
        assertEquals((await compare(one, s.id)).firstContact, false)
      })

      await t.step('예약 변경: 확정한 상담의 일시·길이·방식을 이유와 함께 바꾸고, 인싸이트에 바로 보인다. 규칙은 확정과 같다', async () => {
        const s = await create()
        await assign(manager, [s.id], A)
        const move = (who: typeof admin, over: Record<string, unknown> = {}) => book(who, s.id, { p_action: 'reschedule', p_scheduled_at: slot(5, '20:30'), p_duration_min: 60, p_method: 'online', p_reason: '고객이 원해서', ...over })
        assertEquals(code(await move(one)), 'COUNSEL:INVALID_TRANSITION')
        assertEquals((await book(one, s.id)).error, null)
        for (const over of [{ p_reason: null }, { p_reason: ' ' }, { p_scheduled_at: slot(-1) }, { p_scheduled_at: slot(3, '19:15') }, { p_scheduled_at: slot(3, '23:30') }, { p_duration_min: 45 }, { p_duration_min: null }, { p_method: null }]) {
          assertEquals(code(await move(one, over)), 'COUNSEL:INVALID_INPUT', JSON.stringify(over))
        }
        assertEquals([code(await move(one, { p_version: 1 })), code(await move(two))], ['COUNSEL:VERSION_CONFLICT', 'COUNSEL:NOT_FOUND'])
        assertEquals((await move(one)).data, await versionOf(s.id))
        const hq = await manager.from('sessions').select('status, scheduled_at, duration_min, method').eq('id', s.id).single()
        assertEquals([hq.data!.status, Date.parse(hq.data!.scheduled_at), hq.data!.duration_min, hq.data!.method], ['confirmed', Date.parse(slot(5, '20:30')), 60, 'online'])
        const ev = await manager.from('session_events').select('kind, note').eq('session_id', s.id).order('id', { ascending: false }).limit(1).single()
        assertEquals([ev.data!.kind, ev.data!.note], ['rescheduled', '고객이 원해서'])
        assertEquals((await detail(one, s.id)).data.events.map((e: { kind: string; by_center: boolean }) => [e.kind, e.by_center]), [['rescheduled', true], ['status_changed', true], ['assigned', false]])
        // 방식만 바꿔도 무엇에서 무엇으로 바뀌었는지 양쪽 기록에 남는다
        assertEquals((await move(one, { p_method: 'offline' })).error, null)
        const last = await manager.from('session_events').select('from_method, to_method').eq('session_id', s.id).order('id', { ascending: false }).limit(1).single()
        assertEquals(last.data, { from_method: 'online', to_method: 'offline' })
        assertEquals((await detail(one, s.id)).data.events.map((e: { to_method: string | null }) => e.to_method), ['offline', 'online', 'offline', null])
      })

      await t.step('예약 변경: 인싸이트가 정각이나 30분이 아닌 시각에 잡은 상담도, 시각을 그대로 두면 길이와 방식을 바꿀 수 있다', async () => {
        const s = await create()
        await assign(manager, [s.id], A)
        await hqUpdate(s.id, 'confirm', slot(3, '15:20'))
        const move = (over: Record<string, unknown>) => book(one, s.id, { p_action: 'reschedule', p_scheduled_at: slot(3, '15:20'), p_duration_min: 60, p_method: 'online', p_reason: '고객이 원해서', ...over })
        assertEquals((await move({})).error, null)
        assertEquals((await move({ p_duration_min: 90 })).error, null)
        assertEquals(code(await move({ p_scheduled_at: slot(3, '15:50') })), 'COUNSEL:INVALID_INPUT')
      })

      await t.step('확정 뒤: 신청 이유·기대·주제와 검사 상태가 열리고, 약물·유입·본사 메모·결과지는 여전히 없다', async () => {
        const s = await create()
        await sql`insert into counsel.purchase_tests (purchase_id, source_ref, test_name, unit_no, exam_status, respondent_name, result_url) values
          (${s.purchase_id}, ${`t3:${s.id}:1`}, '시험검사', 1, 'completed', '비밀응시자', 'https://example.com/secret-1'),
          (${s.purchase_id}, ${`t3:${s.id}:2`}, '시험검사', 2, 'unused', null, null),
          (${s.purchase_id}, ${`t3:${s.id}:3`}, '시험검사', 3, 'deleted', null, null)`
        await assign(manager, [s.id], A)
        assertEquals((await detail(one, s.id)).data.tests_pending, true)
        assertEquals((await book(one, s.id)).error, null)
        const row = await seen(one, s.id)
        assertEquals(keys(row), LIST_CONFIRMED)
        assertEquals([row!.tests_total, row!.tests_left], [2, 1])
        const d = (await detail(one, s.id)).data
        assertEquals(keys(d), DETAIL_CONFIRMED)
        assertEquals([d.reason, d.expectation, d.counsel_field, d.together], ['비밀이유', '비밀기대', '비밀주제', null])
        assertEquals(d.tests, [{ test_name: '시험검사', unit_no: 1, exam_status: 'completed' }, { test_name: '시험검사', unit_no: 2, exam_status: 'unused' }])
        assertEquals(d.events.map((e: { to_status: string; by_center: boolean }) => [e.to_status, e.by_center]), [['confirmed', true], ['requested', false]])
        const text = JSON.stringify(d)
        for (const no of ['비밀약물', '비밀유입', '비밀본사메모', '비밀거주지', '비밀학교', '비밀경험', '비밀요청', '비밀검사옵션', '비밀상담옵션', '비밀응시자', 'secret']) assert(!text.includes(no), no)
        // 상담 완료 뒤에도 같은 내용을 본다. 더 바꿀 일이 없으므로 가능한 때만 빠진다
        await hqUpdate(s.id, 'complete')
        assertEquals(keys((await detail(one, s.id)).data), DETAIL_COMPLETED)
        assertEquals(code(await detail(two, s.id)), 'COUNSEL:NOT_FOUND')
      })

      await t.step('서랍 신청서: 확정 전에는 검사가 잠겨 있고, 확정 뒤 추가 답변 가운데 주제와 만난 기간만 보인다. 검사를 마쳤거나 이미 열렸으면 잠긴 것이 아니다', async () => {
        const s = await create({ ...APP, counsel_field: '' })
        const extra = [{ id: 'topics', label: '주제', value: '소통, 경제적 문제' }, { id: 'dating', label: '연애 기간', value: '연애 2년' }, { id: 'channel', label: '채널', value: '비밀채널' }]
        const availability = { cells: [{ day: '평일', slot: '저녁', hours: '18~21시' }], start_date: null, wish_date: '2027-01-06' }
        const [form] = await sql<{ template_id: string; version: number }[]>`select template_id, version from counsel.form_template_versions limit 1`
        await sql`insert into counsel.application_answers (purchase_id, template_id, template_version, extra, availability) values (${s.purchase_id}, ${form.template_id}, ${form.version}, ${sql.json(extra)}, ${sql.json(availability)})`
        await assign(manager, [s.id], A)
        const tests = async (id: string) => { const d = (await detail(one, id)).data; return [d.tests_pending, d.tests_locked] }
        const first = (await detail(one, s.id)).data
        assertEquals([first.tests_pending, first.tests_locked], [true, true])
        assertEquals(first.availability, availability)
        // 연락 기한은 처음 연락하는 건에만 보인다. 목록과 상세가 같은 답을 한다
        const newContact = async (s1: typeof one, id: string) => [(await seen(s1, id))!.first_contact, (await detail(s1, id)).data.first_contact]
        assertEquals(await newContact(one, s.id), [true, true])
        assert(!/소통|연애 2년|비밀채널/.test(JSON.stringify(first)))
        // 검사를 모두 마쳤으면 할 것도, 열 것도 없다
        await sql`insert into counsel.purchase_tests (purchase_id, source_ref, test_name, unit_no, exam_status) values (${s.purchase_id}, ${`t3:${s.id}:1`}, '시험검사', 1, 'completed')`
        assertEquals(await tests(s.id), [false, false])
        await sql`update counsel.purchase_tests set exam_status = 'unused' where purchase_id = ${s.purchase_id}`
        // 같은 구매 건의 두 번째 회차: 첫 회차가 확정되면 검사는 이미 열려 있다
        const [next] = await sql<{ id: string }[]>`insert into counsel.sessions (purchase_id, seq) values (${s.purchase_id}, 2) returning id`
        await assign(manager, [next.id], A)
        assertEquals(await tests(next.id), [true, true])
        assertEquals(await newContact(one, next.id), [false, false])
        assertEquals((await book(one, s.id)).error, null)
        assertEquals(await tests(next.id), [true, false])
        const d = (await detail(one, s.id)).data
        assertEquals([d.counsel_field, d.together], ['소통, 경제적 문제', '연애 2년'])
        assert(!JSON.stringify(d).includes('비밀채널'))
        // 확정했다가 다른 센터로 다시 보낸 건도 검사는 열린 채다
        await hqUpdate(s.id, 'unable', null, '일정 없음')
        await assign(manager, [s.id], B)
        const moved = (await detail(two, s.id)).data
        assertEquals([moved.tests_pending, moved.tests_locked, 'together' in moved], [true, false, false])
        assertEquals(await newContact(two, s.id), [false, false])
      })

      await t.step('다른 센터로 넘기면 이전 센터에서 바로 사라지고, 새 센터에는 이전 센터의 이름·남긴 말·사유가 없다', async () => {
        const s = await create()
        await assign(manager, [s.id], A, '첫번째센터에남긴말')
        await assign(manager, [s.id], B, '두번째센터에남긴말')
        assertEquals([await seen(one, s.id), code(await detail(one, s.id)), code(await book(one, s.id))], [undefined, 'COUNSEL:NOT_FOUND', 'COUNSEL:NOT_FOUND'])
        const d = (await detail(two, s.id)).data
        assertEquals([d.note, d.events.length], ['두번째센터에남긴말', 1])
        // 상담 불가로 돌려받으면 그 센터에서도 사라지고, 다시 첫 센터로 보내면 새 요청만 보인다
        await hqUpdate(s.id, 'unable', null, '두번째센터의사유')
        assertEquals([await seen(two, s.id), code(await detail(two, s.id)), code(await book(two, s.id))], [undefined, 'COUNSEL:NOT_FOUND', 'COUNSEL:NOT_FOUND'])
        await assign(manager, [s.id], A, '다시보낸말')
        const again = (await detail(one, s.id)).data
        assertEquals([again.note, again.events.length], ['다시보낸말', 1])
        // 한 번도 확정되지 않았으면 센터가 바뀌어도 처음 연락하는 건이다
        assertEquals(again.first_contact, true)
        const text = JSON.stringify([d, again])
        for (const no of ['첫번째센터에남긴말', '두번째센터의사유', B]) assert(!text.includes(no), no)
        assert(!JSON.stringify(again).includes(account('center2').name))
      })

      await t.step('취소: 요청이나 확정 뒤에 취소되면 취소된 사실만 남고, 상담 불가 뒤의 취소는 보이지 않는다', async () => {
        const s = await create()
        await assign(manager, [s.id], A)
        assertEquals((await book(one, s.id)).error, null)
        await hqUpdate(s.id, 'cancel', null, '비밀취소사유')
        assertEquals(keys(await seen(one, s.id)), LIST_BASE)
        assertEquals(keys((await detail(one, s.id)).data), DETAIL_CANCELLED)
        assertEquals(code(await book(one, s.id)), 'COUNSEL:INVALID_TRANSITION')
        const u = await create()
        await assign(manager, [u.id], A)
        await hqUpdate(u.id, 'unable', null, '일정 없음')
        await hqUpdate(u.id, 'cancel', null, '환불')
        assertEquals([await seen(one, u.id), code(await detail(one, u.id))], [undefined, 'COUNSEL:NOT_FOUND'])
      })

      await t.step('소속을 끝내거나 센터 계약이 끝나면 바로 막힌다', async () => {
        const s = await create()
        await assign(manager, [s.id], A)
        const uid = (await one.auth.getUser()).data.user!.id
        const blocked = async () => {
          assertEquals([code(await one.rpc('rpc_center_sessions')), code(await detail(one, s.id)), code(await book(one, s.id))], Array(3).fill('COUNSEL:FORBIDDEN'))
        }
        try {
          await sql`update counsel.center_members set left_at = now() where user_id = ${uid} and left_at is null`
          await blocked()
        } finally {
          await sql`update counsel.center_members set left_at = null where user_id = ${uid} and center_id = ${A}`
        }
        try {
          await sql`update counsel.centers set status = 'terminated' where id = ${A}`
          await blocked()
        } finally {
          await sql`update counsel.centers set status = 'active' where id = ${A}`
        }
        assertEquals((await seen(one, s.id))?.id, s.id)
      })

      await t.step('고객 정보를 열면 누가 언제 어느 건을 열었는지 남고, 고치거나 지우지 못한다', async () => {
        const s = await create()
        await assign(manager, [s.id], A)
        await list(one)
        await detail(one, s.id)
        await detail(two, s.id)
        const log = await sql<{ id: string; kind: string; user_id: string }[]>`select id, kind, user_id from counsel.center_access_log where ${s.id} = any (session_ids) order by id`
        assertEquals([log.map((x) => x.kind), new Set(log.map((x) => x.user_id)).size], [['list', 'detail'], 1])
        for (const q of [() => sql`delete from counsel.center_access_log where id = ${log[0].id}`, () => sql`update counsel.center_access_log set kind = 'list' where id = ${log[0].id}`]) {
          assertEquals(await q().then(() => 'ok', (e: Error) => e.message), 'COUNSEL:APPEND_ONLY')
        }
        assertEquals((await admin.from('center_access_log').select('id')).error?.code, '42501')
      })
    } finally {
      await cleanup()
      await sql.end()
    }
  },
})
