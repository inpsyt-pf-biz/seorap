// 서랍 약관의 마크다운 (11-13). 개인정보 처리방침처럼 긴 글에 쓴다.
// 도움말 서식(문단·목록·굵게·기울임·링크)에 제목(## · ###)과 표만 더했다. 그 밖의 글(HTML 포함)은 글자 그대로 둔다.
// 상담 어드민 편집기(MDXEditor)·어드민 미리보기·서랍 처리방침 화면이 같은 파서를 쓴다
import { type Block, type Inline, inline, parseHelpMarkdown } from './helpContent.ts'

export type TermsBlock =
  | Block
  | { kind: 'h2'; children: Inline[] }
  | { kind: 'h3'; children: Inline[] }
  | { kind: 'table'; head: Inline[][]; rows: Inline[][][] }

const HEADING = /^(#{1,3})\s+(.+)$/
const SEPARATOR = /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/

// 역슬래시로 막지 않은 | 로 칸을 나눈다. 앞뒤의 | 는 테두리다
function cells(line: string): string[] {
  const inner = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  return inner.split(/(?<!\\)\|/).map((c) => c.trim())
}

function table(lines: string[]): TermsBlock | null {
  if (lines.length < 2 || !lines.every((l) => l.startsWith('|')) || !SEPARATOR.test(lines[1])) return null
  const head = cells(lines[0]).map(inline)
  const rows = lines.slice(2).map((l) => {
    const c = cells(l).slice(0, head.length).map(inline)
    while (c.length < head.length) c.push([])
    return c
  })
  return { kind: 'table', head, rows }
}

export function parseTermsMarkdown(md: string): TermsBlock[] {
  // 제목 줄은 앞뒤에 빈 줄이 없어도 혼자 한 덩어리가 되게 한다
  const spaced = md.replace(/\r\n?/g, '\n').split('\n').map((l) => (HEADING.test(l.trim()) ? `\n${l.trim()}\n` : l)).join('\n')
  const out: TermsBlock[] = []
  for (const chunk of spaced.split(/\n\s*\n/)) {
    const lines = chunk.split('\n').map((l) => l.trim()).filter(Boolean)
    if (!lines.length) continue
    const h = lines.length === 1 ? HEADING.exec(lines[0]) : null
    if (h) {
      // 화면의 큰 제목(h1)은 문서 제목이 맡는다. 본문의 # 과 ## 는 같은 크기로 그린다
      out.push({ kind: h[1].length === 3 ? 'h3' : 'h2', children: inline(h[2]) })
      continue
    }
    out.push(table(lines) ?? parseHelpMarkdown(lines.join('\n'))[0])
  }
  return out
}
