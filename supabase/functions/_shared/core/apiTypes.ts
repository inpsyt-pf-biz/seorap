import type { Booking } from './counselBooking.ts'
import type { FormDefinition, Provider } from './counselForm.ts'
import type { LineStatus } from './lineStatus.ts'

export type ErrorCode =
  | 'OTP_WRONG' | 'OTP_EXPIRED' | 'OTP_LOCKED' | 'RATE_LIMITED' | 'LINK_INVALID' | 'LINK_REVOKED'
  | 'SESSION_EXPIRED' | 'REAUTH_REQUIRED' | 'FORBIDDEN' | 'NOT_OWNER' | 'CONFLICT' | 'LIMIT_EXCEEDED'
  | 'VALIDATION' | 'UPSTREAM_FAILED' | 'MAINTENANCE' | 'PIN_WRONG' | 'PIN_LOCKED' | 'LOGIN_FAILED'
  | 'CONSENT_REQUIRED'
export type ApiErrorBody = { error: { code: ErrorCode; extra?: Record<string, unknown> } }

// hasPin: PIN 으로 들어올 수 있는 서랍, pinLocked: 5번 틀려 OTP 만 남은 서랍
// 서랍 이용 동의의 한 판 (상담 어드민 "서랍 약관"에서 게시, 11-13)
export type OwnerConsentText = { version: number; title: string; body: string }
// consentNeeded: 서랍 이용 동의를 아직 받지 않았거나 다시 동의받는 판이 게시된 서랍 (11-11).
// 그때만 consent 에 본문이 실리고, 화면은 consent.version 을 인증 요청의 consentVersion 으로 보낸다
export type EntryResponse = {
  nameMasked: string; phoneMasked: string; noticeBanner: string | null; hasPin: boolean; pinLocked: boolean
  consentNeeded: boolean; consent: OwnerConsentText | null
  // 개인정보 처리방침을 게시했는가 (게시했으면 화면이 전문으로 가는 링크를 보인다)
  hasPrivacy: boolean
}
export type PinResponse = { ok: true }
export type OtpRequestResponse = { expiresAt: string; resendAt: string }
export type OtpVerifyResponse = { ok: true }

export type BoxLine = {
  voucherId: string
  testItemId: string
  testName: string
  unitNo: number
  unitsOfTest: number
  status: LineStatus
  firstLaunchedAt: string | null
  forwardTo: { name: string; phone: string } | null
  // 전달할 때 고를 호칭 목록 (서랍 검사 설정, 12-01. 10-30에는 상품 매핑의 검사 줄). 비어 있으면 직접 입력만
  recipientLabels: string[]
}
export type BoxGroup = { orderId: string; purchasedAt: string; productName: string; lineCount: number; done: boolean; lines: BoxLine[] }
// 상담이 든 주문마다 하나 (B2). submitted 면 "제출 완료" 카드
// booking: 제출 전이면 null. testsOpen: 예약 확정으로 검사 잠금을 풀었는지(한 번 풀면 예약이 취소돼도 true)
export type CounselCard = {
  orderId: string; productName: string; submitted: boolean; submittedAt: string | null; booking: Booking | null; testsOpen: boolean
}
// pinSet 이 false 면 화면이 PIN 설정으로 보낸다 (OTP 로 들어와 PIN 을 아직 정하지 않은 경우)
export type BoxResponse = {
  ownerName: string; notStartedCount: number; noticeBanner: string | null; pinSet: boolean; counsel: CounselCard[]; groups: BoxGroup[]
}
export type CounselFormResponse = {
  orderId: string; productName: string; templateId: string; version: number; definition: FormDefinition; providers: Provider[]
}
export type CounselSubmitResponse = { submitted: true }

export type HistoryResult = 'delivered_alimtalk' | 'delivered_sms' | 'sending' | 'failed'
export type HistoryItem = {
  id: string
  at: string
  action: 'forward' | 'resend' | 'cancel' | 'direct_share'
  testName: string
  unitNo: number
  toName: string | null
  toPhone: string | null
  result: HistoryResult | null
  openedAt: string | null
}
export type HistoryResponse = { items: HistoryItem[] }

// 받는 분 1매 화면. 보낸 분 번호·같은 주문의 다른 검사·코드는 담지 않는다 (build-spec §4-7)
// mode: choose = 아직 고르지 않음, open = 바로 시작함(링크만으로 열림), locked = 받는 분이 잠금. verified: 잠근 링크를 이 기기가 인증했는지
export type ForwardMode = 'choose' | 'open' | 'locked'
export type ForwardPageResponse = { senderName: string; testName: string; launched: boolean; contact: string; mode: ForwardMode; verified: boolean }
// 도움말 (10-30): 상담 어드민에서 고친 질문·답(마크다운)·버튼·문의처(마크다운)
export type HelpResponse = import('./helpContent.ts').HelpContent & { hasPrivacy?: boolean }
export type LaunchResponse = { url: string }
export type CodeResponse = { code: string }
export type ForwardResponse = { forwardId: string; created: boolean }
// text: 주소를 담은 문구(공유 창·복사용), kakaoText: 주소 없는 문구(카카오 메시지는 링크를 버튼에 담는다)
export type DirectShareResponse = { text: string; url: string; kakaoText: string }
export type DevOutboxItem = { id: string; createdAt: string; kind: 'sms' | 'alimtalk'; toLast4: string; body: string }

// 서랍 운영(퇴로) 화면 (11-11, core/ops.ts). 상담 어드민의 "서랍 운영" 메뉴가 받는다
export type OpsSwitchKey = 'link_send_paused' | 'maintenance_mode'
export type OpsSwitch = { on: boolean; updatedBy: string | null; updatedAt: string | null }
// state: unsent = 서랍 링크 발송 전, unopened = 링크는 보냈지만 그 뒤로 서랍에 들어온 적 없음. 고객 이름·번호는 넣지 않는다
export type OpsEmergencyRow = {
  orderId: string; orderNo: string; productOrderNos: string[]; productNames: string[]; quantity: number
  paidAt: string; state: 'unsent' | 'unopened'; isTest: boolean
}
export type OpsStateResponse = { linkSendPaused: OpsSwitch; maintenanceMode: OpsSwitch; emergency: OpsEmergencyRow[] }
export type OpsMarkResponse = OpsStateResponse & { marked: number }

// 서랍 약관 (11-13). 고객 화면: 처리방침 전문과 지난 판
export type PrivacyVersionRef = { version: number; effectiveOn: string; publishedAt: string }
export type PrivacyResponse = {
  // doc: 요청한 판(없으면 가장 최근 판). 게시한 적이 없거나 없는 판이면 null
  doc: (PrivacyVersionRef & { title: string; bodyMd: string }) | null
  latest: number | null
  history: PrivacyVersionRef[]
}
// 상담 어드민 "서랍 약관" 화면
export type OpsTermsVersion = {
  version: number; title: string; body: string; reconsent: boolean; changeNote: string
  effectiveOn: string | null; publishedAt: string; publishedBy: string
}
export type OpsTermsDraft = { title: string; body: string; updatedAt: string; updatedBy: string }
export type OpsTermsListResponse = {
  docs: { doc: import('./consent.ts').TermsDoc; published: { version: number; publishedAt: string; publishedBy: string } | null; hasDraft: boolean }[]
}
// versions: 최신 판부터
export type OpsTermsDocResponse = { doc: import('./consent.ts').TermsDoc; draft: OpsTermsDraft | null; versions: OpsTermsVersion[] }

// 상담 어드민 "서랍 검사 설정" (12-01). unusedCount: 아직 쓰지 않은 발송권 수 (스위치 확인 창에 보인다)
export type OpsTestRow = {
  testItemId: string; testName: string; allowLaunch: boolean; allowForward: boolean; recipientLabels: string[]
  firstSeenAt: string; updatedAt: string | null; updatedBy: string | null; unusedCount: number
}
export type OpsTestsResponse = { tests: OpsTestRow[] }
