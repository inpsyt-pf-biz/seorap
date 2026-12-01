import type { BoxLine } from '@core/apiTypes.ts'
import { t } from '@core/copy.ko.ts'

// 서랍 첫 화면은 할 일 중심 (01-plan §0 11-17 시안, 조각 ②).
// 묶음 안에서 아직 할 일이 남은 검사를 위로, 내가 한 검사(결과 보기)는 그 아래, 쓸 수 없는 줄(취소됨 등)은 맨 아래.
// 전달한 검사는 받는 분의 일이므로 따로 떼어 한 줄짜리로 보인다
const rank = (x: BoxLine): number => {
  const a = x.status.actions
  if (a.includes('result') || a.includes('result_help')) return 2
  if (a.length > 0 || (x.status.disabled ?? []).length > 0) return 0
  // 버튼 없는 줄: 준비 중은 곧 쓸 수 있으니 할 일 쪽, 취소 · 취소 확인 중은 맨 아래
  return x.status.tone === 'muted' && x.status.label !== t('line.preparing') ? 3 : 0
}

export function splitLines(lines: BoxLine[]): { main: BoxLine[]; forwarded: BoxLine[] } {
  const forwarded = lines.filter((x) => x.status.tone === 'warm' || x.forwardTo !== null)
  const rest = lines.filter((x) => !forwarded.includes(x))
  // 같은 무리 안에서는 원래 순서(구매 · 순번)를 지킨다
  const main = rest.map((x, i) => ({ x, i, r: rank(x) })).sort((p, q) => p.r - q.r || p.i - q.i).map((p) => p.x)
  return { main, forwarded }
}
