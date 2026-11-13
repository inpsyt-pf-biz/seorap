import { useEffect, useState } from 'react'
import {
  Alert, Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Divider, Snackbar, Stack, Switch,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography,
} from '@mui/material'
import type { OpsEmergencyRow, OpsStateResponse, OpsSwitch, OpsSwitchKey } from '@seorap-core/apiTypes.ts'
import { t, type CopyKey } from '@counsel-core/copy.ko.ts'
import { ErrorBox, Loading } from '../../../components/PageState'
import { getOpsState, markEmergencySent, SeorapOpsError, setOpsSwitch } from '../../../lib/seorapOps'
import { tokens } from '../../../theme/admin'

// 서랍 운영 = 퇴로 화면 (11-11, 서랍 core/ops.ts). 서랍에 문제가 생기면 여기서 멈추고, 인싸이트 어드민의 기존 수기 발송으로 넘긴다.
// - 스위치 둘: 새 링크 발송 정지(이미 받은 고객은 계속 쓴다) · 고객 화면 점검(서랍 자체가 고장 났을 때만)
// - 비상 발송 목록: 아직 코드를 받지 못한 주문. 고객 이름·번호는 없다(주문번호로 인싸이트 어드민에서 찾는다)
// - 비상 발송함 표시: 수기로 코드를 보낸 주문. 서랍을 다시 켜도 그 주문에는 링크를 보내지 않는다
// 바꾸는 일은 모두 확인 창을 거치고, 서버가 성공했다고 답했을 때만 화면을 바꾼다

const kst = (iso: string) => new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ')
const stateLabel = (s: OpsEmergencyRow['state']) => t(s === 'unsent' ? 'ops.state.unsent' : 'ops.state.unopened')

// 엑셀로 여는 목록. BOM 을 붙여 한글이 깨지지 않게 하고, 긴 번호는 ="…" 로 넣어 숫자(지수 표기)로 바뀌지 않게 한다
export function emergencyCsv(rows: OpsEmergencyRow[]): string {
  const text = (s: string) => `"${s.replace(/"/g, '""')}"`
  const no = (s: string) => `="${s.replace(/"/g, '')}"`
  const head = [t('ops.col.orderNo'), t('ops.col.productOrderNo'), t('ops.col.product'), t('ops.col.quantity'), t('ops.col.paidAt'), t('ops.col.state')].join(',')
  const lines = rows.map((r) => [
    no(r.orderNo), r.productOrderNos.map(no).join(' '), text(r.productNames.join(' / ')), r.quantity, kst(r.paidAt), stateLabel(r.state),
  ].join(','))
  return `﻿${[head, ...lines].join('\r\n')}`
}

function download(rows: OpsEmergencyRow[]) {
  const url = URL.createObjectURL(new Blob([emergencyCsv(rows)], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `seorap-emergency-${kst(new Date().toISOString()).slice(0, 10)}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

type SwitchDef = { key: OpsSwitchKey; pick: (s: OpsStateResponse) => OpsSwitch; title: CopyKey; help: CopyKey; confirmOn: CopyKey; confirmOff: CopyKey }
const SWITCHES: SwitchDef[] = [
  { key: 'link_send_paused', pick: (s) => s.linkSendPaused, title: 'ops.pause.title', help: 'ops.pause.help', confirmOn: 'ops.pause.confirmOn', confirmOff: 'ops.pause.confirmOff' },
  { key: 'maintenance_mode', pick: (s) => s.maintenanceMode, title: 'ops.maint.title', help: 'ops.maint.help', confirmOn: 'ops.maint.confirmOn', confirmOff: 'ops.maint.confirmOff' },
]

type Ask = { kind: 'switch'; def: SwitchDef; on: boolean } | { kind: 'mark'; ids: string[] }

export default function SeorapOpsPage() {
  const [state, setState] = useState<OpsStateResponse | null>(null)
  const [loadError, setLoadError] = useState<number | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [ask, setAsk] = useState<Ask | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState(false)
  const [toast, setToast] = useState<string | null>(null)

  useEffect(() => {
    getOpsState().then(setState, (e: unknown) => setLoadError(e instanceof SeorapOpsError ? e.status : 0))
  }, [])
  if (loadError !== null) return <ErrorBox message={t(loadError === 403 || loadError === 401 ? 'ops.forbidden' : 'ops.loadFailed')} />
  if (!state) return <Loading />

  const rows = state.emergency
  const allPicked = rows.length > 0 && rows.every((r) => picked.has(r.orderId))
  const toggle = (id: string) => setPicked((p) => {
    const n = new Set(p)
    if (n.has(id)) n.delete(id)
    else n.add(id)
    return n
  })

  // 서버가 성공했다고 답한 뒤에만 화면을 바꾼다. 실패하면 그대로 두고 알린다
  const confirm = async () => {
    if (!ask || busy) return
    setBusy(true); setFailure(false)
    try {
      if (ask.kind === 'switch') {
        setState(await setOpsSwitch(ask.def.key, ask.on))
        setToast(t(ask.on ? 'ops.switched.on' : 'ops.switched.off', { name: t(ask.def.title) }))
      } else {
        const { marked, ...next } = await markEmergencySent(ask.ids)
        setState(next)
        setPicked(new Set())
        setToast(t('ops.marked', { n: marked }))
      }
    } catch {
      setFailure(true)
    } finally {
      setBusy(false); setAsk(null)
    }
  }

  return (
    <Stack spacing={3}>
      <Stack spacing={0.5}>
        <Typography variant="h5" component="h1">{t('ops.title')}</Typography>
        <Typography variant="body2" color="text.secondary">{t('ops.intro')}</Typography>
      </Stack>
      {failure && <Alert severity="error" onClose={() => setFailure(false)}>{t('ops.failed')}</Alert>}

      <Box component="section" aria-labelledby="ops-switches">
        <Typography id="ops-switches" variant="subtitle1" component="h2" sx={{ fontWeight: 700, mb: 1 }}>{t('ops.switches')}</Typography>
        <Box sx={{ border: `1px solid ${tokens.surface[300]}`, borderRadius: tokens.radius.card }}>
          {SWITCHES.map((def, i) => {
            const sw = def.pick(state)
            return (
              <Box key={def.key}>
                {i > 0 && <Divider />}
                <Stack direction="row" spacing={2} sx={{ alignItems: 'center', px: 2, py: 1.5 }}>
                  <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                    <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                      <Typography variant="body1" sx={{ fontWeight: 600 }}>{t(def.title)}</Typography>
                      <Chip size="small" label={t(sw.on ? 'ops.on' : 'ops.off')} color={sw.on ? 'warning' : 'default'} variant={sw.on ? 'filled' : 'outlined'} />
                    </Stack>
                    <Typography variant="body2" color="text.secondary">{t(def.help)}</Typography>
                    {sw.updatedAt && (
                      <Typography variant="body2" color="text.secondary" sx={{ fontSize: 13 }}>
                        {t('ops.changedBy', { who: sw.updatedBy ?? '', at: kst(sw.updatedAt) })}
                      </Typography>
                    )}
                  </Box>
                  <Switch
                    checked={sw.on} disabled={busy} onChange={() => setAsk({ kind: 'switch', def, on: !sw.on })}
                    slotProps={{ input: { role: 'switch', 'aria-label': t(def.title) } }}
                  />
                </Stack>
              </Box>
            )
          })}
        </Box>
      </Box>

      <Box component="section" aria-labelledby="ops-emergency">
        <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-end', justifyContent: 'space-between', flexWrap: 'wrap', mb: 1 }}>
          <Stack spacing={0.25}>
            <Typography id="ops-emergency" variant="subtitle1" component="h2" sx={{ fontWeight: 700 }}>{t('ops.emergency', { n: rows.length })}</Typography>
            <Typography variant="body2" color="text.secondary">{t('ops.emergency.help')}</Typography>
          </Stack>
          <Stack direction="row" spacing={1}>
            <Button variant="outlined" disabled={rows.length === 0} onClick={() => download(rows)}>{t('ops.download')}</Button>
            <Button variant="contained" disabled={picked.size === 0 || busy} onClick={() => setAsk({ kind: 'mark', ids: rows.filter((r) => picked.has(r.orderId)).map((r) => r.orderId) })}>
              {t('ops.mark')}
            </Button>
          </Stack>
        </Stack>
        {rows.length === 0 ? (
          <Box sx={{ border: `1px solid ${tokens.surface[300]}`, borderRadius: tokens.radius.card, px: 2, py: 4, textAlign: 'center' }}>
            <Typography variant="body2" color="text.secondary">{t('ops.empty')}</Typography>
          </Box>
        ) : (
          <TableContainer sx={{ border: `1px solid ${tokens.surface[300]}`, borderRadius: tokens.radius.card }}>
            <Table size="small" sx={{ minWidth: 860 }}>
              <TableHead>
                <TableRow>
                  <TableCell padding="checkbox">
                    <Checkbox
                      checked={allPicked} indeterminate={picked.size > 0 && !allPicked}
                      onChange={() => setPicked(allPicked ? new Set() : new Set(rows.map((r) => r.orderId)))}
                      slotProps={{ input: { 'aria-label': t('ops.pickAll') } }}
                    />
                  </TableCell>
                  <TableCell>{t('ops.col.orderNo')}</TableCell>
                  <TableCell>{t('ops.col.productOrderNo')}</TableCell>
                  <TableCell>{t('ops.col.product')}</TableCell>
                  <TableCell align="right">{t('ops.col.quantity')}</TableCell>
                  <TableCell>{t('ops.col.paidAt')}</TableCell>
                  <TableCell>{t('ops.col.state')}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.orderId} hover selected={picked.has(r.orderId)}>
                    <TableCell padding="checkbox">
                      <Checkbox checked={picked.has(r.orderId)} onChange={() => toggle(r.orderId)} slotProps={{ input: { 'aria-label': r.orderNo } }} />
                    </TableCell>
                    <TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>
                      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                        <span>{r.orderNo}</span>
                        {r.isTest && <Chip size="small" variant="outlined" label={t('ops.test')} />}
                      </Stack>
                    </TableCell>
                    <TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>{r.productOrderNos.join(', ')}</TableCell>
                    <TableCell>{r.productNames.join(' / ')}</TableCell>
                    <TableCell align="right">{r.quantity}</TableCell>
                    <TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>{kst(r.paidAt)}</TableCell>
                    <TableCell>{stateLabel(r.state)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Box>

      <Dialog open={ask !== null} onClose={() => !busy && setAsk(null)} maxWidth="xs" fullWidth>
        {ask && (
          <>
            <DialogTitle>
              {ask.kind === 'switch' ? t(ask.on ? 'ops.ask.on' : 'ops.ask.off', { name: t(ask.def.title) }) : t('ops.mark.ask', { n: ask.ids.length })}
            </DialogTitle>
            <DialogContent>
              <Typography variant="body2" sx={{ whiteSpace: 'pre-line' }}>
                {ask.kind === 'switch' ? t(ask.on ? ask.def.confirmOn : ask.def.confirmOff) : t('ops.mark.confirm')}
              </Typography>
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setAsk(null)} disabled={busy}>{t('ops.cancel')}</Button>
              <Button variant="contained" onClick={() => void confirm()} disabled={busy}>
                {ask.kind === 'switch' ? t(ask.on ? 'ops.confirm.on' : 'ops.confirm.off') : t('ops.mark.confirmYes')}
              </Button>
            </DialogActions>
          </>
        )}
      </Dialog>
      <Snackbar open={toast !== null} autoHideDuration={4000} onClose={() => setToast(null)} message={toast ?? ''} />
    </Stack>
  )
}
