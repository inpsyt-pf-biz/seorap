import { Box, ButtonBase, Link, Typography } from '@mui/material'
import type { OwnerConsentText } from '@core/apiTypes.ts'
import type { FormField } from '@core/counselForm.ts'
import { t } from '@core/copy.ko.ts'
import { tokens } from '../theme/seorap'
import ConsentSheet from './ConsentSheet'

// 서랍 이용 동의 (11-11 건우님 결정, 01-plan §0): 최초 인증 화면의 필수 동의 1건.
// 화면을 늘리지 않는다 → 인증번호 받기 버튼 위의 한 줄 + [보기]는 상담 신청서 약관과 같은 바텀시트.
// 제목과 본문은 상담 어드민 "서랍 약관"에서 게시한 판이다 (11-13). 서버가 준 것을 그대로 보여 준다

// 버튼 위의 한 줄. 줄 전체를 누르면 본문 시트가 열린다
export function OwnerConsentRow({ title, onOpen }: { title: string; onOpen: () => void }) {
  const label = t('consent.owner.required', { title })
  return (
    <ButtonBase
      onClick={onOpen}
      aria-label={`${label} ${t('consent.owner.view')}`}
      sx={{
        width: '100%', px: 1.5, py: 1.25, gap: 1, justifyContent: 'space-between', textAlign: 'left',
        border: `1px solid ${tokens.surface[300]}`, borderRadius: tokens.radius.card, bgcolor: tokens.surface[0],
      }}
    >
      <Typography variant="body2" sx={{ wordBreak: 'keep-all' }}>{label}</Typography>
      <Box component="span" sx={{ display: 'flex', alignItems: 'center', flexShrink: 0, color: 'text.secondary' }}>
        <Typography variant="body2" component="span">{t('consent.owner.view')}</Typography>
        <Box component="svg" viewBox="0 0 24 24" aria-hidden sx={{ width: 18, height: 18 }}>
          <path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        </Box>
      </Box>
    </ButtonBase>
  )
}

// terms 가 있으면 열린다. agreeLabel: 시트 바닥 버튼. 동의하면 곧바로 다음 일(인증번호 받기·들어가기)로 이어진다.
// hasPrivacy: 개인정보 처리방침을 게시했으면 본문 아래에 전문으로 가는 링크를 둔다 (새 창, 입력하던 화면은 그대로)
export function OwnerConsentSheet({ terms, hasPrivacy, agreeLabel, onAgree, onClose }: {
  terms: OwnerConsentText | null; hasPrivacy?: boolean; agreeLabel: string; onAgree: () => void; onClose: () => void
}) {
  // 시트 부품이 신청서 문항 모양을 받으므로 같은 모양으로 넘긴다
  const field = terms ? { id: `owner-consent-${terms.version}`, type: 'consent', label: terms.title, help: terms.body } as FormField : null
  return (
    <ConsentSheet
      f={field} agreeLabel={agreeLabel} onAgree={onAgree} onClose={onClose}
      extra={hasPrivacy ? <Link href="/privacy" target="_blank" rel="noopener" variant="body2">{t('privacy.link')}</Link> : undefined}
    />
  )
}
