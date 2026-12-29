import type { CenterContact } from '../../lib/api'

// 보호자 이름과 번호 한 줄. 미성년 고객의 신청서에만 있다
export const guardianText = (c: CenterContact) => [c.guardian_name, c.guardian_phone].filter(Boolean).join(' ') || null
