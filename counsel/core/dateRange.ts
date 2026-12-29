// 날짜 셈. 날짜는 모두 한국 날짜 'YYYY-MM-DD' 글자로 다룬다
export { addDays } from '../../supabase/functions/_shared/core/time.ts'

// 두 날짜 사이의 날 수(to - from). 같은 날이면 0
export const dayDiff = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000)
