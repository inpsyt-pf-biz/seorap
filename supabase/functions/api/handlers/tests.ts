import type { OpsTestRow, OpsTestsResponse } from '../../_shared/core/apiTypes.ts'
import { parseTestSetting } from '../../_shared/core/testSettings.ts'
import { db, must } from '../lib/db.ts'
import { logEvent } from '../lib/events.ts'
import { ApiError, json, readJson } from '../lib/http.ts'
import { requireStaff } from './ops.ts'

// 서랍 검사 설정 (12-01, Works-archive 01-plan §0 11-17 · 12-01). 상담 어드민 "서랍 검사 설정"(본사 관리자, 능력 seorap.tests).
// - 검사 목록은 발송권이 생길 때 저절로 채워진다. 이 화면은 고치기만 한다(담당자가 서랍에 상품을 등록하지 않는다)
// - 바꾸면 이미 산 고객의 서랍에도 바로 적용된다 (서랍 · 실시 · 전달 서버 함수가 매번 이 표를 읽는다)

type Row = {
  test_item_id: string; test_name: string; allow_launch: boolean; allow_forward: boolean; recipient_labels: string[]
  first_seen_at: string; updated_at: string | null; updated_by: string | null; unused_count: number
}

async function list(): Promise<OpsTestsResponse> {
  const rows = must(await db().rpc('test_settings_list'), 'test settings list') as Row[]
  const tests: OpsTestRow[] = rows.map((r) => ({
    testItemId: r.test_item_id, testName: r.test_name, allowLaunch: r.allow_launch, allowForward: r.allow_forward,
    recipientLabels: r.recipient_labels, firstSeenAt: r.first_seen_at, updatedAt: r.updated_at, updatedBy: r.updated_by,
    unusedCount: r.unused_count,
  }))
  return { tests }
}

export async function opsTests(req: Request): Promise<Response> {
  await requireStaff(req, 'canTests')
  return json(200, await list())
}

export async function opsTestsSave(req: Request): Promise<Response> {
  const who = await requireStaff(req, 'canTests')
  const parsed = parseTestSetting(await readJson<unknown>(req))
  if (!parsed.ok) throw new ApiError('VALIDATION', { reason: parsed.problem })
  const v = parsed.value
  const saved = must(await db().rpc('test_setting_save', {
    p_test_item_id: v.testItemId, p_allow_launch: v.allowLaunch, p_allow_forward: v.allowForward,
    p_labels: v.recipientLabels, p_by: who.name || who.userId,
  }), 'test setting save') as boolean
  if (saved !== true) throw new ApiError('VALIDATION', { reason: 'unknown_test' })
  await logEvent('test_setting_saved', { props: { testItemId: v.testItemId, launch: v.allowLaunch, forward: v.allowForward, by: who.userId } })
  return json(200, await list())
}
