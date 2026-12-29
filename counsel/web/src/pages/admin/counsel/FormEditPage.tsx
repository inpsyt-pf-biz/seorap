import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, FormControlLabel, IconButton, MenuItem, Paper, Snackbar, Stack, Switch,
  TextField, Tooltip, Typography,
} from '@mui/material'
import CounselForm from '@seorap-web/components/CounselForm'
import CounselSteps from '@seorap-web/components/CounselSteps'
import { tokens as seorapTokens } from '@seorap-web/theme/seorap'
import {
  type Answers, type AvailabilityConfig, type AvailabilityHelp, type AvailabilityLabel, type FieldType, type FormDefinition, type FormField, type Provider,
  DEFAULT_AVAILABILITY, checkDefinition, fitAnswers, takesAnswer,
} from '@seorap-core/counselForm.ts'
import { t as seorapT } from '@seorap-core/copy.ko.ts'
import { hoursOf, kstToday, weekdaysOf } from '@counsel-core/booking.ts'
import { t, type CopyKey } from '@counsel-core/copy.ko.ts'
import { toCounselError, type CounselError } from '@counsel-core/errors.ts'
import {
  FIELD_TYPES, STANDARD_FIELDS, fieldTypeLabel, formErrorText, moveField, newField, nextRowId, parseSlot, previewProviders, slotText, standardFieldLabel,
  tidyDefinition,
  type FormTemplateDetail,
} from '@counsel-core/forms.ts'
import ChipListEditor from '../../../components/ChipListEditor'
import FieldLogic from './FieldLogic'
import { ErrorBox, Loading } from '../../../components/PageState'
import { duplicateFormTemplate, getFormTemplate, listCenters, publishFormTemplate, saveFormDraft } from '../../../lib/api'
import { hasCap, useSession } from '../../../shell/session'

const CONSENT_KINDS = ['third_party', 'sensitive', 'refund', 'other'] as const

function ChipSection({ label, help, children }: { label: string; help?: string; children: ReactNode }) {
  return (
    <Stack spacing={0.75}>
      <Typography variant="body2">{label}</Typography>
      {children}
      {help && <Typography variant="caption" color="text.secondary">{help}</Typography>}
    </Stack>
  )
}

// 글자 목록(선택지·상담 방식·연락 시간)을 배지로 편집. 예전 초안의 빈 줄은 배지로 보이지 않게 먼저 뺀다
function StringChips({ label, help, items, readOnly, onChange }: {
  label: string; help?: string; items: string[]; readOnly: boolean; onChange: (next: string[]) => void
}) {
  const list = items.filter((x) => x.trim())
  return (
    <ChipSection label={label} help={help}>
      <ChipListEditor items={list} readOnly={readOnly} placeholder={t('forms.edit.chipPlaceholder')}
        onAdd={(v) => onChange([...list, v])}
        onEdit={(i, v) => onChange(list.map((x, j) => (j === i ? v : x)))}
        onRemove={(i) => onChange(list.filter((_, j) => j !== i))} />
    </ChipSection>
  )
}

// 요일 줄·시간대 칸처럼 id 가 있는 줄을 배지로 편집. 고쳐도 id 는 그대로, 새 줄은 겹치지 않는 id. 최소 1개
function RowChips<R extends { id: string }>({ label, help, rows, prefix, toText, fromText, readOnly, onChange }: {
  label: string; help?: string; rows: R[]; prefix: string; readOnly: boolean
  toText: (r: R) => string; fromText: (v: string) => Omit<R, 'id'>; onChange: (next: R[]) => void
}) {
  const live = rows.filter((r) => toText(r).trim())
  return (
    <ChipSection label={label} help={help}>
      <ChipListEditor items={live.map(toText)} min={1} readOnly={readOnly} placeholder={t('forms.edit.chipPlaceholder')}
        onAdd={(v) => onChange([...live, { ...fromText(v), id: nextRowId(prefix, rows) } as R])}
        onEdit={(i, v) => onChange(live.map((r, j) => (j === i ? { ...r, ...fromText(v) } : r)))}
        onRemove={(i) => onChange(live.filter((_, j) => j !== i))} />
    </ChipSection>
  )
}

// 가능 시간대 문항의 요일·시간대·상담 방식·연락 시간과 그 질문 문구. 문구를 비우면 서랍 기본 문구가 보인다
function AvailabilityEditor({ a, readOnly, onChange }: {
  a: AvailabilityConfig; readOnly: boolean; onChange: (next: AvailabilityConfig) => void
}) {
  const set = (patch: Partial<AvailabilityConfig>) => onChange({ ...a, ...patch })
  const labelField = (k: AvailabilityLabel) => (
    <TextField size="small" label={t(`forms.edit.avail.${k}` as CopyKey)} value={a.labels?.[k] ?? ''} placeholder={seorapT(`form.avail.${k}`)}
      helperText={t('forms.edit.avail.defaultHint')} disabled={readOnly} slotProps={{ inputLabel: { shrink: true } }}
      onChange={(e) => set({ labels: { ...a.labels, [k]: e.target.value } })} />
  )
  // 질문 아래 작은 설명 (11-10). 비우면 설명 없음
  const helpField = (k: AvailabilityHelp) => (
    <TextField size="small" label={t('forms.edit.avail.help')} value={a.helps?.[k] ?? ''} disabled={readOnly} multiline minRows={1}
      slotProps={{ inputLabel: { shrink: true } }}
      onChange={(e) => set({ helps: { ...a.helps, [k]: e.target.value || undefined } })} />
  )
  // 센터 시간표에 옮길 수 없는 배지. 게시는 막지 않고 알려만 준다
  const unread = [...a.days.filter((d) => d.label.trim() && !weekdaysOf(d.label)).map((d) => d.label), ...a.slots.filter((s) => slotText(s).trim() && !hoursOf(s.label, s.hours)).map(slotText)]
  return (
    <Stack spacing={2} sx={{ p: 1.5, bgcolor: 'action.hover', borderRadius: 1 }}>
      <Typography variant="subtitle2">{t('forms.edit.avail.title')}</Typography>
      {labelField('pick')}
      <RowChips label={t('forms.edit.avail.days')} rows={a.days} prefix="d" readOnly={readOnly}
        toText={(d) => d.label} fromText={(v) => ({ label: v })} onChange={(days) => set({ days })} />
      <RowChips label={t('forms.edit.avail.slots')} help={t('forms.edit.avail.slotsHelp')} rows={a.slots} prefix="s" readOnly={readOnly}
        toText={slotText} fromText={parseSlot} onChange={(slots) => set({ slots })} />
      {unread.length > 0 && <Alert severity="info">{t('forms.edit.avail.unread', { list: unread.join(', ') })}</Alert>}
      <FormControlLabel label={t('forms.edit.avail.askStart')} disabled={readOnly}
        control={<Switch checked={a.askStartDate} onChange={(e) => set({ askStartDate: e.target.checked })} />} />
      {a.askStartDate && labelField('start')}
      {a.askStartDate && helpField('start')}
      <FormControlLabel label={t('forms.edit.avail.askWish')} disabled={readOnly}
        control={<Switch checked={!!a.askWishDate} onChange={(e) => set({ askWishDate: e.target.checked })} />} />
      {a.askWishDate && labelField('wish')}
      {a.askWishDate && helpField('wish')}
      {labelField('method')}
      {helpField('method')}
      <StringChips label={t('forms.edit.avail.methods')} help={t('forms.edit.avail.emptyHelp')} items={a.methods} readOnly={readOnly}
        onChange={(methods) => set({ methods })} />
      {labelField('contact')}
      {helpField('contact')}
      <StringChips label={t('forms.edit.avail.contactTimes')} help={t('forms.edit.avail.emptyHelp')} items={a.contactTimes} readOnly={readOnly}
        onChange={(contactTimes) => set({ contactTimes })} />
    </Stack>
  )
}

function FieldCard({ f, index, count, readOnly, earlier, onChange, onMove, onRemove }: {
  f: FormField; index: number; count: number; readOnly: boolean; earlier: FormField[]
  onChange: (next: FormField) => void; onMove: (delta: -1 | 1) => void; onRemove: () => void
}) {
  const set = (patch: Partial<FormField>) => onChange({ ...f, ...patch })
  const input = takesAnswer(f)
  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Stack spacing={1.5}>
        <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
          <Chip size="small" label={t(fieldTypeLabel(f.type))} />
          <Typography variant="caption" color="text.secondary">{f.id}</Typography>
          <Box sx={{ flexGrow: 1 }} />
          {!readOnly && (
            <>
              <Tooltip title={t('forms.edit.up')}><span><IconButton size="small" disabled={index === 0} onClick={() => onMove(-1)} aria-label={t('forms.edit.up')}>↑</IconButton></span></Tooltip>
              <Tooltip title={t('forms.edit.down')}><span><IconButton size="small" disabled={index === count - 1} onClick={() => onMove(1)} aria-label={t('forms.edit.down')}>↓</IconButton></span></Tooltip>
              <Button size="small" color="error" onClick={onRemove}>{t('forms.edit.remove')}</Button>
            </>
          )}
        </Stack>
        <TextField size="small" label={t('forms.edit.label')} value={f.label} disabled={readOnly} onChange={(e) => set({ label: e.target.value })} />
        <TextField size="small" label={t('forms.edit.help')} value={f.help ?? ''} disabled={readOnly} multiline minRows={1}
          onChange={(e) => set({ help: e.target.value })} />
        {(f.type === 'short' || f.type === 'long') && (
          <TextField size="small" label={t('forms.edit.placeholder')} helperText={t('forms.edit.placeholderHelp')} value={f.placeholder ?? ''} disabled={readOnly}
            onChange={(e) => set({ placeholder: e.target.value || undefined })} />
        )}
        {f.type === 'providers' && <Typography variant="caption" color="text.secondary">{t('forms.edit.providersHelp')}</Typography>}
        {(f.type === 'single' || f.type === 'multi') && (
          <StringChips label={t('forms.edit.options')} items={f.options ?? []} readOnly={readOnly} onChange={(options) => set({ options })} />
        )}
        {f.type === 'consent' && (
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
            <TextField size="small" select label={t('forms.edit.consentKind')} value={f.consentKind ?? 'other'} disabled={readOnly} sx={{ minWidth: 160 }}
              onChange={(e) => set({ consentKind: e.target.value as FormField['consentKind'] })}>
              {CONSENT_KINDS.map((k) => <MenuItem key={k} value={k}>{t(`forms.edit.consent.${k}` as CopyKey)}</MenuItem>)}
            </TextField>
            <TextField size="small" label={t('forms.edit.consentOption')} value={f.options?.[0] ?? ''} disabled={readOnly} sx={{ flexGrow: 1 }}
              onChange={(e) => set({ options: e.target.value ? [e.target.value] : undefined })} />
          </Stack>
        )}
        {f.type === 'availability' && (
          <AvailabilityEditor a={f.availability ?? DEFAULT_AVAILABILITY} readOnly={readOnly} onChange={(availability) => set({ availability })} />
        )}
        {input && f.type !== 'consent' && <FieldLogic f={f} earlier={earlier} readOnly={readOnly} onChange={set} />}
        {input && (
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { sm: 'center' } }}>
            <FormControlLabel label={t('forms.edit.required')} disabled={readOnly}
              control={<Switch checked={!!f.required} onChange={(e) => set({ required: e.target.checked })} />} />
            {f.type !== 'consent' && (
              <>
                <Tooltip title={t('forms.edit.sensitiveHelp')}>
                  <FormControlLabel label={t('forms.edit.sensitive')} disabled={readOnly}
                    control={<Switch checked={!!f.sensitive} onChange={(e) => set({ sensitive: e.target.checked })} />} />
                </Tooltip>
                <TextField size="small" select label={t('forms.edit.mapsTo')} value={f.mapsTo ?? ''} disabled={readOnly} sx={{ minWidth: 220 }}
                  helperText={f.type === 'availability' && f.mapsTo !== 'preferred_schedule' ? t('forms.edit.avail.unlinked') : undefined}
                  onChange={(e) => set({ mapsTo: (e.target.value || null) as FormField['mapsTo'] })}>
                  <MenuItem value="">{t('forms.edit.mapsToNone')}</MenuItem>
                  {STANDARD_FIELDS.map((s) => <MenuItem key={s} value={s}>{t(standardFieldLabel(s))}</MenuItem>)}
                </TextField>
              </>
            )}
          </Stack>
        )}
      </Stack>
    </Paper>
  )
}

// 신청서 템플릿 편집 (서랍 B2). 왼쪽에서 고치고 오른쪽에서 서랍과 같은 부품으로 미리 본다.
// [초안 저장]은 언제든, [게시]는 문제가 없을 때만. 게시한 판은 고치지 않고 다시 게시하면 새 판이 된다.
export default function FormEditPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { state } = useSession()
  const readOnly = !hasCap(state, 'form.manage')
  const [tpl, setTpl] = useState<FormTemplateDetail | null>(null)
  const [name, setName] = useState('')
  const [draft, setDraft] = useState<FormDefinition | null>(null)
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState<CounselError | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  // 복제 창에 넣을 새 이름 (null 이면 창이 닫혀 있다)
  const [copyName, setCopyName] = useState<string | null>(null)
  const [copyError, setCopyError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [addType, setAddType] = useState<FieldType>('short')
  const [preview, setPreview] = useState<Answers>({})
  // 미리보기 모양: 서랍 고객 화면과 같은 단계형(기본) / 한눈에 보는 한 장
  const [previewSteps, setPreviewSteps] = useState(true)
  // 미리보기의 "제공받는 업체 정보" (서랍이 받는 목록과 같은 규칙). 못 불러오면 0곳으로 보인다
  const [providers, setProviders] = useState<Provider[]>([])
  useEffect(() => { listCenters().then((cs) => setProviders(previewProviders(cs)), () => {}) }, [])

  const apply = (d: FormTemplateDetail) => { setTpl(d); setName(d.name); setDraft(d.draft); setDirty(false) }
  useEffect(() => { getFormTemplate(id).then(apply, (e: unknown) => setError(toCounselError(e))) }, [id])

  const problems = useMemo(() => {
    if (!draft) return []
    const list: CopyKey[] = checkDefinition(tidyDefinition(draft)).map((p) => `forms.problem.${p.problem}` as CopyKey)
    if (draft.fields.length === 0) list.push('forms.problem.no_fields')
    return [...new Set(list)]
  }, [draft])

  if (error && !tpl) return <ErrorBox message={formErrorText(error)} />
  if (!tpl || !draft) return <Loading />

  // 고른 뒤에 없앤 질문이나 배지의 답은 미리보기에 넘기지 않는다. 남아 있으면 지울 곳이 없어 더 넘어가지 못한다
  const shown = fitAnswers(draft, preview, kstToday(new Date()))
  const change = (next: FormDefinition) => { setDraft(next); setDirty(true) }
  const setField = (i: number, f: FormField) => change({ ...draft, fields: draft.fields.map((x, j) => (j === i ? f : x)) })

  const save = async (def: FormDefinition) => {
    const v = await saveFormDraft(id, tpl.version, name.trim(), def)
    setTpl({ ...tpl, name: name.trim(), draft: def, version: v }); setDraft(def); setDirty(false)
    return v
  }
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError(null)
    try { await fn() } catch (e) { setError(toCounselError(e)) } finally { setBusy(false) }
  }
  const onSave = () => run(async () => { await save(draft); setToast(t('forms.edit.saved')) })
  const onDuplicate = async () => {
    if (!copyName?.trim()) return
    setBusy(true); setCopyError(null)
    try {
      const newId = await duplicateFormTemplate(id, copyName.trim())
      setCopyName(null)
      navigate(`/admin/counsel/forms/${newId}`)
    } catch (e) {
      const ce = toCounselError(e)
      setCopyError(formErrorText(ce))
    } finally { setBusy(false) }
  }
  const onPublish = () => run(async () => {
    setConfirm(false)
    // 게시는 저장된 초안을 굳히므로, 정리한 초안을 먼저 저장한다
    const v = await save(tidyDefinition(draft))
    const n = await publishFormTemplate(id, v)
    apply(await getFormTemplate(id))
    setToast(t('forms.edit.published', { n }))
  })

  return (
    <Stack spacing={2}>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Button onClick={() => navigate('/admin/counsel/forms')}>←</Button>
        <TextField size="small" value={name} disabled={readOnly} onChange={(e) => { setName(e.target.value); setDirty(true) }}
          slotProps={{ htmlInput: { maxLength: 100, 'aria-label': t('forms.col.name') } }} sx={{ minWidth: 280 }} />
        <Chip label={tpl.published_version ? t('forms.publishedVersion', { n: tpl.published_version }) : t('forms.notPublished')} />
        {dirty && <Typography variant="caption" color="warning.main">{t('forms.edit.unsaved')}</Typography>}
        <Box sx={{ flexGrow: 1 }} />
        {!readOnly && (
          <>
            <Button variant="text" disabled={busy} onClick={() => { setCopyError(null); setCopyName(t('forms.copyName', { name: tpl.name })) }}>{t('forms.duplicate')}</Button>
            <Button variant="outlined" disabled={busy || !dirty} onClick={onSave}>{t('forms.edit.save')}</Button>
            <Button variant="contained" disabled={busy || problems.length > 0} onClick={() => setConfirm(true)}>{t('forms.edit.publish')}</Button>
          </>
        )}
      </Stack>
      {readOnly && <Alert severity="info">{t('forms.edit.readOnly')}</Alert>}
      {error && <ErrorBox message={formErrorText(error)} />}
      {problems.length > 0 && !readOnly && (
        <Alert severity="warning">
          <Typography variant="body2" sx={{ fontWeight: 700 }}>{t('forms.edit.problems')}</Typography>
          {problems.map((p) => <Typography key={p} variant="body2">· {t(p)}</Typography>)}
        </Alert>
      )}

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) 420px' }, gap: 3, alignItems: 'start' }}>
        <Stack spacing={2}>
          <TextField label={t('forms.edit.intro')} helperText={t('forms.edit.introHelp')} value={draft.intro} disabled={readOnly} multiline minRows={2}
            onChange={(e) => change({ ...draft, intro: e.target.value })} />
          <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>{t('forms.edit.fields')}</Typography>
          {draft.fields.map((f, i) => (
            <FieldCard key={f.id} f={f} index={i} count={draft.fields.length} readOnly={readOnly}
              earlier={draft.fields.slice(0, i).filter(takesAnswer)}
              onChange={(next) => setField(i, next)}
              onMove={(delta) => change({ ...draft, fields: moveField(draft.fields, i, delta) })}
              onRemove={() => change({ ...draft, fields: draft.fields.filter((_, j) => j !== i) })} />
          ))}
          {!readOnly && (
            <Stack direction="row" spacing={1}>
              <TextField size="small" select value={addType} onChange={(e) => setAddType(e.target.value as FieldType)} sx={{ minWidth: 180 }}
                slotProps={{ htmlInput: { 'aria-label': t('forms.edit.add') } }}>
                {FIELD_TYPES.map((ft) => <MenuItem key={ft} value={ft}>{t(fieldTypeLabel(ft))}</MenuItem>)}
              </TextField>
              <Button variant="outlined" onClick={() => change({ ...draft, fields: [...draft.fields, newField(addType, draft.fields)] })}>
                {t('forms.edit.add')}
              </Button>
            </Stack>
          )}
        </Stack>

        <Box sx={{ position: { lg: 'sticky' }, top: 16 }}>
          <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
            <Typography variant="subtitle2" color="text.secondary">{t('forms.edit.preview')}</Typography>
            <Stack direction="row" spacing={0.5}>
              {([true, false] as const).map((steps) => (
                <Chip key={String(steps)} size="small" label={t(steps ? 'forms.edit.previewSteps' : 'forms.edit.previewPage')}
                  color={previewSteps === steps ? 'primary' : 'default'} variant={previewSteps === steps ? 'filled' : 'outlined'}
                  aria-pressed={previewSteps === steps} onClick={() => setPreviewSteps(steps)} />
              ))}
            </Stack>
          </Stack>
          <Paper variant="outlined" sx={{ p: 2, maxHeight: { lg: 'calc(100vh - 120px)' }, overflowY: 'auto', bgcolor: seorapTokens.surface.page }}>
            <Paper sx={{ p: 2 }}>
              {previewSteps
                ? <CounselSteps definition={draft} value={shown} onChange={setPreview} onSubmit={() => {}} providers={providers} preview minHeight={560} />
                : <CounselForm definition={draft} value={shown} onChange={setPreview} providers={providers} />}
            </Paper>
          </Paper>
        </Box>
      </Box>

      <Dialog open={confirm} onClose={() => setConfirm(false)} fullWidth maxWidth="xs">
        <DialogContent><Typography>{t('forms.edit.publishConfirm', { n: (tpl.published_version ?? 0) + 1 })}</Typography></DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirm(false)}>{t('form.cancel')}</Button>
          <Button variant="contained" disabled={busy} onClick={onPublish}>{t('forms.edit.publish')}</Button>
        </DialogActions>
      </Dialog>
      <Dialog open={copyName !== null} onClose={() => setCopyName(null)} fullWidth maxWidth="xs">
        <DialogContent>
          <Stack spacing={2}>
            <Typography variant="h6">{t('forms.duplicateTitle')}</Typography>
            <Typography variant="body2" color="text.secondary">{t('forms.duplicateHelp')}</Typography>
            {dirty && <Alert severity="warning">{t('forms.duplicateUnsaved')}</Alert>}
            <TextField autoFocus fullWidth label={t('forms.createName')} value={copyName ?? ''} onChange={(e) => setCopyName(e.target.value)}
              error={!!copyError} helperText={copyError ?? undefined} slotProps={{ htmlInput: { maxLength: 100 } }} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCopyName(null)}>{t('form.cancel')}</Button>
          <Button variant="contained" disabled={busy || !copyName?.trim()} onClick={onDuplicate}>{t('forms.duplicate')}</Button>
        </DialogActions>
      </Dialog>
      <Snackbar open={!!toast} autoHideDuration={3000} onClose={() => setToast(null)} message={toast} />
    </Stack>
  )
}
