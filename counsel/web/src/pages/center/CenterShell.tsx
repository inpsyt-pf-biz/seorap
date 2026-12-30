import { useCallback, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { AppBar, Box, Button, Link, List, ListItemButton, ListItemText, Stack, Toolbar, Typography } from '@mui/material'
import ChecklistIcon from '@mui/icons-material/Checklist'
import ListAltIcon from '@mui/icons-material/ListAltOutlined'
import Toast from '@seorap-web/components/Toast.tsx'
import { t } from '@counsel-core/copy.ko.ts'
import { errorText, toCounselError, type CounselError } from '@counsel-core/errors.ts'
import DemoBanner from '../../components/DemoBanner'
import { ErrorBox, Loading } from '../../components/PageState'
import { usePhone } from '../../components/center/usePhone'
import { Sub } from '../../components/center/ui'
import { getCenterHome, type CenterHome } from '../../lib/api'
import { useSession } from '../../shell/session'
import { adminLayout, adminSheet, tokens } from '../../theme/admin'
import { readOrder, useReadOnReturn, type CenterOutlet } from './centerHome'

const MENU = [{ to: '/center', name: 'nav.todo', Icon: ChecklistIcon }, { to: '/center/list', name: 'nav.sessions', Icon: ListAltIcon }] as const

// 협력센터 쪽 바깥 틀. PC 는 인싸이트 틀(AdminShell)과 같은 모양이고, 휴대폰은 화면을 가득 쓰고 메뉴를 아래에 둔다.
// 휴대폰에서 상담 한 건을 열면 그 화면이 제 머리(PageHead)와 아래 줄(BottomBar)을 갖는다.
// 태블릿을 돌리거나 창을 줄여 폭이 바뀌어도 고르던 시간과 열어 둔 창이 남게, 본문은 두 모양에서 늘 같은 자리에 둔다
export default function CenterShell() {
  const { state, signOut } = useSession()
  const phone = usePhone()
  const at = useLocation()
  const name = state.status === 'ready' ? state.ctx.membership?.center_name ?? '' : ''
  const [home, setHome] = useState<CenterHome | null>(null)
  const [error, setError] = useState<CounselError | null>(null)
  const [toast, setToast] = useState<{ message: string; key: number } | null>(null)
  const notify = useCallback((message: string) => setToast({ message, key: Date.now() }), [])

  // 늦게 온 옛 목록이 방금 확정하거나 돌려보낸 고객을 되살리지 않게 차례를 본다
  const [order] = useState(readOrder)
  const reload = useCallback(async (fresh = false) => {
    const mine = order.start(fresh)
    try {
      const next = await getCenterHome()
      if (order.late(mine)) return
      order.show(mine)
      setHome(next)
      setError(null)
    } catch (e) {
      if (order.last(mine)) setError(toCounselError(e))
    }
  }, [order])
  useReadOnReturn(reload)
  // 돌려보낸 요청은 목록을 다시 읽기 전에 바로 뺀다. 읽기가 실패해도 맡지 않을 고객에게 전화하지 않게
  const drop = useCallback((id: string) => setHome((h) => h && { ...h, sessions: h.sessions.filter((s) => s.id !== id) }), [])

  const inside = at.pathname.startsWith('/center/sessions/')
  const here = inside ? String((at.state as { from?: string } | null)?.from ?? '/center') : at.pathname
  const active = here.startsWith('/center/list') ? '/center/list' : '/center'
  const waiting = home?.sessions.filter((s) => s.status === 'requested').length ?? 0
  const logout = <Button size="small" onClick={() => void signOut()}>{t('auth.logout')}</Button>
  const help = home?.hq_phone && (
    <Box>
      <Sub>{t('centerApp.hqHelp')}</Sub>
      <Typography variant="body2" sx={{ fontWeight: 600 }}>
        {phone ? <Link href={`tel:${home.hq_phone.replace(/[^0-9+]/g, '')}`} color="inherit">{t('centerApp.hqPhone', { phone: home.hq_phone })}</Link> : t('centerApp.hqPhone', { phone: home.hq_phone })}
      </Typography>
    </Box>
  )
  const bar = phone ? !inside && (
    <AppBar position="static"><Toolbar sx={{ minHeight: 60, px: 2 }}><Typography variant="h6" component="div" noWrap>{name}</Typography></Toolbar></AppBar>
  ) : (
    <AppBar position="static">
      <Toolbar sx={{ gap: 2 }}>
        <Typography variant="h6" component="div" noWrap sx={{ flexGrow: 1, minWidth: 0 }}>{name}</Typography>
        <Typography variant="body2" color="text.secondary">{t('centerApp.header')}</Typography>
        {logout}
      </Toolbar>
    </AppBar>
  )
  const side = !phone && (
    <Box component="nav" sx={{ width: adminLayout.navWidth, flexShrink: 0, bgcolor: tokens.surface[0], borderRight: `1px solid ${tokens.surface[200]}` }}>
      <List>
        {MENU.map(({ to, name }) => (
          <ListItemButton key={to} component={NavLink} to={to} end selected={active === to} sx={{ mx: 1, borderRadius: 2, '&.Mui-selected, &.Mui-selected:hover': { bgcolor: tokens.brand[100], color: tokens.brand[900] } }}>
            <ListItemText primary={t(name)} />
            {to === '/center' && waiting > 0 && <Typography variant="body2" sx={{ fontWeight: 700, color: tokens.teal[700] }}>{waiting}</Typography>}
          </ListItemButton>
        ))}
      </List>
      {help && <Box sx={{ mx: 1, mt: 1, px: 2, pt: 2, borderTop: `1px solid ${tokens.surface[200]}` }}>{help}</Box>}
    </Box>
  )
  const tabs = phone && !inside && (
    <Stack component="nav" direction="row" sx={{ position: 'sticky', bottom: 0, zIndex: 2, bgcolor: tokens.surface[0], borderTop: `1px solid ${tokens.surface[300]}`, pb: 'env(safe-area-inset-bottom)' }}>
      {MENU.map(({ to, name, Icon }) => (
        <Stack key={to} component={NavLink} to={to} end sx={{ flex: 1, alignItems: 'center', py: 1, textDecoration: 'none', color: active === to ? tokens.teal[700] : 'text.secondary', '&:focus-visible': { outline: `2px solid ${tokens.focus.light}`, outlineOffset: -2 } }}>
          <Icon sx={{ fontSize: 24 }} />
          <Box sx={{ fontSize: 12, fontWeight: 600 }}>{t(name)}{to === '/center' && waiting > 0 && ` ${waiting}`}</Box>
        </Stack>
      ))}
    </Stack>
  )

  return (
    <Box sx={{
      minHeight: '100dvh', display: 'flex', flexDirection: 'column', bgcolor: phone ? tokens.surface[0] : 'background.default',
      // 휴대폰에서는 안내가 아래 메뉴나 단추 줄을 덮지 않게 그 위에 띄운다
      ...(phone && { '& .MuiSnackbar-root': { bottom: `calc(${inside ? 92 : 74}px + env(safe-area-inset-bottom))` } }),
    }}>
      <DemoBanner />
      {bar}
      <Box sx={{ display: 'flex', flexGrow: 1, minHeight: 0 }}>
        {side}
        <Box component="main" sx={{ flexGrow: 1, minWidth: 0, p: { xs: 2, md: 3 } }}>
          <Box sx={{ maxWidth: adminLayout.contentMaxWidth, mx: 'auto' }}>
            <Box sx={phone ? undefined : adminSheet}>
              {error && <ErrorBox message={errorText(error)} />}
              {home ? <Outlet context={{ home, reload, drop, notify } satisfies CenterOutlet} /> : !error && <Loading />}
            </Box>
            {phone && !inside && <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mt: 3, pt: 2, borderTop: `1px solid ${tokens.surface[200]}` }}>{help || <span />}{logout}</Stack>}
          </Box>
        </Box>
      </Box>
      {tabs}
      {toast && <Toast key={toast.key} message={toast.message} open onClose={() => setToast(null)} />}
    </Box>
  )
}
