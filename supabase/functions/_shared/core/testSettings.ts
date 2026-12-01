// 서랍 검사 설정 (12-01, Works-archive 01-plan §0 11-17 · 12-01). 검사마다 고객 서랍에 보일 버튼과 전달 호칭.
// 상담 어드민 화면과 서랍 서버가 같은 입력 검사를 쓴다

export const LABELS_MAX = 12
export const LABEL_LEN_MAX = 20
export type TestSettingInput = { testItemId: string; allowLaunch: boolean; allowForward: boolean; recipientLabels: string[] }
export type TestSettingProblem = 'invalid' | 'both_off' | 'labels_too_many' | 'label_too_long'

export function parseTestSetting(x: unknown): { ok: true; value: TestSettingInput } | { ok: false; problem: TestSettingProblem } {
  const b = (x ?? {}) as Record<string, unknown>
  if (
    x === null || typeof x !== 'object' || typeof b.testItemId !== 'string' || !b.testItemId.trim() || b.testItemId.length > 100 ||
    typeof b.allowLaunch !== 'boolean' || typeof b.allowForward !== 'boolean' ||
    !Array.isArray(b.recipientLabels) || !b.recipientLabels.every((l) => typeof l === 'string')
  ) return { ok: false, problem: 'invalid' }
  if (!b.allowLaunch && !b.allowForward) return { ok: false, problem: 'both_off' }
  const labels = [...new Set((b.recipientLabels as string[]).map((l) => l.trim()).filter(Boolean))]
  if (labels.length > LABELS_MAX) return { ok: false, problem: 'labels_too_many' }
  if (labels.some((l) => l.length > LABEL_LEN_MAX)) return { ok: false, problem: 'label_too_long' }
  return { ok: true, value: { testItemId: b.testItemId.trim(), allowLaunch: b.allowLaunch, allowForward: b.allowForward, recipientLabels: labels } }
}
