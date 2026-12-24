import { nameKey, normalizeName } from './name.ts'
import { normalizePhone } from './phone.ts'

// 인싸이트가 넘겨주는 주문 (연동 09 §2-2)의 검사. 모양이 틀리면 어느 칸인지만 알려 주고 값은 돌려주지 않는다(개인정보).
// 틀린 주문을 고쳐 받지 않는다: 거절하면 인싸이트가 지금처럼 코드 알림톡을 보내므로 고객은 코드를 받는다
export type IntakeCode = { code: string; testItemId: string; testName: string }
export type IntakeItem = {
  productOrderNo: string; productName: string; optionName: string | null; manageCode: string
  quantity: number; paymentAmount: number; codes: IntakeCode[]
  // 상담 종류 코드 (01-plan §0 11-17). 신청서는 이 코드로 고른다. 상담이 없으면 null
  counselCode: string | null
}
export type IntakeOrder = {
  orderNo: string; paidAt: string; recipientName: string; recipientPhone: string
  ordererName: string | null; ordererDiffers: boolean; items: IntakeItem[]
}
export type IntakeResult = { ok: true; order: IntakeOrder } | { ok: false; field: string }

const ORDER_NO = /^\d{1,30}$/
const MANAGE_CODE = /^[A-Za-z0-9_-]{1,50}$/
// 상담 어드민의 신청서 연결 칸이 20자까지다
const COUNSEL_CODE = /^CS-[A-Za-z0-9_-]{1,17}$/
const TEST_CODE = /^[A-Za-z0-9-]{4,50}$/
const ITEMS_MAX = 50
const CODES_MAX = 200

class Bad extends Error {}
const bad = (field: string): never => {
  throw new Bad(field)
}
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function text(v: unknown, field: string, max = 200): string {
  const s = typeof v === 'string' ? v.trim() : ''
  return s && s.length <= max ? s : bad(field)
}
function match(v: unknown, re: RegExp, field: string): string {
  return typeof v === 'string' && re.test(v) ? v : bad(field)
}
function int(v: unknown, min: number, field: string): number {
  return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= 1_000_000_000 ? v : bad(field)
}

// "2026-12-04 10:32" 처럼 시간대가 없으면 한국 시각으로 읽는다
function paidAt(v: unknown): string {
  const m = typeof v === 'string' ? v.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(:\d{2})?(?:\.\d{1,6})?(Z|[+-]\d{2}:\d{2})?$/) : null
  if (!m) return bad('paidAt')
  const wall = `${m[1]}T${m[2]}${m[3] ?? ':00'}`
  // 2월 31일처럼 없는 날짜가 다음 달로 넘어가지 않게, 되돌린 값이 같은지 본다
  const check = new Date(`${wall}Z`)
  if (Number.isNaN(check.getTime()) || check.toISOString().slice(0, 19) !== wall) return bad('paidAt')
  const d = new Date(`${wall}${m[4] ?? '+09:00'}`)
  return Number.isNaN(d.getTime()) ? bad('paidAt') : d.toISOString()
}

function parseItem(v: unknown, at: string): IntakeItem {
  if (!isObj(v)) return bad(at)
  const rawCodes = v.codes ?? []
  if (!Array.isArray(rawCodes) || rawCodes.length > CODES_MAX) return bad(`${at}.codes`)
  const rawCounsel = v.counselCodes ?? []
  if (!Array.isArray(rawCounsel)) return bad(`${at}.counselCodes`)
  const counsel = [...new Set(rawCounsel.map((c) => match(c, COUNSEL_CODE, `${at}.counselCodes`)))]
  if (counsel.length > 1) return bad(`${at}.counselCodes`)
  if (!rawCodes.length && !counsel.length) return bad(`${at}.codes`)
  return {
    productOrderNo: match(v.productOrderNo, ORDER_NO, `${at}.productOrderNo`),
    productName: text(v.productName, `${at}.productName`),
    optionName: v.optionName == null || v.optionName === '' ? null : text(v.optionName, `${at}.optionName`, 500),
    manageCode: match(v.manageCode, MANAGE_CODE, `${at}.manageCode`),
    quantity: int(v.quantity, 1, `${at}.quantity`),
    paymentAmount: int(v.paymentAmount, 0, `${at}.paymentAmount`),
    codes: rawCodes.map((c, i) => {
      const p = `${at}.codes[${i}]`
      if (!isObj(c)) return bad(p)
      return { code: match(c.code, TEST_CODE, `${p}.code`), testItemId: text(c.testItemId, `${p}.testItemId`, 100), testName: text(c.testName, `${p}.testName`) }
    }),
    counselCode: counsel[0] ?? null,
  }
}

function parseOrder(b: unknown): IntakeOrder {
  if (!isObj(b)) return bad('body')
  const orderNo = match(b.orderNo, ORDER_NO, 'orderNo')
  const paid = paidAt(b.paidAt)
  const r = isObj(b.recipient) ? b.recipient : bad('recipient')
  const recipientName = (typeof r.name === 'string' && nameKey(r.name) ? normalizeName(r.name) : null) ?? bad('recipient.name')
  const recipientPhone = (typeof r.phone === 'string' ? normalizePhone(r.phone) : null) ?? bad('recipient.phone')
  const ordererName = b.ordererName == null || b.ordererName === ''
    ? null
    : (typeof b.ordererName === 'string' ? normalizeName(b.ordererName) : null) ?? bad('ordererName')
  if (!Array.isArray(b.items) || !b.items.length || b.items.length > ITEMS_MAX) return bad('items')
  const items = b.items.map((x, i) => parseItem(x, `items[${i}]`))
  const seenItems = new Set<string>()
  const seenCodes = new Set<string>()
  items.forEach((it, i) => {
    if (seenItems.has(it.productOrderNo)) bad(`items[${i}].productOrderNo`)
    seenItems.add(it.productOrderNo)
    it.codes.forEach((c, j) => {
      if (seenCodes.has(c.code)) bad(`items[${i}].codes[${j}].code`)
      seenCodes.add(c.code)
    })
  })
  return {
    orderNo, paidAt: paid, recipientName, recipientPhone, ordererName,
    ordererDiffers: ordererName !== null && nameKey(ordererName) !== nameKey(recipientName), items,
  }
}

export function parseIntake(body: unknown): IntakeResult {
  try {
    return { ok: true, order: parseOrder(body) }
  } catch (e) {
    if (e instanceof Bad) return { ok: false, field: e.message }
    throw e
  }
}
