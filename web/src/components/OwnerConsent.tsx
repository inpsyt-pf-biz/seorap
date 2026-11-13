import { Box, ButtonBase, Typography } from '@mui/material'
import type { FormField } from '@core/counselForm.ts'
import { t } from '@core/copy.ko.ts'
import { tokens } from '../theme/seorap'
import ConsentSheet from './ConsentSheet'

// 서랍 이용 동의 (11-11 건우님 결정, 01-plan §0): 최초 인증 화면의 필수 동의 1건.
// 화면을 늘리지 않는다 → 인증번호 받기 버튼 위의 한 줄 + [보기]는 상담 신청서 약관과 같은 바텀시트.
// 문구를 바꾸면 core/consent.ts 의 판도 올린다

// 시트 부품이 신청서 문항 모양을 받으므로 같은 모양으로 넘긴다
const FIELD = { id: 'owner-consent', type: 'consent', label: t('consent.owner.title'), help: t('consent.owner.body') } as FormField

// 버튼 위의 한 줄. 줄 전체를 누르면 본문 시트가 열린다
export function OwnerConsentRow({ onOpen }: { onOpen: () => void }) {
  return (
    <ButtonBase
      onClick={onOpen}
      aria-label={`${t('consent.owner.row')} ${t('consent.owner.view')}`}
      sx={{
        width: '100%', px: 1.5, py: 1.25, gap: 1, justifyContent: 'space-between', textAlign: 'left',
        border: `1px solid ${tokens.surface[300]}`, borderRadius: tokens.radius.card, bgcolor: tokens.surface[0],
      }}
    >
      <Typography variant="body2" sx={{ wordBreak: 'keep-all' }}>{t('consent.owner.row')}</Typography>
      <Box component="span" sx={{ display: 'flex', alignItems: 'center', flexShrink: 0, color: 'text.secondary' }}>
        <Typography variant="body2" component="span">{t('consent.owner.view')}</Typography>
        <Box component="svg" viewBox="0 0 24 24" aria-hidden sx={{ width: 18, height: 18 }}>
          <path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        </Box>
      </Box>
    </ButtonBase>
  )
}

// agreeLabel: 시트 바닥 버튼. 동의하면 곧바로 다음 일(인증번호 받기·들어가기)로 이어진다
export function OwnerConsentSheet({ open, agreeLabel, onAgree, onClose }: {
  open: boolean; agreeLabel: string; onAgree: () => void; onClose: () => void
}) {
  return <ConsentSheet f={open ? FIELD : null} agreeLabel={agreeLabel} onAgree={onAgree} onClose={onClose} />
}
