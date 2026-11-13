import { Box, Typography } from '@mui/material'
import { parseTermsMarkdown, type TermsBlock } from '@core/termsContent.ts'
import { tokens } from '../theme/seorap'
import { BlockView, Inlines } from './HelpMarkdown'

// 서랍 약관의 긴 글(개인정보 처리방침)을 그린다 (11-13). 도움말 서식에 제목과 표를 더한 것.
// 서랍 처리방침 화면과 상담 어드민 미리보기가 같이 쓴다. 표는 휴대폰 폭에서 옆으로 밀어 본다
function Block({ b }: { b: TermsBlock }) {
  if (b.kind === 'h2' || b.kind === 'h3') {
    return (
      <Typography component={b.kind} variant={b.kind === 'h2' ? 'subtitle1' : 'body1'} sx={{ fontWeight: 700, mt: b.kind === 'h2' ? 1.5 : 0.5 }}>
        <Inlines nodes={b.children} />
      </Typography>
    )
  }
  if (b.kind === 'table') {
    const cell = { border: `1px solid ${tokens.surface[300]}`, px: 1.25, py: 0.75, textAlign: 'left', verticalAlign: 'top', fontSize: '0.875rem', lineHeight: 1.6 } as const
    return (
      <Box sx={{ overflowX: 'auto' }}>
        <Box component="table" sx={{ borderCollapse: 'collapse', width: '100%', minWidth: 280 }}>
          <thead>
            <tr>{b.head.map((h, i) => <Box key={i} component="th" scope="col" sx={{ ...cell, fontWeight: 700, bgcolor: tokens.surface[50], whiteSpace: 'nowrap' }}><Inlines nodes={h} /></Box>)}</tr>
          </thead>
          <tbody>
            {b.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <Box key={j} component="td" sx={cell}><Inlines nodes={c} /></Box>)}</tr>)}
          </tbody>
        </Box>
      </Box>
    )
  }
  return <BlockView b={b} variant="body2" />
}

export default function TermsMarkdown({ md }: { md: string }) {
  return (
    <Box sx={{ display: 'grid', gap: 1, wordBreak: 'keep-all' }}>
      {parseTermsMarkdown(md).map((b, i) => <Block key={i} b={b} />)}
    </Box>
  )
}
