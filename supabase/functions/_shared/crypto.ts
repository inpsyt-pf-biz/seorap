// HMAC·AES-GCM·무작위 토큰. 키는 환경변수(base64 32바이트), 처음 쓸 때 읽는다.
const enc = new TextEncoder()
const dec = new TextDecoder()
const keyCache = new Map<string, Promise<CryptoKey>>()

function b64(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s)
}
function unb64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export function decodeKey(name: string, b64: string): Uint8Array<ArrayBuffer> {
  try {
    const bytes = unb64(b64.trim())
    if (bytes.length !== 32) throw new Error(`${name} must be base64 of 32 bytes`)
    return bytes
  } catch (e) {
    if (e instanceof Error && e.message.includes('must be base64 of 32 bytes')) throw e
    throw new Error(`${name} must be base64 of 32 bytes`)
  }
}

function envKey(name: string): Uint8Array<ArrayBuffer> {
  const v = Deno.env.get(name)
  if (!v) throw new Error(`missing env ${name}`)
  return decodeKey(name, v)
}

function hmacKey(): Promise<CryptoKey> {
  if (!keyCache.has('hmac')) {
    keyCache.set('hmac', crypto.subtle.importKey('raw', envKey('SEORAP_HMAC_KEY'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']))
  }
  return keyCache.get('hmac')!
}
function aesKey(name: 'A' | 'B'): Promise<CryptoKey> {
  const id = `aes${name}`
  if (!keyCache.has(id)) {
    keyCache.set(id, crypto.subtle.importKey('raw', envKey(`SEORAP_ENC_KEY_${name}`), 'AES-GCM', false, ['encrypt', 'decrypt']))
  }
  return keyCache.get(id)!
}

export async function hmac(value: string): Promise<string> {
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(), enc.encode(value)))
  return Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('')
}

export function phoneHash(digits: string): Promise<string> {
  return hmac(`phone:${digits}`)
}

export async function encrypt(key: 'A' | 'B', plain: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(key), enc.encode(plain)))
  return `v1.${b64(iv)}.${b64(ct)}`
}

export async function decrypt(key: 'A' | 'B', payload: string): Promise<string> {
  const parts = payload.split('.')
  if (parts.length !== 3 || parts[0] !== 'v1' || !parts[1] || !parts[2]) throw new Error('bad ciphertext')
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(parts[1]) }, await aesKey(key), unb64(parts[2]))
  return dec.decode(pt)
}

// PIN 은 6자리라 경우의 수가 적다. 서버 비밀값(HMAC 키)을 먼저 섞어 DB 만 새어도 맞혀 볼 수 없게 하고,
// 사람마다 다른 salt 로 PBKDF2 를 한 번 더 건다. 저장 형식 v1.salt.hash
const PIN_ITERATIONS = 100_000
async function pinBits(pin: string, salt: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const base = await crypto.subtle.importKey('raw', enc.encode(await hmac(`pin:${pin}`)), 'PBKDF2', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PIN_ITERATIONS }, base, 256))
}

export async function hashPin(pin: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  return `v1.${b64(salt)}.${b64(await pinBits(pin, salt))}`
}

export async function verifyPin(pin: string, stored: string): Promise<boolean> {
  const parts = stored.split('.')
  if (parts.length !== 3 || parts[0] !== 'v1' || !parts[1] || !parts[2]) return false
  const want = unb64(parts[2])
  const got = await pinBits(pin, unb64(parts[1]))
  let diff = want.length ^ got.length
  for (let i = 0; i < Math.min(want.length, got.length); i++) diff |= want[i] ^ got[i]
  return diff === 0
}

const ALPHABET ='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
export function randomToken(len = 32): string {
  let out = ''
  while (out.length < len) {
    for (const b of crypto.getRandomValues(new Uint8Array(len * 2))) {
      if (b < 248 && out.length < len) out += ALPHABET[b % 62] // 248 = 62 * 4, 치우침 없이
    }
  }
  return out
}

export function sixDigits(): string {
  const limit = 4_294_000_000 // 1,000,000의 배수 이하만 받는다
  for (;;) {
    const n = crypto.getRandomValues(new Uint32Array(1))[0]
    if (n < limit) return String(n % 1_000_000).padStart(6, '0')
  }
}
