// 연동 09 §2-2 의 예시 주문을 로컬(또는 미리보기) 서랍에 넘긴다(인싸이트 대신). 고객에게 갈 링크는 /dev/outbox 에서 본다. 값은 모두 가상이다
// 사용: deno run -A scripts/send-sample-order.ts            커플상담 패키지 (상담 예약이 확정돼야 검사가 열린다)
//       deno run -A scripts/send-sample-order.ts --test-only  검사만 2매 (바로 실시·전달할 수 있다)
//       --preview 를 더하면 미리보기로 보낸다. 비밀값은 저장소 밖 파일(SAMPLE_KEYS_FILE)에서 읽는다
// 주소는 로컬과 미리보기 둘로 고정한다. 운영에는 예시 주문을 보낼 수 없다
import { signIntake } from '../supabase/functions/_shared/intakeAuth.ts'

const preview = Deno.args.includes('--preview')
const keysFile = preview ? Deno.env.get('SAMPLE_KEYS_FILE') : 'supabase/functions/.env'
if (!keysFile) throw new Error('--preview 는 SAMPLE_KEYS_FILE 이 필요합니다')
const base = preview ? 'https://wmbjnwmfqoquanrpgiqh.supabase.co' : 'http://127.0.0.1:55321'
const secret = (await Deno.readTextFile(keysFile)).match(/^SEORAP_INTAKE_SECRET=(\S+)/m)?.[1]
if (!secret) throw new Error(`${keysFile} 에 SEORAP_INTAKE_SECRET 이 없습니다`)
const n = String(Date.now())
const testOnly = Deno.args.includes('--test-only')
const test = { testItemId: 'STS_CO_SG_Adu2', testName: 'STS 6요인 기질검사 - 성인용(확장형)' }
const body = JSON.stringify({
  orderNo: `${n}01`, paidAt: '2026-12-04 10:32', recipient: { name: '김민지', phone: '010-1234-5678' }, ordererName: '김민지',
  items: [{
    productOrderNo: `${n}02`, quantity: 1,
    ...(testOnly
      ? { productName: 'STS 성인 2매', optionName: null, manageCode: 'STS', paymentAmount: 24000 }
      : { productName: 'STS 커플상담 패키지', optionName: '커플(2인)', manageCode: 'STS-CPL-R', paymentAmount: 89000, counselCodes: ['CS-STS-12'] }),
    codes: [1, 2].map((i) => ({ code: `${n.slice(0, 4)}-${n.slice(4, 8)}-${n.slice(8, 12)}-${n.slice(12)}00${i}`, ...test })),
  }],
})
const ts = String(Math.floor(Date.now() / 1000))
const res = await fetch(`${base}/functions/v1/api/intake/order`, {
  method: 'POST', body,
  headers: { 'Content-Type': 'application/json', 'X-Seorap-Timestamp': ts, 'X-Seorap-Signature': await signIntake(secret, ts, body) },
})
console.log(res.status, await res.text())
