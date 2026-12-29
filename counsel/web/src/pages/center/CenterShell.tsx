import { useCallback, useEffect, useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { AppBar, Box, Button, List, ListItemButton, ListItemText, Toolbar, Typography } from '@mui/material'
import { t } from '@counsel-core/copy.ko.ts'
import { errorText, toCounselError, type CounselError } from '@counsel-core/errors.ts'
import DemoBanner from '../../components/DemoBanner'
import { ErrorBox, Loading } from '../../components/PageState'
import { Sub } from '../../components/center/ui'
import { getCenterHome, type CenterHome } from '../../lib/api'
import { useSession } from '../../shell/session'
import { adminLayout, adminSheet, tokens } from '../../theme/admin'
import type { CenterOutlet } from './centerHome'

// 협력센터 쪽 바깥 틀. 인싸이트 틀(AdminShell)과 같은 모양에 센터 메뉴와 인싸이트 전화번호를 둔다.
export default function CenterShell() {
  const { state, signOut } = useSession()
  const name = state.status === 'ready' ? state.ctx.membership?.center_name ?? '' : ''
  const [home, setHome] = useState<CenterHome | null>(null)
  const [error, setError] = useState<CounselError | null>(null)

  const reload = useCallback(async () => {
    try {
      setHome(await getCenterHome())
      setError(null)
    } catch (e) {
      setError(toCounselError(e))
    }
  }, [])
  // 다른 창을 보다 돌아오면 그사이 온 요청이나 바뀐 일정을 다시 읽는다
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') void reload() }
    const first = setTimeout(() => void reload(), 0)
    document.addEventListener('visibilitychange', onVisible)
    return () => { clearTimeout(first); document.removeEventListener('visibilitychange', onVisible) }
  }, [reload])

  const waiting = home?.sessions.filter((s) => s.status === 'requested').length ?? 0
  const help = home?.hq_phone && (
    <Box sx={{ px: 2, pt: 2, borderTop: `1px solid ${tokens.surface[200]}` }}>
      <Sub>{t('centerApp.hqHelp')}</Sub>
      <Typography variant="body2" sx={{ fontWeight: 600 }}>{t('centerApp.hqPhone', { phone: home.hq_phone })}</Typography>
    </Box>
  )

  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', bgcolor: 'background.default' }}>
      <DemoBanner />
      <AppBar position="static">
        <Toolbar sx={{ gap: 2 }}>
          <Typography variant="h6" component="div" noWrap sx={{ flexGrow: 1, minWidth: 0 }}>{name}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ display: { xs: 'none', sm: 'block' } }}>{t('centerApp.header')}</Typography>
          <Button size="small" onClick={() => void signOut()}>{t('auth.logout')}</Button>
        </Toolbar>
      </AppBar>
      <Box sx={{ display: 'flex', flexGrow: 1, minHeight: 0 }}>
        <Box component="nav" sx={{
          width: adminLayout.navWidth, flexShrink: 0, display: { xs: 'none', md: 'block' },
          bgcolor: tokens.surface[0], borderRight: `1px solid ${tokens.surface[200]}`,
        }}>
          <List>
            <ListItemButton component={NavLink} to="/center" sx={{ mx: 1, borderRadius: 2, '&.active': { bgcolor: tokens.brand[100], color: tokens.brand[900] } }}>
              <ListItemText primary={t('nav.todo')} />
              {waiting > 0 && <Typography variant="body2" sx={{ fontWeight: 700, color: tokens.teal[700] }}>{waiting}</Typography>}
            </ListItemButton>
          </List>
          <Box sx={{ mx: 1, mt: 1 }}>{help}</Box>
        </Box>
        <Box component="main" sx={{ flexGrow: 1, minWidth: 0, p: { xs: 2, md: 3 } }}>
          <Box sx={{ maxWidth: adminLayout.contentMaxWidth, mx: 'auto' }}>
            <Box sx={adminSheet}>
              {error && <ErrorBox message={errorText(error)} />}
              {home ? <Outlet context={{ home, reload } satisfies CenterOutlet} /> : !error && <Loading />}
            </Box>
            <Box sx={{ display: { md: 'none' }, mt: 2 }}>{help}</Box>
          </Box>
        </Box>
      </Box>
    </Box>
  )
}
