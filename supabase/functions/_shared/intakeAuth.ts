// 인싸이트가 보낸 주문인지 확인한다. 서명 = HMAC-SHA256(비밀값, "<유닉스 초>.<본문 그대로>") 의 16진수.
// 비밀값이 없거나 짧으면 언제나 닫는다. 시각이 5분 넘게 어긋난 요청은 서명이 맞아도 받지 않는다
const WINDOW_MS = 5 * 60_000
const SECRET_MIN = 32
const enc = new TextEncoder()

const keyOf = (secret: string) => crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])

export async function signIntake(secret: string, timestamp: string, rawBody: string): Promise<string> {
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await keyOf(secret), enc.encode(`${timestamp}.${rawBody}`)))
  return Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function verifyIntake(
  secret: string | undefined, timestamp: string | null, signature: string | null, rawBody: string, now = Date.now(),
): Promise<boolean> {
  if (!secret || secret.length < SECRET_MIN) return false
  if (!timestamp || !/^\d{10}$/.test(timestamp) || Math.abs(now - Number(timestamp) * 1000) > WINDOW_MS) return false
  if (!signature || !/^[0-9a-f]{64}$/i.test(signature)) return false
  const bytes = Uint8Array.from(signature.match(/../g)!, (h) => parseInt(h, 16))
  // subtle.verify 는 비교 시간이 값에 따라 달라지지 않는다
  return await crypto.subtle.verify('HMAC', await keyOf(secret), bytes, enc.encode(`${timestamp}.${rawBody}`))
}
