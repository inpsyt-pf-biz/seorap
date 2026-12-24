// 연동 09 §2-2 의 예시 주문을 로컬 서랍에 넘긴다(인싸이트 대신). 고객에게 갈 링크는 /dev/outbox 에서 본다. 값은 모두 가상이다
// 사용: deno run -A scripts/send-sample-order.ts   (로컬 전용. 주소를 바꿀 수 없다)
import { signIntake } from '../supabase/functions/_shared/intakeAuth.ts'

const secret = (await Deno.readTextFile('supabase/functions/.env')).match(/^SEORAP_INTAKE_SECRET=(\S+)/m)?.[1]
if (!secret) throw new Error('supabase/functions/.env 에 SEORAP_INTAKE_SECRET 이 없습니다')
const n = String(Date.now())
const test = { testItemId: 'STS_CO_SG_Adu2', testName: 'STS 6요인 기질검사 - 성인용(확장형)' }
const body = JSON.stringify({
  orderNo: `${n}01`, paidAt: '2026-12-04 10:32', recipient: { name: '김민지', phone: '010-1234-5678' }, ordererName: '김민지',
  items: [{
    productOrderNo: `${n}02`, productName: 'STS 커플상담 패키지', optionName: '커플(2인)', manageCode: 'STS-CPL-R', quantity: 1, paymentAmount: 89000,
    codes: [1, 2].map((i) => ({ code: `${n.slice(0, 4)}-${n.slice(4, 8)}-${n.slice(8, 12)}-${n.slice(12)}00${i}`, ...test })),
    counselCodes: ['CS-STS-12'],
  }],
})
const ts = String(Math.floor(Date.now() / 1000))
const res = await fetch('http://127.0.0.1:55321/functions/v1/api/intake/order', {
  method: 'POST', body,
  headers: { 'Content-Type': 'application/json', 'X-Seorap-Timestamp': ts, 'X-Seorap-Signature': await signIntake(secret, ts, body) },
})
console.log(res.status, await res.text())
