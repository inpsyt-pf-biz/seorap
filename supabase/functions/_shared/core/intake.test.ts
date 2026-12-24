import { assertEquals } from '@std/assert'
import { type IntakeOrder, parseIntake } from './intake.ts'

// 연동 09 §2-2 의 예시 주문. 값은 모두 가상이다
const item = () => ({
  productOrderNo: '2026120498765401', productName: 'STS 커플상담 패키지', optionName: '커플(2인)', manageCode: 'STS-CPL-R', quantity: 1, paymentAmount: 89000,
  codes: [
    { code: '1234-5678-9012-3456-7890', testItemId: 'STS_CO_SG_Adu2', testName: 'STS 6요인 기질검사 - 성인용(확장형)' },
    { code: '1234-5678-9012-3456-7891', testItemId: 'STS_CO_SG_Adu2', testName: 'STS 6요인 기질검사 - 성인용(확장형)' },
  ],
  counselCodes: ['CS-STS-12'],
})
const order = () => ({
  orderNo: '2026120412345601', paidAt: '2026-12-04 10:32', recipient: { name: '김민지', phone: '010-1234-5678' }, ordererName: '김민지' as string | null,
  items: [item()],
})
const ok = (b: unknown): IntakeOrder => {
  const r = parseIntake(b)
  if (!r.ok) throw new Error(`rejected: ${r.field}`)
  return r.order
}
const fieldOf = (b: unknown) => {
  const r = parseIntake(b)
  return r.ok ? null : r.field
}

Deno.test('parseIntake: 09 예시 주문을 정리해 돌려준다 (번호는 숫자만, 시간대 없는 결제일시는 한국 시각)', () => {
  const o = ok(order())
  assertEquals([o.orderNo, o.paidAt, o.recipientName, o.recipientPhone, o.ordererDiffers], ['2026120412345601', '2026-12-04T01:32:00.000Z', '김민지', '01012345678', false])
  assertEquals([o.items[0].manageCode, o.items[0].counselCode, o.items[0].codes.length], ['STS-CPL-R', 'CS-STS-12', 2])
})

Deno.test('parseIntake: 시간대가 적힌 결제일시는 그대로 따르고, 없는 날짜는 거절한다', () => {
  assertEquals(ok({ ...order(), paidAt: '2026-12-04T10:32:05+09:00' }).paidAt, '2026-12-04T01:32:05.000Z')
  assertEquals(ok({ ...order(), paidAt: '2026-12-04T01:32:05Z' }).paidAt, '2026-12-04T01:32:05.000Z')
  for (const paidAt of ['2026-02-31 10:00', '2026-12-04', '2026-12-04 25:00', '어제', '', null, 1]) assertEquals(fieldOf({ ...order(), paidAt }), 'paidAt', String(paidAt))
})

Deno.test('parseIntake: 구매자 이름이 수취인과 다르면 선물로 본다 (띄어쓰기 차이는 같은 사람)', () => {
  assertEquals(ok({ ...order(), ordererName: '이몽룡' }).ordererDiffers, true)
  assertEquals(ok({ ...order(), ordererName: '김 민지' }).ordererDiffers, false)
  assertEquals(ok({ ...order(), ordererName: null }).ordererDiffers, false)
})

Deno.test('parseIntake: 휴대폰이 아닌 번호와 빈 이름은 거절한다 (알림톡이 닿지 않는다)', () => {
  for (const phone of ['02-330-5133', '0504-1234-5678', '', null]) assertEquals(fieldOf({ ...order(), recipient: { name: '김민지', phone } }), 'recipient.phone', String(phone))
  for (const name of ['', '  ', null]) assertEquals(fieldOf({ ...order(), recipient: { name, phone: '01012345678' } }), 'recipient.name', String(name))
  assertEquals(fieldOf({ ...order(), recipient: null }), 'recipient')
})

Deno.test('parseIntake: 상품주문의 빠진 값과 틀린 모양은 어느 칸인지 알려 주며 거절한다', () => {
  const bad = (patch: Record<string, unknown>) => fieldOf({ ...order(), items: [{ ...item(), ...patch }] })
  assertEquals(bad({ productOrderNo: 'A-1' }), 'items[0].productOrderNo')
  assertEquals(bad({ productName: '' }), 'items[0].productName')
  assertEquals(bad({ manageCode: 'a b' }), 'items[0].manageCode')
  assertEquals(bad({ quantity: 0 }), 'items[0].quantity')
  assertEquals(bad({ quantity: '1' }), 'items[0].quantity')
  assertEquals(bad({ paymentAmount: -1 }), 'items[0].paymentAmount')
  assertEquals(bad({ codes: [{ code: '1234', testItemId: '', testName: 'x' }] }), 'items[0].codes[0].testItemId')
  assertEquals(bad({ codes: [{ code: '12 34', testItemId: 'T', testName: 'x' }] }), 'items[0].codes[0].code')
  assertEquals(bad({ codes: 'x' }), 'items[0].codes')
  assertEquals(fieldOf({ ...order(), items: [] }), 'items')
  assertEquals(fieldOf({ ...order(), orderNo: 1 }), 'orderNo')
  for (const b of [null, [], 'x']) assertEquals(fieldOf(b), 'body')
})

Deno.test('parseIntake: 상담만 있는 상품주문은 받고, 코드도 상담도 없으면 거절한다', () => {
  assertEquals(ok({ ...order(), items: [{ ...item(), codes: [] }] }).items[0].codes, [])
  assertEquals(fieldOf({ ...order(), items: [{ ...item(), codes: [], counselCodes: [] }] }), 'items[0].codes')
  const { counselCodes: _, ...noCounsel } = item()
  assertEquals(ok({ ...order(), items: [noCounsel] }).items[0].counselCode, null)
})

Deno.test('parseIntake: 상담 코드는 CS- 로 시작하는 한 종류만 받는다 (신청서는 한 가지만 띄울 수 있다)', () => {
  const c = (counselCodes: unknown) => ({ ...order(), items: [{ ...item(), counselCodes }] })
  assertEquals(ok(c(['CS-STS-12', 'CS-STS-12'])).items[0].counselCode, 'CS-STS-12')
  assertEquals(fieldOf(c(['CS-STS-12', 'CS-DP'])), 'items[0].counselCodes')
  assertEquals(fieldOf(c(['STS-CPL-R'])), 'items[0].counselCodes')
})

Deno.test('parseIntake: 같은 상품주문번호나 같은 코드가 한 요청에 두 번 있으면 거절한다', () => {
  assertEquals(fieldOf({ ...order(), items: [item(), item()] }), 'items[1].productOrderNo')
  assertEquals(fieldOf({ ...order(), items: [item(), { ...item(), productOrderNo: '2026120498765402' }] }), 'items[1].codes[0].code')
})
