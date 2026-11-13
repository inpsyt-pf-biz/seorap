// 서랍 이용 동의 (11-11 건우님 결정, 01-plan §0). 최초 인증 화면에서 필수 동의 1건을 받는다.
// 문구(copy.ko.ts 'consent.owner.*')를 바꾸면 이 판도 올린다 → 동의한 판이 다른 서랍은 다음 인증 때 한 번 다시 묻는다
export const OWNER_CONSENT_VERSION = '2026-11-11'

export function consentNeeded(agreedVersion: string | null | undefined): boolean {
  return agreedVersion !== OWNER_CONSENT_VERSION
}

// 요청에 실린 동의 판이 지금 판과 같아야 동의로 본다 (옛 화면에서 보낸 동의는 받지 않는다)
export function consentGiven(sent: unknown): boolean {
  return sent === OWNER_CONSENT_VERSION
}
