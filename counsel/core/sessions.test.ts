import { assertEquals } from '@std/assert'
import { DURATIONS } from './booking.ts'
import { SESSION_STATUSES } from './purchases.ts'
import { ACTIONS_BY_STATUS, NEEDS_REASON, NEEDS_SCHEDULE, SESSION_ACTIONS, actionLabel, allowedActions, kstLocalToIso, validateSessionAction } from './sessions.ts'

// 같은 함수를 뒤 파일에서 고쳐 만들기도 한다. 순서대로 이어 읽고 마지막에 만든 것만 본다
const dir = new URL('../supabase/migrations/', import.meta.url)
const files = [...Deno.readDirSync(dir)].map((e) => e.name).filter((n) => n.endsWith('.sql')).sort()
const all = files.map((f) => Deno.readTextFileSync(new URL(f, dir))).join('\n').replaceAll('\r\n', '\n')
const sql = [...all.matchAll(/^create (?:or replace )?function counsel_private\._change_session\([\s\S]*?^\$\$;/gm)].at(-1)![0]
const listed = (rule: RegExp) => [...rule.exec(sql)![1].matchAll(/'(\w+)'/g)].map((x) => x[1]).sort()

// DB 함수의 분기 "p_action = 'x' and s.status in (...)" 를 읽어 화면 규칙과 맞춰 본다
function dbRules(): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  for (const m of sql.matchAll(/p_action = '(\w+)' and s\.status (?:= '(\w+)'|in \(([^)]*)\))/g)) {
    out[m[1]] = m[2] ? [m[2]] : [...m[3].matchAll(/'(\w+)'/g)].map((x) => x[1])
  }
  return out
}

Deno.test('상태마다 할 수 있는 일이 DB 함수와 같다', () => {
  const db = dbRules()
  assertEquals(Object.keys(db).sort(), [...SESSION_ACTIONS].sort())
  for (const action of SESSION_ACTIONS) {
    const fromUi = SESSION_STATUSES.filter((s) => ACTIONS_BY_STATUS[s].includes(action))
    assertEquals(fromUi.sort(), db[action].sort(), action)
  }
  assertEquals(allowedActions('completed'), [])
  assertEquals(actionLabel('confirm'), '예약 확정')
})

Deno.test('일시와 사유가 필요한 일, 사유와 상담 길이의 한도가 DB 함수와 같다', () => {
  assertEquals(listed(/v_schedule boolean := p_action in \(([^)]*)\)/), [...NEEDS_SCHEDULE].sort())
  assertEquals(listed(/p_action in \(([^)]*)\) and v_reason is null/), [...NEEDS_REASON].sort())
  assertEquals(/char_length\(v_reason\) > (\d+)/.exec(sql)![1], '500')
  const [, min, max, step] = /p_duration_min not between (\d+) and (\d+) or p_duration_min % (\d+) <> 0/.exec(sql)!.map(Number)
  assertEquals(DURATIONS, Array.from({ length: (max - min) / step + 1 }, (_, i) => min + i * step))
})

Deno.test('입력 검사: 예약 일시·사유가 필요한 일', () => {
  const base = { scheduledAt: '', duration: 60, method: '' as const, reason: '' }
  assertEquals(validateSessionAction({ ...base, action: 'confirm' }), { scheduledAt: 'session.error.scheduleRequired' })
  assertEquals(validateSessionAction({ ...base, action: 'reschedule', scheduledAt: '2026-10-20T10:00' }), { reason: 'session.error.reasonRequired' })
  assertEquals(validateSessionAction({ ...base, action: 'complete' }), {})
  // 연도를 다 치기 전의 값은 아직 고르지 않은 것이다
  assertEquals(validateSessionAction({ ...base, action: 'confirm', scheduledAt: '0002-10-20T10:00' }), { scheduledAt: 'session.error.scheduleRequired' })
  // 자정까지는 되고, 넘기면 길이를 다시 고르게 한다
  assertEquals([60, 90].map((duration) => validateSessionAction({ ...base, action: 'confirm', scheduledAt: '2026-10-20T23:00', duration })), [{}, { duration: 'session.error.pastMidnight' }])
  assertEquals(validateSessionAction({ ...base, action: 'cancel', reason: '가'.repeat(501) }), { reason: 'session.error.reasonLength' })
  assertEquals(kstLocalToIso('2026-10-15T17:00'), '2026-10-15T17:00:00+09:00')
})
