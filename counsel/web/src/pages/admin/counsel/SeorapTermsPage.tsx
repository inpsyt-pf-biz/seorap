import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Box, Chip, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material'
import type { OpsTermsListResponse } from '@seorap-core/apiTypes.ts'
import { t, type CopyKey } from '@counsel-core/copy.ko.ts'
import { ErrorBox, Loading } from '../../../components/PageState'
import { getTermsList, SeorapOpsError } from '../../../lib/seorapOps'
import { tokens } from '../../../theme/admin'

export const kst = (iso: string) => new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ')

// 서랍 약관 목록 (11-13). 문서는 서랍 이용 동의 · 개인정보 처리방침 두 가지. 줄을 누르면 편집 화면으로 간다
export default function SeorapTermsPage() {
  const navigate = useNavigate()
  const [list, setList] = useState<OpsTermsListResponse | null>(null)
  const [loadError, setLoadError] = useState<number | null>(null)

  useEffect(() => {
    getTermsList().then(setList, (e: unknown) => setLoadError(e instanceof SeorapOpsError ? e.status : 0))
  }, [])
  if (loadError !== null) return <ErrorBox message={t(loadError === 403 || loadError === 401 ? 'terms.forbidden' : 'terms.loadFailed')} />
  if (!list) return <Loading />

  return (
    <Stack spacing={2.5}>
      <Stack spacing={0.5}>
        <Typography variant="h5" component="h1">{t('terms.title')}</Typography>
        <Typography variant="body2" color="text.secondary">{t('terms.intro')}</Typography>
      </Stack>
      <TableContainer sx={{ border: `1px solid ${tokens.surface[300]}`, borderRadius: tokens.radius.card }}>
        <Table>
          <TableHead>
            <TableRow>
              <TableCell>{t('terms.col.doc')}</TableCell>
              <TableCell>{t('terms.col.version')}</TableCell>
              <TableCell>{t('terms.col.published')}</TableCell>
              <TableCell>{t('terms.col.where')}</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {list.docs.map((d) => (
              <TableRow
                key={d.doc} hover tabIndex={0} role="link" aria-label={t(`terms.doc.${d.doc}` as CopyKey)}
                onClick={() => navigate(d.doc)} onKeyDown={(e) => { if (e.key === 'Enter') navigate(d.doc) }}
                sx={{ cursor: 'pointer' }}
              >
                <TableCell>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                    <Box component="span" sx={{ fontWeight: 600 }}>{t(`terms.doc.${d.doc}` as CopyKey)}</Box>
                    {d.doc === 'owner_consent' && <Chip size="small" variant="outlined" label={t('terms.badge.consent')} />}
                    {d.hasDraft && <Chip size="small" variant="outlined" label={t('terms.draftChip')} />}
                  </Stack>
                </TableCell>
                <TableCell>{d.published ? t('terms.version', { n: d.published.version }) : t('terms.none')}</TableCell>
                <TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>{d.published ? `${d.published.publishedBy} · ${kst(d.published.publishedAt)}` : ''}</TableCell>
                <TableCell>{t(`terms.where.${d.doc}` as CopyKey)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Stack>
  )
}
