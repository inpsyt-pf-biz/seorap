import { Box } from '@mui/material'
import { lazy, Suspense, useEffect, useState } from 'react'
import { Route, Routes, useLocation } from 'react-router-dom'
import { MAINTENANCE_EVENT } from './lib/api'
import { useThemeColor } from './lib/themeColor'
import EntryPage from './pages/EntryPage'
// 첫 화면은 이름·번호·비밀번호 로그인 (11-10). 준비 중 안내(Placeholder)는 main 의 공개 주소에서만 쓴다
import LoginPage from './pages/LoginPage'
import StatePage from './pages/StatePage'
import { tokens } from './theme/seorap'

const BoxPage = lazy(() => import('./pages/BoxPage'))
const HistoryPage = lazy(() => import('./pages/HistoryPage'))
const PinSetPage = lazy(() => import('./pages/PinSetPage'))
const ReceiverPage = lazy(() => import('./pages/ReceiverPage'))
const HelpPage = lazy(() => import('./pages/HelpPage'))
const SettingsPage = lazy(() => import('./pages/SettingsPage'))
const PinChangePage = lazy(() => import('./pages/PinChangePage'))
const CounselPage = lazy(() => import('./pages/CounselPage'))
const PrivacyPage = lazy(() => import('./pages/PrivacyPage'))
// 가짜 발신함은 개발 서버·로컬·미리보기에서만 만든다(허용 목록). 환경값이 없거나 production 이면 아래 import 자체가 빌드에서
// 사라져 화면 코드가 운영 번들에 들어가지 않는다. API 쪽도 같은 허용 목록(SEORAP_ENV local/preview)을 쓴다.
// 허용 목록을 배열의 includes 로 쓰면 번들러가 미리 계산하지 못해 chunk 가 남으므로, 빌드 때 값이 박히는 === 비교로 쓴다.
const isDev = import.meta.env.DEV || import.meta.env.VITE_SEORAP_ENV === 'local' || import.meta.env.VITE_SEORAP_ENV === 'preview'
const DevOutboxPage = isDev ? lazy(() => import('./pages/DevOutboxPage')) : null

export default function App() {
  useThemeColor()
  // 화면 점검 중(11-11 퇴로): 서버가 점검 중이라고 답하면 도움말을 뺀 모든 화면을 점검 안내로 바꾼다. 새로 고치면 다시 확인한다
  const [maintenance, setMaintenance] = useState(false)
  // 점검 중에도 도움말과 처리방침은 볼 수 있다
  const onHelp = ['/help', '/privacy'].includes(useLocation().pathname)
  useEffect(() => {
    const on = () => setMaintenance(true)
    window.addEventListener(MAINTENANCE_EVENT, on)
    return () => window.removeEventListener(MAINTENANCE_EVENT, on)
  }, [])
  // 서랍 컬럼(판). 휴대폰에서는 화면을 꽉 채우고, 넓은 화면에서는 책상색 바깥 위에 경계·그림자를 가진 한 장으로 선다
  return (
    <Box
      data-frame
      sx={{
        // 판 높이. 판 안의 화면(입장·막힌 화면 등)은 100dvh 대신 이 값을 따른다
        '--frame-min-h': '100dvh',
        maxWidth: tokens.layout.maxWidth, mx: 'auto', minHeight: 'var(--frame-min-h)',
        bgcolor: tokens.surface.page,
        '@media (min-width: 520px)': {
          boxShadow: `0 0 0 1px ${tokens.desk.edge}, 0 12px 40px ${tokens.desk.shadow}`,
          // 위아래가 잘린 띠가 아니라 한 장의 판으로 보이게 위아래 여백과 둥근 모서리 (10-30 비평 ①)
          '--frame-min-h': 'calc(100dvh - 48px)',
          my: 3, borderRadius: tokens.radius.sheet, overflow: 'hidden',
        },
      }}
    >
    <Suspense fallback={null}>
      {maintenance && !onHelp ? <StatePage kind="maintenance" /> : (
      <Routes>
        <Route path="/" element={<LoginPage />} />
        <Route path="/box" element={<BoxPage />} />
        <Route path="/box/history" element={<HistoryPage />} />
        <Route path="/box/counsel/:orderId" element={<CounselPage />} />
        <Route path="/box/settings" element={<SettingsPage />} />
        <Route path="/box/settings/pin" element={<PinChangePage />} />
        <Route path="/pin" element={<PinSetPage />} />
        <Route path="/f/:token" element={<ReceiverPage />} />
        <Route path="/help" element={<HelpPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        {DevOutboxPage && <Route path="/dev/outbox" element={<DevOutboxPage />} />}
        <Route path="/:token" element={<EntryPage />} />
        <Route path="*" element={<StatePage kind="notFound" />} />
      </Routes>
      )}
    </Suspense>
    </Box>
  )
}
