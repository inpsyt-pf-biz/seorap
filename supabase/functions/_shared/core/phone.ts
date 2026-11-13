// 번호는 이 파일의 함수로만 다룬다 (수집·전달·OTP·번호 변경 공용)
// 숫자만 남긴 번호의 국가번호(0082·82)를 국내 0으로 바꾼다. 정규화와 입력 칸이 같은 규칙을 써야 붙여넣은 번호가 깨지지 않는다.
// 전각 숫자(０１０)는 NFKC 로 보통 숫자로 바꾼 뒤 숫자만 남긴다 (11-11 정형화)
function domesticDigits(input: string): string {
  let d = input.normalize('NFKC').replace(/\D/g, '')
  if (d.startsWith('0082')) d = d.slice(2)
  if (d.startsWith('82')) {
    const rest = d.slice(2)
    d = rest.startsWith('0') ? rest : '0' + rest
  }
  return d
}

export function normalizePhone(input: string): string | null {
  const d = domesticDigits(input)
  if (!/^(010\d{8}|01[16789]\d{7,8})$/.test(d)) return null
  return d
}

export function formatPhone(d: string): string {
  return d.length === 11
    ? `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`
    : `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`
}

export function maskPhone(d: string): string {
  const parts = formatPhone(d).split('-')
  return `${parts[0]}-****-${parts[2]}`
}

export function last4(d: string): string {
  return d.slice(-4)
}

export function maskName(name: string): string {
  const t = name.trim()
  if (t.length <= 1) return t
  if (t.length === 2) return t[0] + '*'
  return t[0] + '*'.repeat(t.length - 2) + t[t.length - 1]
}

export function formatPhoneInput(raw: string): string {
  const d = domesticDigits(raw).slice(0, 11)
  if (d.length <= 3) return d
  if (d.length <= 7) return `${d.slice(0, 3)}-${d.slice(3)}`
  return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`
}
