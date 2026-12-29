import type { ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { t } from '@counsel-core/copy.ko.ts'
import { ErrorBox, Loading } from './components/PageState'
import LoginPage from './pages/LoginPage'
import NoMembershipPage from './pages/NoMembershipPage'
import AdminShell from './pages/admin/counsel/AdminShell'
import CenterDetailPage from './pages/admin/counsel/CenterDetailPage'
import CenterFormPage from './pages/admin/counsel/CenterFormPage'
import CentersListPage from './pages/admin/counsel/CentersListPage'
import FormEditPage from './pages/admin/counsel/FormEditPage'
import HelpAdminPage from './pages/admin/counsel/HelpAdminPage'
import FormLinksPage from './pages/admin/counsel/FormLinksPage'
import FormsListPage from './pages/admin/counsel/FormsListPage'
import InboxPage from './pages/admin/counsel/InboxPage'
import PurchaseDetailPage from './pages/admin/counsel/PurchaseDetailPage'
import PurchaseFormPage from './pages/admin/counsel/PurchaseFormPage'
import PurchasesListPage from './pages/admin/counsel/PurchasesListPage'
import CenterShell from './pages/center/CenterShell'
import ListPage from './pages/center/ListPage'
import SessionPage from './pages/center/SessionPage'
import TodoPage from './pages/center/TodoPage'
import { hasCap, isCenter, isHq, useSession, type SessionState } from './shell/session'

// 화면 가드는 길 안내일 뿐이다. 데이터는 DB 행 단위 권한과 쓰기 함수가 지킨다.
// 로그인하지 않았으면 로그인한 뒤 이 주소로 돌아오게 하고, 볼 수 없는 계정이면 그 계정의 첫 화면으로 보낸다.
function Require({ allow, children }: { allow: (state: SessionState) => boolean; children: ReactNode }) {
  const { state } = useSession()
  const location = useLocation()
  if (state.status === 'loading') return <Loading />
  if (state.status === 'error') return <ErrorBox message={t('error.generic')} />
  if (state.status === 'signedOut') return <Navigate to="/login" replace state={state.byUser ? null : { from: location.pathname + location.search }} />
  return allow(state) ? children : <Navigate to="/" replace />
}

function RequireCap({ cap, children }: { cap: string; children: ReactNode }) {
  const { state } = useSession()
  return hasCap(state, cap) ? children : <Navigate to="/admin/counsel/centers" replace />
}

function Home() {
  const { state } = useSession()
  if (state.status === 'loading') return <Loading />
  if (state.status === 'error') return <ErrorBox message={t('error.generic')} />
  if (state.status === 'signedOut') return <Navigate to="/login" replace />
  return <Navigate to={isHq(state) ? '/admin/counsel/centers' : isCenter(state) ? '/center' : '/no-membership'} replace />
}

function SignedInOnly({ children }: { children: ReactNode }) {
  const { state } = useSession()
  if (state.status === 'loading') return <Loading />
  return state.status === 'signedOut' ? <Navigate to="/login" replace /> : children
}

// 다른 구매 건으로 옮기면 열어 둔 창과 고른 회차까지 새로 시작한다. 앞 고객에게 하려던 일이 다음 고객에게 가지 않게 한다
function PurchaseRoute() {
  const { id } = useParams()
  return <PurchaseDetailPage key={id} />
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/no-membership" element={<SignedInOnly><NoMembershipPage /></SignedInOnly>} />
      <Route path="/admin/counsel" element={<Require allow={isHq}><AdminShell /></Require>}>
        <Route index element={<Navigate to="centers" replace />} />
        <Route path="centers" element={<CentersListPage />} />
        <Route path="centers/new" element={<RequireCap cap="center.manage"><CenterFormPage mode="create" /></RequireCap>} />
        <Route path="centers/:id" element={<CenterDetailPage />} />
        <Route path="centers/:id/edit" element={<RequireCap cap="center.manage"><CenterFormPage mode="edit" /></RequireCap>} />
        <Route path="purchases" element={<PurchasesListPage />} />
        <Route path="purchases/new" element={<RequireCap cap="purchase.manage"><PurchaseFormPage /></RequireCap>} />
        <Route path="purchases/inbox" element={<InboxPage />} />
        <Route path="purchases/:id" element={<PurchaseRoute />} />
        {/* 신청서 템플릿(서랍 B2): 담당자도 보기는 되고, 편집·게시·연결은 화면과 DB가 관리자만 허용한다 */}
        <Route path="forms" element={<FormsListPage />} />
        <Route path="forms/links" element={<FormLinksPage />} />
        <Route path="forms/:id" element={<FormEditPage />} />
        <Route path="help" element={<HelpAdminPage />} />
      </Route>
      <Route path="/center" element={<Require allow={isCenter}><CenterShell /></Require>}>
        <Route index element={<TodoPage />} />
        <Route path="list" element={<ListPage />} />
        <Route path="sessions/:id" element={<SessionPage />} />
      </Route>
      <Route path="*" element={<Home />} />
    </Routes>
  )
}
