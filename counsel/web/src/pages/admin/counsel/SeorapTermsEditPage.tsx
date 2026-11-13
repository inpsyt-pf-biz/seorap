import { useEffect, useState } from 'react'
import { Link as RouterLink, useParams } from 'react-router-dom'
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Link, Radio, RadioGroup, Snackbar, Stack,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography,
} from '@mui/material'
import type { OpsTermsDocResponse, OpsTermsVersion } from '@seorap-core/apiTypes.ts'
import { isTermsDoc, TERMS_LIMITS, termsTextProblems, type TermsDoc, type TermsProblem } from '@seorap-core/consent.ts'
import TermsMarkdown from '@seorap-web/components/TermsMarkdown'
import { t, type CopyKey } from '@counsel-core/copy.ko.ts'
import MarkdownEditor from '../../../components/MarkdownEditor'
import { ErrorBox, Loading } from '../../../components/PageState'
import { getTermsDoc, publishTerms, saveTermsDraft, SeorapOpsError } from '../../../lib/seorapOps'
import { tokens } from '../../../theme/admin'
import { kst } from './SeorapTermsPage'

// 서랍 약관 편집 (11-13). 왼쪽에서 고치고, 오른쪽에서 고객 화면을 미리 보고, 아래에서 지난 판을 본다.
// - 초안 저장은 고객 화면을 바꾸지 않는다. 게시 = 새 판이고 누르는 즉시 적용된다
// - 서랍 이용 동의는 게시할 때 다시 동의받을지를 반드시 고른다(기본값을 두지 않는다. 담당 부서의 판단을 받아 고르는 칸이다)
// - 게시한 판은 고치거나 지울 수 없다. 지난 판으로 돌아가려면 그 판을 편집 칸에 불러와 새 판으로 게시한다
// 저장·게시는 서버가 성공했다고 답했을 때만 화면에 반영한다

const today = () => new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10)
const problemText = (p: TermsProblem) => t(`terms.problem.${p}` as CopyKey)

// 고객 화면 미리보기: 서랍 휴대폰 폭. 동의는 시트 모양(제목·본문·버튼), 처리방침은 페이지 모양
function Preview({ doc, title, body }: { doc: TermsDoc; title: string; body: string }) {
  return (
    <Box sx={{ bgcolor: tokens.surface[100], borderRadius: tokens.radius.card, p: 1.5 }}>
      <Typography variant="body2" color="text.secondary" sx={{ fontSize: 13, mb: 1 }}>{t('terms.preview')}</Typography>
      <Box sx={{ maxWidth: 360, mx: 'auto', bgcolor: tokens.surface[0], border: `1px solid ${tokens.surface[300]}`, borderRadius: tokens.radius.card, p: 2 }}>
        <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 700, lineHeight: 1.4, wordBreak: 'keep-all', mb: 1.5 }}>{title || '…'}</Typography>
        {doc === 'owner_consent' ? (
          <>
            <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'pre-line', lineHeight: 1.7, wordBreak: 'keep-all' }}>{body}</Typography>
            <Box sx={{ mt: 2, py: 1.25, textAlign: 'center', borderRadius: tokens.radius.control, bgcolor: tokens.brand[900], color: tokens.surface[0], fontWeight: 600, fontSize: 14 }}>
              {t('terms.preview.button')}
            </Box>
          </>
        ) : <TermsMarkdown md={body} />}
      </Box>
    </Box>
  )
}

export default function SeorapTermsEditPage() {
  const { doc: param } = useParams()
  const doc = isTermsDoc(param) ? param : null
  const [state, setState] = useState<OpsTermsDocResponse | null>(null)
  const [loadError, setLoadError] = useState<number | null>(null)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  // 편집기(MDXEditor)는 처음 값만 읽는다. 서버 값이나 지난 판을 불러올 때마다 새로 띄운다
  const [loads, setLoads] = useState(0)
  const [busy, setBusy] = useState(false)
  const [problems, setProblems] = useState<TermsProblem[]>([])
  const [failure, setFailure] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const [reconsent, setReconsent] = useState<'changed' | 'typo' | null>(null)
  const [effectiveOn, setEffectiveOn] = useState(today())
  const [note, setNote] = useState('')
  const [viewing, setViewing] = useState<OpsTermsVersion | null>(null)

  const fill = (s: OpsTermsDocResponse) => {
    setState(s)
    const from = s.draft ?? s.versions[0] ?? { title: '', body: '' }
    setTitle(from.title)
    setBody(from.body)
    setLoads((n) => n + 1)
  }
  useEffect(() => {
    if (!doc) return
    getTermsDoc(doc).then(fill, (e: unknown) => setLoadError(e instanceof SeorapOpsError ? e.status : 0))
  }, [doc])

  if (!doc) return <ErrorBox message={t('terms.loadFailed')} />
  if (loadError !== null) return <ErrorBox message={t(loadError === 403 || loadError === 401 ? 'terms.forbidden' : 'terms.loadFailed')} />
  if (!state) return <Loading />

  const latest = state.versions[0] ?? null
  const next = (latest?.version ?? 0) + 1
  const name = t(`terms.doc.${doc}` as CopyKey)
  const isConsent = doc === 'owner_consent'
  const first = latest === null
  const textProblems = termsTextProblems(doc, { title, body })
  const sameAsLatest = !!latest && latest.title === title.trim() && latest.body === body.trim()
  const canPublish = note.trim() !== '' && (!isConsent || first || reconsent !== null) && (isConsent || effectiveOn !== '')

  const fail = (e: unknown) => {
    if (e instanceof SeorapOpsError && e.problems.length) setProblems(e.problems)
    else setFailure(true)
  }
  const save = async () => {
    setBusy(true); setFailure(false); setProblems([])
    try {
      fill(await saveTermsDraft(doc, title.trim(), body.trim()))
      setToast(t('terms.draftSaved'))
    } catch (e) { fail(e) } finally { setBusy(false) }
  }
  const openAsk = () => {
    setProblems([]); setFailure(false); setReconsent(null); setNote(''); setEffectiveOn(today()); setAsking(true)
  }
  const publish = async () => {
    if (!canPublish || busy) return
    setBusy(true)
    try {
      fill(await publishTerms({
        doc, title: title.trim(), body: body.trim(), changeNote: note.trim(),
        ...(isConsent ? { reconsent: first || reconsent === 'changed' } : { effectiveOn }),
      }))
      setToast(t('terms.published', { n: next }))
    } catch (e) { fail(e) } finally { setBusy(false); setAsking(false) }
  }
  const loadVersion = (v: OpsTermsVersion) => {
    setTitle(v.title); setBody(v.body); setLoads((n) => n + 1); setViewing(null); setProblems([])
    setToast(t('terms.loaded', { n: v.version }))
  }

  return (
    <Stack spacing={3}>
      <Stack spacing={0.5}>
        <Link component={RouterLink} to="/admin/counsel/seorap-terms" variant="body2">{t('terms.back')}</Link>
        <Stack direction="row" sx={{ alignItems: 'flex-start', gap: 1, flexWrap: 'wrap' }}>
          <Box sx={{ flexGrow: 1, minWidth: 0 }}>
            <Typography variant="h5" component="h1">{name}</Typography>
            <Typography variant="body2" color="text.secondary">
              {latest ? t('terms.status.published', { n: latest.version }) : t('terms.status.none')}
            </Typography>
            {state.draft && (
              <Typography variant="body2" color="text.secondary">{t('terms.status.draft', { who: state.draft.updatedBy, at: kst(state.draft.updatedAt) })}</Typography>
            )}
          </Box>
          <Button variant="outlined" disabled={busy || textProblems.length > 0} onClick={() => void save()}>{t('terms.saveDraft')}</Button>
          <Button variant="contained" disabled={busy || textProblems.length > 0 || sameAsLatest} onClick={openAsk}>{t('terms.publish', { n: next })}</Button>
        </Stack>
      </Stack>
      {failure && <Alert severity="error" onClose={() => setFailure(false)}>{t('terms.failed')}</Alert>}
      {problems.length > 0 && <Alert severity="warning" onClose={() => setProblems([])}>{problems.map(problemText).join(' · ')}</Alert>}

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1.4fr) minmax(0, 1fr)' }, gap: 2.5, alignItems: 'start' }}>
        <Stack spacing={2}>
          <TextField
            label={t('terms.field.title')} value={title} onChange={(e) => setTitle(e.target.value)}
            error={textProblems.includes('title')} helperText={`${[...title.trim()].length} / ${TERMS_LIMITS.title}`}
            slotProps={{ htmlInput: { maxLength: 80 } }}
          />
          {isConsent ? (
            <TextField
              label={t('terms.field.body')} value={body} onChange={(e) => setBody(e.target.value)} multiline minRows={14}
              error={textProblems.includes('body')} helperText={`${[...body.trim()].length} / ${TERMS_LIMITS.consentBody}`}
            />
          ) : (
            <MarkdownEditor
              key={loads} rich label={t('terms.field.body')} value={body} onChange={setBody} maxLength={TERMS_LIMITS.policyBody}
              error={textProblems.includes('body') ? t('terms.problem.body') : undefined}
            />
          )}
        </Stack>
        <Preview doc={doc} title={title.trim()} body={body} />
      </Box>

      <Box component="section" aria-labelledby="terms-history">
        <Typography id="terms-history" variant="subtitle1" component="h2" sx={{ fontWeight: 700, mb: 1 }}>{t('terms.history')}</Typography>
        {state.versions.length === 0 ? (
          <Box sx={{ border: `1px solid ${tokens.surface[300]}`, borderRadius: tokens.radius.card, px: 2, py: 3, textAlign: 'center' }}>
            <Typography variant="body2" color="text.secondary">{t('terms.history.empty')}</Typography>
          </Box>
        ) : (
          <TableContainer sx={{ border: `1px solid ${tokens.surface[300]}`, borderRadius: tokens.radius.card }}>
            <Table size="small" sx={{ minWidth: 720 }}>
              <TableHead>
                <TableRow>
                  <TableCell sx={{ width: 72 }}>{t('terms.history.version')}</TableCell>
                  <TableCell sx={{ width: 220 }}>{t('terms.history.published')}</TableCell>
                  <TableCell sx={{ width: 130 }}>{t(isConsent ? 'terms.history.reconsent' : 'terms.history.effectiveOn')}</TableCell>
                  <TableCell>{t('terms.history.note')}</TableCell>
                  <TableCell sx={{ width: 72 }} />
                </TableRow>
              </TableHead>
              <TableBody>
                {state.versions.map((v) => (
                  <TableRow key={v.version}>
                    <TableCell>{t('terms.version', { n: v.version })}</TableCell>
                    <TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>{`${v.publishedBy} · ${kst(v.publishedAt)}`}</TableCell>
                    <TableCell>{isConsent ? t(v.reconsent ? 'terms.reconsent.yes' : 'terms.reconsent.no') : v.effectiveOn}</TableCell>
                    <TableCell>{v.changeNote}</TableCell>
                    <TableCell>
                      <Button size="small" onClick={() => setViewing(v)} aria-label={`${t('terms.version', { n: v.version })} ${t('terms.history.view')}`}>{t('terms.history.view')}</Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Box>

      <Dialog open={asking} onClose={() => !busy && setAsking(false)} maxWidth="xs" fullWidth>
        <DialogTitle>{t('terms.ask', { n: next })}</DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            <Typography variant="body2" color="text.secondary">{t('terms.ask.immediately')}</Typography>
            {isConsent && first && <Typography variant="body2">{t('terms.ask.first')}</Typography>}
            {isConsent && !first && (
              <RadioGroup aria-label={t('terms.ask.choice')} value={reconsent ?? ''} onChange={(e) => setReconsent(e.target.value as 'changed' | 'typo')}>
                {(['changed', 'typo'] as const).map((k) => (
                  <FormControlLabel
                    key={k} value={k} control={<Radio />} sx={{ alignItems: 'flex-start', '& .MuiRadio-root': { pt: 0.5 } }}
                    label={(
                      <Box>
                        <Typography variant="body1">{t(`terms.ask.${k}`)}</Typography>
                        <Typography variant="body2" color="text.secondary">{t(`terms.ask.${k}.help`)}</Typography>
                      </Box>
                    )}
                  />
                ))}
              </RadioGroup>
            )}
            {!isConsent && (
              <TextField
                type="date" label={t('terms.ask.effectiveOn')} value={effectiveOn} onChange={(e) => setEffectiveOn(e.target.value)}
                slotProps={{ inputLabel: { shrink: true } }}
              />
            )}
            <TextField
              label={t('terms.ask.note')} placeholder={t('terms.ask.note.placeholder')} value={note} onChange={(e) => setNote(e.target.value)}
              slotProps={{ htmlInput: { maxLength: TERMS_LIMITS.changeNote }, inputLabel: { shrink: true } }}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAsking(false)} disabled={busy}>{t('terms.cancel')}</Button>
          <Button variant="contained" onClick={() => void publish()} disabled={busy || !canPublish}>{t('terms.ask.yes')}</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={viewing !== null} onClose={() => setViewing(null)} maxWidth="sm" fullWidth>
        {viewing && (
          <>
            <DialogTitle>{t('terms.view.title', { name, n: viewing.version })}</DialogTitle>
            <DialogContent dividers>
              <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 1.5 }}>{viewing.title}</Typography>
              {isConsent
                ? <Typography variant="body2" sx={{ whiteSpace: 'pre-line', lineHeight: 1.7 }}>{viewing.body}</Typography>
                : <TermsMarkdown md={viewing.body} />}
            </DialogContent>
            <DialogActions>
              <Button onClick={() => loadVersion(viewing)}>{t('terms.view.load')}</Button>
              <Button variant="contained" onClick={() => setViewing(null)}>{t('terms.view.close')}</Button>
            </DialogActions>
          </>
        )}
      </Dialog>
      <Snackbar open={toast !== null} autoHideDuration={5000} onClose={() => setToast(null)} message={toast ?? ''} />
    </Stack>
  )
}
