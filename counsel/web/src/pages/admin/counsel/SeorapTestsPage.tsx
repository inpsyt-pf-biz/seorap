import { useEffect, useState } from 'react'
import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Snackbar, Stack, Switch,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography,
} from '@mui/material'
import type { OpsTestRow, OpsTestsResponse } from '@seorap-core/apiTypes.ts'
import { LABEL_LEN_MAX, LABELS_MAX, type TestSettingInput } from '@seorap-core/testSettings.ts'
import { t } from '@counsel-core/copy.ko.ts'
import { ErrorBox, Loading } from '../../../components/PageState'
import { getTests, saveTest, SeorapOpsError } from '../../../lib/seorapOps'
import { tokens } from '../../../theme/admin'
import { kst } from './SeorapTermsPage'

// 서랍 검사 설정 (12-01, Works-archive 01-plan §0 11-17 · 12-01). 검사마다 고객 서랍에 보일 버튼과 전달 호칭을 정한다.
// 목록은 발송권이 생길 때 저절로 채워진다. 담당자는 기본값(둘 다 켬)이 맞지 않는 검사만 고친다
// - 스위치는 확인 창을 거쳐 저장하고, 저장에 성공했을 때만 바뀐다
// - 켜진 것이 하나뿐이면 그 스위치는 누를 수 없다 (서버도 둘 다 끄기를 거부한다)

type Col = 'launch' | 'forward'
type Ask = { kind: 'switch'; test: OpsTestRow; col: Col; on: boolean } | { kind: 'labels'; test: OpsTestRow }

const BUTTON: Record<Col, string> = { launch: '실시하기', forward: '전달하기' }
const inputOf = (r: OpsTestRow): TestSettingInput => ({
  testItemId: r.testItemId, allowLaunch: r.allowLaunch, allowForward: r.allowForward, recipientLabels: r.recipientLabels,
})
const allowed = (r: OpsTestRow, col: Col) => (col === 'launch' ? r.allowLaunch : r.allowForward)
const splitLabels = (s: string) => [...new Set(s.split(',').map((x) => x.trim()).filter(Boolean))]

export default function SeorapTestsPage() {
  const [list, setList] = useState<OpsTestsResponse | null>(null)
  const [loadError, setLoadError] = useState<number | null>(null)
  const [ask, setAsk] = useState<Ask | null>(null)
  const [labelsText, setLabelsText] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState(false)
  const [saved, setSaved] = useState<string | null>(null)

  useEffect(() => {
    getTests().then(setList, (e: unknown) => setLoadError(e instanceof SeorapOpsError ? e.status : 0))
  }, [])
  if (loadError !== null) return <ErrorBox message={t(loadError === 403 || loadError === 401 ? 'terms.forbidden' : 'terms.loadFailed')} />
  if (!list) return <Loading />

  const save = async (test: OpsTestRow, input: TestSettingInput) => {
    setBusy(true)
    setFailure(false)
    try {
      setList(await saveTest(input))
      setSaved(t('tests.saved', { name: test.testName }))
      setAsk(null)
    } catch {
      // 저장하지 못하면 화면 값을 바꾸지 않는다 (목록은 서버가 준 것만 그린다)
      setFailure(true)
      setAsk(null)
    } finally {
      setBusy(false)
    }
  }
  const confirm = () => {
    if (!ask) return
    if (ask.kind === 'switch') {
      const base = inputOf(ask.test)
      void save(ask.test, ask.col === 'launch' ? { ...base, allowLaunch: ask.on } : { ...base, allowForward: ask.on })
    } else {
      void save(ask.test, { ...inputOf(ask.test), recipientLabels: splitLabels(labelsText) })
    }
  }
  const pendingLabels = ask?.kind === 'labels' ? splitLabels(labelsText) : []
  const labelsInvalid = pendingLabels.length > LABELS_MAX || pendingLabels.some((l) => l.length > LABEL_LEN_MAX)

  return (
    <Stack spacing={2.5}>
      <Stack spacing={0.5}>
        <Typography variant="h5" component="h1">{t('tests.title')}</Typography>
        <Typography variant="body2" color="text.secondary">{t('tests.intro')}</Typography>
        <Typography variant="body2" color="text.secondary">{t('tests.introAuto')}</Typography>
      </Stack>
      {failure && <Alert severity="error" onClose={() => setFailure(false)}>{t('tests.failed')}</Alert>}
      <TableContainer sx={{ border: `1px solid ${tokens.surface[300]}`, borderRadius: tokens.radius.card }}>
        <Table>
          <TableHead>
            <TableRow>
              <TableCell>{t('tests.col.test')}</TableCell>
              <TableCell>{t('tests.col.launch')}</TableCell>
              <TableCell>{t('tests.col.forward')}</TableCell>
              <TableCell>{t('tests.col.labels')}</TableCell>
              <TableCell>{t('tests.col.changed')}</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {list.tests.length === 0 && (
              <TableRow><TableCell colSpan={5} sx={{ color: 'text.secondary' }}>{t('tests.empty')}</TableCell></TableRow>
            )}
            {list.tests.map((r) => {
              const onlyOne = r.allowLaunch !== r.allowForward
              const cell = (col: Col) => {
                const on = allowed(r, col)
                const locked = onlyOne && on
                return (
                  <TableCell>
                    <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
                      <Switch
                        checked={on} disabled={locked || busy}
                        slotProps={{ input: { role: 'switch', 'aria-label': t(`tests.col.${col}`) } }}
                        onChange={() => setAsk({ kind: 'switch', test: r, col, on: !on })}
                      />
                      <Box component="span" sx={{ fontSize: 13, color: on ? 'text.primary' : 'text.secondary' }}>{t(on ? 'tests.on' : 'tests.off')}</Box>
                    </Stack>
                    {locked && <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>{t('tests.keepOne')}</Typography>}
                  </TableCell>
                )
              }
              return (
                <TableRow key={r.testItemId}>
                  <TableCell>
                    <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                      <Box component="span" sx={{ fontWeight: 600 }}>{r.testName}</Box>
                      {r.updatedAt === null && <Chip size="small" variant="outlined" label={t('tests.new')} />}
                    </Stack>
                    <Typography sx={{ fontSize: 13, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{r.testItemId}</Typography>
                  </TableCell>
                  {cell('launch')}
                  {cell('forward')}
                  <TableCell>
                    {r.allowForward
                      ? (
                        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                          <Box component="span" sx={{ color: r.recipientLabels.length ? 'text.primary' : 'text.secondary' }}>
                            {r.recipientLabels.length ? r.recipientLabels.join(' · ') : t('tests.labels.none')}
                          </Box>
                          <Button
                            size="small" disabled={busy}
                            onClick={() => { setLabelsText(r.recipientLabels.join(', ')); setAsk({ kind: 'labels', test: r }) }}
                          >
                            {t('tests.labels.edit')}
                          </Button>
                        </Stack>
                      )
                      : <Box component="span" sx={{ color: 'text.secondary' }}>{t('tests.labels.forwardOff')}</Box>}
                  </TableCell>
                  <TableCell sx={{ fontVariantNumeric: 'tabular-nums', color: r.updatedAt ? 'text.primary' : 'text.secondary' }}>
                    {r.updatedAt ? t('tests.changed', { at: kst(r.updatedAt).slice(5, 10), who: r.updatedBy ?? '' }) : t('tests.neverChanged')}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </TableContainer>

      <Dialog open={ask !== null} onClose={() => !busy && setAsk(null)} maxWidth="xs" fullWidth>
        {ask?.kind === 'switch' && (
          <>
            <DialogTitle>{t(ask.on ? 'tests.ask.on' : 'tests.ask.off', { name: ask.test.testName, button: BUTTON[ask.col] })}</DialogTitle>
            <DialogContent>
              <Typography variant="body2">
                {t(ask.on ? 'tests.confirm.on' : 'tests.confirm.off', { n: ask.test.unusedCount, button: BUTTON[ask.col] })}
              </Typography>
              {!ask.on && (
                <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                  {t(ask.col === 'forward' ? 'tests.confirm.forwardOffKeep' : 'tests.confirm.launchOffKeep')}
                </Typography>
              )}
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setAsk(null)} disabled={busy}>{t('tests.cancel')}</Button>
              <Button variant="contained" onClick={confirm} disabled={busy}>{t(ask.on ? 'tests.do.on' : 'tests.do.off')}</Button>
            </DialogActions>
          </>
        )}
        {ask?.kind === 'labels' && (
          <>
            <DialogTitle>{t('tests.labels.title', { name: ask.test.testName })}</DialogTitle>
            <DialogContent>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>{t('tests.labels.help')}</Typography>
              <TextField
                fullWidth autoFocus label={t('tests.labels.field')} value={labelsText} placeholder="연인, 배우자"
                onChange={(e) => setLabelsText(e.target.value)} error={labelsInvalid}
                helperText={t('tests.labels.limit', { max: LABELS_MAX, len: LABEL_LEN_MAX })}
              />
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setAsk(null)} disabled={busy}>{t('tests.cancel')}</Button>
              <Button variant="contained" onClick={confirm} disabled={busy || labelsInvalid}>{t('tests.save')}</Button>
            </DialogActions>
          </>
        )}
      </Dialog>
      <Snackbar open={saved !== null} autoHideDuration={3000} onClose={() => setSaved(null)} message={saved ?? ''} />
    </Stack>
  )
}
