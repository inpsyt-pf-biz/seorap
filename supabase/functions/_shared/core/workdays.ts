// 영업일 계산. 주말과 관공서의 공휴일(대체공휴일 포함)은 세지 않는다. 날짜는 한국 날짜 'YYYY-MM-DD' 글자로 다룬다.
import { addDays, formatKstDate } from './time.ts'

// 한국천문연구원 월력요항(astro.kasi.re.kr). 다음 해 것은 해마다 6월 말에 발표되니 그때 한 해를 더한다
const HOLIDAYS: Record<string, string[]> = {
  2026: ['01-01', '02-16', '02-17', '02-18', '03-01', '03-02', '05-01', '05-05', '05-24', '05-25', '06-03', '06-06', '07-17', '08-15', '08-17', '09-24', '09-25', '09-26', '10-03', '10-05', '10-09', '12-25'],
  2027: ['01-01', '02-06', '02-07', '02-08', '02-09', '03-01', '05-01', '05-03', '05-05', '05-13', '06-06', '07-17', '07-19', '08-15', '08-16', '09-14', '09-15', '09-16', '10-03', '10-04', '10-09', '10-11', '12-25', '12-27'],
}

// 그 날의 다음 날부터 세어 n번째 영업일. 공휴일 목록이 없는 해에 걸리면 틀린 날을 말하지 않게 null
export function addWorkdays(day: string, n: number): string | null {
  let d = day
  for (let left = n; left > 0;) {
    d = addDays(d, 1)
    const holidays = HOLIDAYS[d.slice(0, 4)]
    if (!holidays) return null
    const w = new Date(`${d}T00:00:00Z`).getUTCDay()
    if (w !== 0 && w !== 6 && !holidays.includes(d.slice(5))) left--
  }
  return d
}

// 신청한 고객에게 약속한 연락 기한(영업일). 화면의 문구도 이 숫자를 쓴다.
// 신청서 안내문에도 같은 숫자가 적혀 있다. 그 글은 DB에 있으므로 바꿀 때 어드민의 신청서에서 함께 고친다
export const CONTACT_WORKDAYS = 7
export const contactDue = (submittedAt: string): string | null => addWorkdays(formatKstDate(submittedAt), CONTACT_WORKDAYS)
