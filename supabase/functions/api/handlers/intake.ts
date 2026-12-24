import { mockAdapters } from '../../_shared/adapters/mock.ts'
import { type IntakeItem, type IntakeOrder, parseIntake } from '../../_shared/core/intake.ts'
import { last4, maskName } from '../../_shared/core/phone.ts'
import { decrypt, encrypt, hmac, phoneHash, randomToken } from '../../_shared/crypto.ts'
import { isDevEnv } from '../../_shared/env.ts'
import { verifyIntake } from '../../_shared/intakeAuth.ts'
import { db, must } from '../lib/db.ts'
import { logEvent } from '../lib/events.ts'
import { ApiError, json } from '../lib/http.ts'
import { publicBase } from '../lib/messages.ts'
import { findOwner, nameKeyHash } from '../lib/owner.ts'
import { getSettings } from '../lib/settings.ts'

// 주문 받기 (연동 09 §2-2, mvp-build-plan 조각 1). 인싸이트가 코드 발급을 마친 주문을 서명해 보낸다.
// 200 { received: true } 이면 인싸이트는 코드 알림톡을 보내지 않는다. 그 밖의 답이면 지금처럼 코드 알림톡을 보낸다
// → 고객에게 링크를 보낼 수 없는 상태라면 반드시 거절해야 한다.
// 이름 · 번호 · 코드는 로그와 기록에 남기지 않는다

const BODY_MAX = 256 * 1024

// 같은 상품주문번호로 다시 왔을 때 내용이 같은지 보는 지문. 상품명 · 금액처럼 고객이 받을 것과 상관없는 값은 넣지 않는다
function contentHash(o: IntakeOrder, it: IntakeItem, phone: string, name: string): Promise<string> {
  const codes = it.codes.map((c) => [c.code, c.testItemId]).sort((a, b) => (a[0] < b[0] ? -1 : 1))
  return hmac(`intake:${JSON.stringify([o.orderNo, it.productOrderNo, phone, name, it.manageCode, it.quantity, codes, it.counselCode])}`)
}

async function toRow(o: IntakeOrder, it: IntakeItem, phone: string, name: string) {
  const unitOf = new Map<string, number>()
  return {
    productOrderNo: it.productOrderNo, hash: await contentHash(o, it, phone, name), productName: it.productName, optionName: it.optionName,
    manageCode: it.manageCode, quantity: it.quantity, paymentAmount: it.paymentAmount, counselCode: it.counselCode,
    vouchers: await Promise.all(it.codes.map(async (c) => {
      const unitNo = (unitOf.get(c.testItemId) ?? 0) + 1
      unitOf.set(c.testItemId, unitNo)
      return {
        testItemId: c.testItemId, testName: c.testName, unitNo, amount: Math.floor(it.paymentAmount / it.codes.length),
        codeEnc: await encrypt('B', c.code), codeHash: await hmac(`code:${c.code}`),
      }
    })),
  }
}

async function store(o: IntakeOrder): Promise<string> {
  const phone = await phoneHash(o.recipientPhone)
  const name = (await nameKeyHash(o.recipientName))!
  // 이름 열쇠가 생기기 전(11-11)에 만든 서랍이면 여기서 열쇠를 채운다 → DB 함수가 같은 서랍을 찾는다
  await findOwner(phone, o.recipientName, 'id, name_enc, name_key_hash')
  const token = randomToken(32)
  const { data, error } = await db().rpc('intake_order', {
    p: {
      orderNo: o.orderNo, paidAt: o.paidAt, ordererDiffers: o.ordererDiffers,
      recipient: {
        phoneEnc: await encrypt('A', o.recipientPhone), phoneHash: phone, phoneLast4: last4(o.recipientPhone),
        nameEnc: await encrypt('A', o.recipientName), nameMasked: maskName(o.recipientName), nameKeyHash: name,
      },
      ordererNameEnc: o.ordererName ? await encrypt('A', o.ordererName) : null, ordererNameMasked: o.ordererName ? maskName(o.ordererName) : null,
      tokenHash: await hmac(`box:${token}`), tokenEnc: await encrypt('B', token),
      items: await Promise.all(o.items.map((it) => toRow(o, it, phone, name))),
    },
  })
  if (error) {
    const reason = error.message.match(/INTAKE:([a-z_]+)/)?.[1]
    if (reason) throw new ApiError(reason === 'link_send_paused' ? 'MAINTENANCE' : 'CONFLICT', { reason })
    throw new Error(`intake store: ${error.message}`)
  }
  return data as string
}

// 서랍 링크 알림톡(T1). 지금은 가짜 발신함뿐이다(실제 발송은 조각 4).
// 실패해도 주문은 이미 받은 것이라 "받았다"고 답한다. 보내지 않은 주문은 서랍 운영의 비상 발송 목록에 남고, 같은 주문이 다시 오면 다시 보낸다
async function sendBoxLink(orderId: string): Promise<void> {
  const rows = must(await db().rpc('link_send_claim', { p_order_id: orderId }), 'link send claim') as
    { out_message_id: string; out_phone_enc: string; out_name_enc: string; out_token_enc: string }[]
  const m = rows[0]
  if (!m) return
  try {
    await mockAdapters(db(), (await getSettings()).mock_message_mode).message.send({
      messageId: m.out_message_id, purpose: 't1_box', toPhone: await decrypt('A', m.out_phone_enc), templateCode: 't1_box',
      variables: { receiver: await decrypt('A', m.out_name_enc) }, buttonUrl: `${publicBase()}/${await decrypt('B', m.out_token_enc)}`, fallbackSms: true,
    })
  } catch (e) {
    must(await db().rpc('link_send_release', { p_order_id: orderId, p_message_id: m.out_message_id }), 'link send release')
    throw e
  }
}

export async function intakeOrder(req: Request): Promise<Response> {
  if (Number(req.headers.get('content-length') ?? 0) > BODY_MAX) throw new ApiError('VALIDATION', { field: 'body' })
  const raw = await req.text()
  if (raw.length > BODY_MAX) throw new ApiError('VALIDATION', { field: 'body' })
  const ok = await verifyIntake(Deno.env.get('SEORAP_INTAKE_SECRET'), req.headers.get('x-seorap-timestamp'), req.headers.get('x-seorap-signature'), raw)
  if (!ok) throw new ApiError('FORBIDDEN')
  // 실제 발송기가 붙기 전에는 운영에서 주문을 받지 않는다. 받으면 고객이 링크도 코드도 못 받는다 (조각 4에서 푼다)
  if (!isDevEnv()) throw new ApiError('MAINTENANCE', { reason: 'sender_not_ready' })

  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    throw new ApiError('VALIDATION', { field: 'body' })
  }
  const parsed = parseIntake(body)
  if (!parsed.ok) {
    await logEvent('intake_rejected', { props: { reason: 'validation', field: parsed.field } })
    throw new ApiError('VALIDATION', { field: parsed.field })
  }
  const o = parsed.order
  let orderId: string
  try {
    orderId = await store(o)
  } catch (e) {
    await logEvent('intake_rejected', { props: { orderNo: o.orderNo, reason: e instanceof ApiError ? e.extra.reason : 'store_failed' } })
    throw e
  }
  try {
    await sendBoxLink(orderId)
  } catch (e) {
    console.error('box link send failed', e instanceof Error ? e.message : 'unknown')
  }
  await logEvent('intake_received', { orderId, props: { items: o.items.length } })
  return json(200, { received: true, orderNo: o.orderNo })
}
