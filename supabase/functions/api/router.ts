import { box } from './handlers/box.ts'
import { counselForm, counselSubmit } from './handlers/counsel.ts'
import { devOutbox } from './handlers/dev.ts'
import { entry } from './handlers/entry.ts'
import { forwardCancel, forwardCreate, forwardDirect, forwardResend } from './handlers/forward.ts'
import { history } from './handlers/history.ts'
import { intakeOrder } from './handlers/intake.ts'
import { login } from './handlers/login.ts'
import { lockRequest, lockVerify } from './handlers/lock.ts'
import { logout } from './handlers/logout.ts'
import { opsEmergencyMark, opsState, opsSwitch } from './handlers/ops.ts'
import { otpRequest, otpVerify } from './handlers/otp.ts'
import { opsTests, opsTestsSave } from './handlers/tests.ts'
import { opsTermsDraft, opsTermsGet, opsTermsList, opsTermsPublish, termsPrivacy } from './handlers/terms.ts'
import { pinChange, pinSet, pinVerify } from './handlers/pin.ts'
import { forwardCode, forwardLaunch, forwardPage, help } from './handlers/receiver.ts'
import { voucherCode, voucherLaunch } from './handlers/voucher.ts'
import { openDuringMaintenance } from '../_shared/core/ops.ts'
import { ApiError, json } from './lib/http.ts'
import { getSettings } from './lib/settings.ts'

type Handler = (req: Request) => Promise<Response>
export const routes: Record<string, Handler> = {
  'POST entry': entry,
  'POST otp/request': otpRequest,
  'POST otp/verify': otpVerify,
  'POST pin/set': pinSet,
  'POST pin/verify': pinVerify,
  // 설정 화면 (10-30 검수)
  'POST pin/change': pinChange,
  // 이름 + 휴대전화번호 + 비밀번호 로그인 (11-10)
  'POST login': login,
  'POST logout': logout,
  'GET box': box,
  'GET history': history,
  'POST voucher/launch': voucherLaunch,
  'POST voucher/code': voucherCode,
  'POST forward/create': forwardCreate,
  'POST forward/resend': forwardResend,
  'POST forward/cancel': forwardCancel,
  'POST forward/direct': forwardDirect,
  // 받는 분 1매 (세션 없이 링크 토큰으로)
  'POST forward/page': forwardPage,
  'POST forward/launch': forwardLaunch,
  'POST forward/code': forwardCode,
  // 받는 분이 [나만 볼 수 있게 시작하기]를 골랐을 때 (12-24)
  'POST forward/lock/request': lockRequest,
  'POST forward/lock/verify': lockVerify,
  'GET help': help,
  'POST counsel/form': counselForm,
  'POST counsel/submit': counselSubmit,
  'GET dev/outbox': devOutbox,
  // 인싸이트 → 서랍 주문 넘겨주기 (12-24). 세션이 아니라 서명으로 확인한다
  'POST intake/order': intakeOrder,
  // 서랍 운영(퇴로) 화면: 상담 어드민 본사 관리자만 (11-11)
  'GET ops/state': opsState,
  'POST ops/switch': opsSwitch,
  'POST ops/emergency/mark': opsEmergencyMark,
  // 서랍 약관 (11-13): 고객 화면의 처리방침, 상담 어드민의 약관 고치기·게시
  'GET terms/privacy': termsPrivacy,
  'GET ops/terms': opsTermsList,
  'POST ops/terms/get': opsTermsGet,
  'POST ops/terms/draft': opsTermsDraft,
  'POST ops/terms/publish': opsTermsPublish,
  // 서랍 검사 설정 (12-01): 검사마다 실시하기 · 전달하기 버튼과 전달 호칭
  'GET ops/tests': opsTests,
  'POST ops/tests/save': opsTestsSave,
}

export async function route(req: Request): Promise<Response> {
  const path = new URL(req.url).pathname.replace(/^.*?\/api\/?/, '').replace(/\/$/, '')
  const handler = routes[`${req.method} ${path}`]
  try {
    if (!handler) throw new ApiError('VALIDATION', { reason: 'unknown_route' })
    // 화면 점검 스위치 (11-11 퇴로): 서랍 자체가 고장 났을 때만 켠다. 운영 화면은 열어 둔다
    if (!openDuringMaintenance(path) && (await getSettings()).maintenance_mode) throw new ApiError('MAINTENANCE')
    return await handler(req)
  } catch (e) {
    if (e instanceof ApiError) return json(e.status, { error: { code: e.code, extra: e.extra } })
    console.error('api error', path, e instanceof Error ? e.message : 'unknown') // 개인정보·토큰을 남기지 않는다
    return json(502, { error: { code: 'UPSTREAM_FAILED' } })
  }
}
