// 퇴로 (출시 조건 5, launch-plan D-04 ④를 11-11 구조에 맞춤): 서랍을 멈추고 인싸이트의 기존 수기 발송으로 넘긴다.
// - link_send_paused: 새 링크 알림톡을 보내지 않는다. 들어온 주문은 발송 대기로 쌓인다. 이미 받은 고객은 서랍을 계속 쓴다
// - maintenance_mode: 서랍 자체가 고장 났을 때만. 고객 화면 전체에 점검 안내를 띄운다(산 것을 잃지 않게 평소에는 켜지 않는다)
// - 비상 발송함(orders.emergency_sent_at): 운영자가 수기로 코드를 보낸 주문. 서랍을 다시 켜도 링크를 또 보내지 않는다

export type LinkSendInput = { paused: boolean; linkSentAt: string | null; emergencySentAt: string | null }
export type LinkSendBlock = 'paused' | 'emergency_sent' | 'already_sent'

// 링크 발송 프로그램(Plan D)이 주문마다 이 함수를 먼저 부른다. null 이면 보내도 된다
export function linkSendBlock(o: LinkSendInput): LinkSendBlock | null {
  if (o.emergencySentAt) return 'emergency_sent'
  if (o.linkSentAt) return 'already_sent'
  if (o.paused) return 'paused'
  return null
}

// 점검 중에도 열어 두는 길: 운영 화면(ops/*), 개발용 발신함, 도움말(점검 안내가 문의처를 가리킨다), 처리방침(terms/*)
export function openDuringMaintenance(path: string): boolean {
  return path === 'help' || path.startsWith('ops/') || path.startsWith('dev/') || path.startsWith('terms/')
}
