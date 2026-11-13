import { Alert, Box, Button, Divider, Link, Stack, Typography } from '@mui/material'
import { useEffect, useState } from 'react'
import { Link as RouterLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import type { PrivacyResponse } from '@core/apiTypes.ts'
import { t } from '@core/copy.ko.ts'
import TermsMarkdown from '../components/TermsMarkdown'
import Wordmark from '../components/Wordmark'
import { api } from '../lib/api'
import { tokens } from '../theme/seorap'

// 개인정보 처리방침 `/privacy` (11-13). 세션 없이 누구나 연다. 내용은 상담 어드민 "서랍 약관"에서 게시한 판이다.
// `?v=2` 로 지난 판을 본다. 아래에 지난 판 목록(시행일)을 둔다
const day = (iso: string) => iso.slice(0, 10).replaceAll('-', '.')

export default function PrivacyPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const [params] = useSearchParams()
  const v = params.get('v')
  const home = () => (location.key !== 'default' ? navigate(-1) : navigate('/'))
  const [data, setData] = useState<PrivacyResponse | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setData(null); setFailed(false)
    api<PrivacyResponse>(v && /^\d{1,6}$/.test(v) ? `terms/privacy?v=${v}` : 'terms/privacy').then(setData, () => setFailed(true))
  }, [v])

  const doc = data?.doc ?? null
  const old = !!doc && data?.latest !== doc.version
  return (
    <Box component="main" sx={{ maxWidth: tokens.layout.maxWidth, mx: 'auto', px: 2, py: 4 }}>
      <Stack spacing={3}>
        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <Wordmark />
          <Button variant="text" onClick={home}>{t('common.home')}</Button>
        </Stack>
        {failed && <Alert severity="warning">{t('error.generic')}</Alert>}
        {data && !doc && <Typography variant="body1" color="text.secondary">{t('privacy.none')}</Typography>}
        {doc && (
          <Stack spacing={2}>
            <Stack spacing={0.5}>
              <Typography variant="h5" component="h1">{doc.title}</Typography>
              <Typography variant="body2" color="text.secondary">{t('privacy.effectiveOn', { date: day(doc.effectiveOn) })}</Typography>
            </Stack>
            {old && (
              <Alert severity="info">
                {t('privacy.old')} <Link component={RouterLink} to="/privacy">{t('privacy.latest')}</Link>
              </Alert>
            )}
            <TermsMarkdown md={doc.bodyMd} />
          </Stack>
        )}
        {data && data.history.length > 1 && (
          <Stack spacing={1}>
            <Divider />
            <Typography variant="subtitle2" component="h2">{t('privacy.history')}</Typography>
            <Stack component="ul" spacing={0.5} sx={{ m: 0, pl: 2.5 }}>
              {data.history.filter((h) => h.version !== doc?.version).map((h) => (
                <Typography key={h.version} component="li" variant="body2">
                  <Link component={RouterLink} to={h.version === data.latest ? '/privacy' : `/privacy?v=${h.version}`}>
                    {t('privacy.history.item', { date: day(h.effectiveOn) })}
                  </Link>
                </Typography>
              ))}
            </Stack>
          </Stack>
        )}
      </Stack>
    </Box>
  )
}
