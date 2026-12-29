import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Box, ButtonBase, Button, Paper, Stack, Typography } from '@mui/material'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { isoDayText, tidyWhen } from '@counsel-core/booking.ts'
import { FOLDED, boardText, groupLabel, type BoardItem, type GroupKey } from '@counsel-core/board.ts'
import { t, type CopyKey } from '@counsel-core/copy.ko.ts'
import { APPLICATION_NUDGE_DAYS, clientLabel, contactLabel, purchaseTypeLabel } from '@counsel-core/purchases.ts'
import { tokens } from '../theme/admin'
import { Sub, Tag } from './center/ui'

// 접어 둔 묶음은 해가 갈수록 길어지므로 이만큼씩 보인다
const PAGE = 30
const HELP: Partial<Record<GroupKey, CopyKey>> = { calling: 'board.help.calling', fresh: 'board.help.fresh', booked: 'board.help.booked', waiting: 'board.help.waiting' }

type RowProps = { x: BoardItem; centerName: (id: string) => string | undefined; now: Date }

function BoardRow({ x, centerName, now }: RowProps) {
  const { row } = x
  const c = boardText(x, centerName, now)
  const contact = contactLabel(row)
  const product = row.product_name ?? row.applications?.test_name ?? (row.purchase_type ? purchaseTypeLabel(row.purchase_type) : null)
  const big = x.group === 'fresh'
  return (
    <Box component="li" sx={{ '& + &': { borderTop: `1px solid ${tokens.surface[200]}` } }}>
      {/* 새 탭으로 열어도 목록에 적힌 회차가 열리게 회차를 주소에 넣는다 */}
      <ButtonBase component={Link} to={`/admin/counsel/purchases/${row.id}${x.session ? `?session=${x.session.id}` : ''}`} state={{ back: '/admin/counsel/purchases' }}
        sx={{
          width: '100%', pl: 2, pr: 6, py: 1.25, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', columnGap: 2, rowGap: 0.75, alignItems: 'center', textAlign: 'left',
          bgcolor: big ? tokens.teal[50] : undefined, '&:hover': { bgcolor: big ? tokens.teal[100] : tokens.surface[50] }, '& > div': { minWidth: 0 },
          // 옆 메뉴가 자리를 차지하므로 창이 아니라 목록의 너비를 보고 칸을 나눈다
          '@container (min-width: 520px)': { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', alignItems: 'start' },
          '@container (min-width: 880px)': { gridTemplateColumns: '170px 268px minmax(0, 1fr) 150px', alignItems: 'center' },
          // 묶음의 둥근 테두리에 초점 표시가 잘리지 않게 안쪽에 그린다
          '&.Mui-focusVisible': { outlineOffset: '-3px', borderRadius: tokens.radius.card },
        }}>
        <Box>
          <Typography component="div" noWrap sx={{ fontWeight: 700 }}>{clientLabel(row)}</Typography>
          {contact && <Sub>{contact}</Sub>}
          {x.twin && <Typography variant="body2" sx={{ color: tokens.tone.warm.fg }}>{t('board.twin')}</Typography>}
        </Box>
        <Box>
          {(c.tag || x.alsoFresh || x.lateSeq) && (
            <Stack direction="row" sx={{ gap: 0.5, mb: 0.5, flexWrap: 'wrap' }}>
              {c.tag && <Tag tone={tokens.tone[c.tag.tone]}>{c.tag.label}</Tag>}
              {x.lateSeq && <Tag tone={tokens.tone.caution}>{t('board.alsoLate', { n: x.lateSeq })}</Tag>}
              {x.alsoFresh && <Tag tone={tokens.tone.teal}>{t('board.alsoFresh')}</Tag>}
            </Stack>
          )}
          <Typography variant="body2" sx={{ fontWeight: c.tag ? 600 : 400 }}>{c.main}</Typography>
          {c.sub && <Sub>{tidyWhen(c.sub)}</Sub>}
        </Box>
        <Box>
          {c.side && <Typography component="div" sx={{ fontWeight: big ? 700 : 600, fontSize: big ? 18 : 14, color: c.late ? tokens.tone.caution.fg : big ? tokens.teal[900] : undefined }}>{tidyWhen(c.side)}</Typography>}
          {c.sideSub && <Sub>{c.sideSub}</Sub>}
        </Box>
        <Box>
          <Typography variant="body2">{t(row.paid_at ? 'board.paid' : 'board.created', { date: isoDayText(row.paid_at ?? row.created_at) })}</Typography>
          {product && <Sub sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}><span title={product}>{product}</span></Sub>}
          {row.purchase_type === null && <Typography variant="body2" sx={{ color: tokens.tone.warm.fg }}>{t('board.untyped')}</Typography>}
        </Box>
        <ChevronRightIcon sx={{ position: 'absolute', right: 16, top: 'calc(50% - 10px)', color: 'text.secondary', fontSize: 20 }} />
      </ButtonBase>
    </Box>
  )
}

type Props = { group: GroupKey; items: BoardItem[]; centerName: (id: string) => string | undefined; now: Date; target: boolean }

// 목록의 한 묶음. 제목은 표 밖에 크게 두고, 끝난 묶음은 접어 둔다. target 이면 펼쳐서 그 자리로 옮겨 간다
export default function BoardGroup({ group, items, centerName, now, target }: Props) {
  const folds = FOLDED.includes(group)
  const [open, setOpen] = useState(!folds || target)
  const [count, setCount] = useState(folds ? PAGE : Infinity)
  const top = useRef<HTMLElement>(null)
  // 같은 묶음을 다시 골라도(주소는 그대로) 펼치고 옮겨 가게 이동할 때마다 바뀌는 값을 본다
  const { key } = useLocation()
  useEffect(() => {
    if (!target) return
    setOpen(true)
    top.current?.scrollIntoView({ block: 'start' })
  }, [target, key])
  const help = HELP[group]
  const id = `group-${group}`
  const list = items.length > 0 && (
    <Paper component="ul" sx={{ listStyle: 'none', m: 0, p: 0, borderRadius: tokens.radius.card, overflow: 'hidden', containerType: 'inline-size' }}>
      {items.slice(0, count).map((x) => <BoardRow key={x.row.id} x={x} centerName={centerName} now={now} />)}
    </Paper>
  )
  const number = <Box component="span" sx={{ color: tokens.teal[700] }}>{items.length}</Box>

  if (folds) {
    return (
      <Box component="section" ref={top} aria-labelledby={id}>
        <Typography component="h2" id={id} sx={{ m: 0 }}>
          <ButtonBase disabled={items.length === 0} aria-expanded={items.length > 0 && open} onClick={() => setOpen(!open)}
            sx={{ width: '100%', height: 48, px: 2, gap: 1, justifyContent: 'flex-start', border: `1px solid ${tokens.surface[200]}`, borderRadius: tokens.radius.card, fontSize: 15, fontWeight: 700, '&:hover': { bgcolor: tokens.surface[50] } }}>
            {groupLabel(group)}{number}
            <Box sx={{ flex: 1 }} />
            {items.length > 0 && <ExpandMoreIcon sx={{ color: 'text.secondary', transform: open ? 'rotate(180deg)' : undefined }} />}
          </ButtonBase>
        </Typography>
        {open && items.length > 0 && (
          <Box sx={{ mt: 1 }}>
            {list}
            {items.length > count && <Button onClick={() => setCount(count + PAGE)} sx={{ mt: 1 }}>{t('board.more', { n: Math.min(PAGE, items.length - count) })}</Button>}
          </Box>
        )}
      </Box>
    )
  }
  return (
    <Box component="section" ref={top} aria-labelledby={id}>
      <Stack direction="row" sx={{ alignItems: 'baseline', gap: 1, mb: 1, flexWrap: 'wrap' }}>
        <Typography component="h2" id={id} sx={{ fontWeight: 700, fontSize: 18, display: 'flex', gap: 1 }}>{groupLabel(group)}{number}</Typography>
        {help && <Sub>{t(help, { n: APPLICATION_NUDGE_DAYS })}</Sub>}
      </Stack>
      {list || <Sub>{t(group === 'todo' ? 'board.todoNone' : 'board.empty')}</Sub>}
    </Box>
  )
}
