import { assertEquals } from '@std/assert'
import type { Inline } from './helpContent.ts'
import { parseTermsMarkdown } from './termsContent.ts'

const text = (s: string): Inline[] => [{ kind: 'text', text: s }]

Deno.test('약관 마크다운: 제목(## · ###)과 문단·목록', () => {
  const md = '## 1. 처리 목적\n\n구매한 검사의 보관·실시·전달\n\n### 받는 분\n\n- 이름\n- 휴대전화번호'
  assertEquals(parseTermsMarkdown(md), [
    { kind: 'h2', children: text('1. 처리 목적') },
    { kind: 'p', children: text('구매한 검사의 보관·실시·전달') },
    { kind: 'h3', children: text('받는 분') },
    { kind: 'ul', items: [text('이름'), text('휴대전화번호')] },
  ])
})

Deno.test('약관 마크다운: 제목 바로 아래에 빈 줄 없이 글을 이어 써도 제목과 문단으로 나눈다', () => {
  assertEquals(parseTermsMarkdown('# 개인정보 처리방침\n서랍은 아래와 같이 처리해요\n## 보유 기간\n삭제 요청 때까지'), [
    { kind: 'h2', children: text('개인정보 처리방침') },
    { kind: 'p', children: text('서랍은 아래와 같이 처리해요') },
    { kind: 'h2', children: text('보유 기간') },
    { kind: 'p', children: text('삭제 요청 때까지') },
  ])
})

Deno.test('약관 마크다운: 표 (머리 줄 · 구분 줄 · 내용 줄). 칸 안에서도 굵게·링크를 쓴다', () => {
  const md = '| 항목 | 보유 기간 |\n| --- | :-: |\n| 서랍 주인 정보 | **삭제 요청 때까지** |\n| 접속 기록 | 2년 |'
  assertEquals(parseTermsMarkdown(md), [{
    kind: 'table',
    head: [text('항목'), text('보유 기간')],
    rows: [
      [text('서랍 주인 정보'), [{ kind: 'strong', children: text('삭제 요청 때까지') }]],
      [text('접속 기록'), text('2년')],
    ],
  }])
})

Deno.test('약관 마크다운: 칸 수가 모자란 줄은 빈 칸으로 채우고, 넘치는 칸은 버린다', () => {
  const md = '| 가 | 나 |\n| - | - |\n| 하나 |\n| 1 | 2 | 3 |'
  const t = parseTermsMarkdown(md)[0]
  assertEquals(t.kind === 'table' && t.rows, [[text('하나'), []], [text('1'), text('2')]])
})

Deno.test('약관 마크다운: 구분 줄이 없으면 표가 아니라 글자 그대로이고, HTML 도 글자 그대로다', () => {
  assertEquals(parseTermsMarkdown('| 가 | 나 |\n| 다 | 라 |')[0].kind, 'p')
  assertEquals(parseTermsMarkdown('<script>alert(1)</script>'), [{ kind: 'p', children: text('<script>alert(1)</script>') }])
})
