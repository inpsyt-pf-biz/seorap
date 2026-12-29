// 신청서 템플릿 편집 규칙 (서랍 B2). 문항 정의와 검사의 정본은 서랍 _shared/core/counselForm.ts 이고,
// 여기에는 편집 화면이 쓰는 이름표·새 문항 만들기·순서 바꾸기만 둔다.
import {
  STANDARD_FIELDS, WISH_AVAILABILITY, type AvailabilityConfig, type AvailabilityLabel, type FieldType, type FormDefinition, type FormField, type Provider,
  type StandardField,
} from '../../supabase/functions/_shared/core/counselForm.ts'
import { t, type CopyKey } from './copy.ko.ts'
import { errorText, type CounselError } from './errors.ts'
import type { PurchaseType } from './purchases.ts'

export type FormTemplateRow = {
  id: string; name: string; published_version: number | null; version: number; updated_at: string; link_count: number
}
export type FormTemplateDetail = { id: string; name: string; draft: FormDefinition; published_version: number | null; version: number }
export type FormLink = {
  manage_code: string; template_id: string; purchase_type: PurchaseType; flow: 'counsel_first'; enabled: boolean; label: string | null
}

export const FIELD_TYPES: FieldType[] = ['short', 'long', 'single', 'multi', 'date', 'availability', 'consent', 'providers', 'notice', 'section']
export const fieldTypeLabel = (ft: FieldType) => `forms.type.${ft}` as CopyKey
export const standardFieldLabel = (s: StandardField) => `forms.std.${s}` as CopyKey
export { STANDARD_FIELDS }

export const MANAGE_CODE_RE = /^[A-Za-z0-9_-]{1,20}$/

// 템플릿 화면의 오류 문장. 이름이 겹치면 센터 문장("같은 이름의 센터") 대신 템플릿 문장으로
export function formErrorText(e: CounselError): string {
  return e.code === 'DUPLICATE_NAME' ? t('forms.duplicateName') : errorText(e)
}

export function emptyDefinition(): FormDefinition {
  return { intro: '', fields: [] }
}

// 같은 템플릿 안에서 겹치지 않는 id (f1, f2, ...). 판이 바뀌어도 기존 문항 id 는 그대로 둔다
export function nextFieldId(fields: FormField[]): string {
  const used = new Set(fields.map((f) => f.id))
  for (let n = fields.length + 1; ; n++) if (!used.has(`f${n}`)) return `f${n}`
}

export function newField(type: FieldType, fields: FormField[]): FormField {
  const base: FormField = { id: nextFieldId(fields), type, label: '' }
  if (type === 'single' || type === 'multi') return { ...base, options: [] }
  // 희망 일정에 연결된 답만 상담센터에 보인다. 이 칸은 한 문항만 쓸 수 있다
  if (type === 'availability') {
    const linked = fields.some((f) => f.mapsTo === 'preferred_schedule')
    return { ...base, required: true, availability: structuredClone(WISH_AVAILABILITY), ...(linked ? {} : { mapsTo: 'preferred_schedule' as const }) }
  }
  if (type === 'consent') return { ...base, required: true, consentKind: 'third_party' }
  if (type === 'providers') return { ...base, label: t('forms.type.providers') }
  return base
}

// 편집기 미리보기의 "제공받는 업체 정보": 서랍이 받는 목록(rpc_seorap_form_for 의 providers)과 같은 규칙.
// 운영 중인 협력센터만 이름순, 업체명·대표 전화·주소만 (센터 목록은 본사를 이미 뺀 것)
export function previewProviders(centers: { name: string; status: string; phone: string | null; address: string | null }[]): Provider[] {
  return centers.filter((c) => c.status === 'active')
    .map((c) => ({ name: c.name, phone: c.phone, address: c.address }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
}

export function moveField(fields: FormField[], index: number, delta: -1 | 1): FormField[] {
  const to = index + delta
  if (to < 0 || to >= fields.length) return fields
  const next = [...fields]
  ;[next[index], next[to]] = [next[to], next[index]]
  return next
}

// 가능 시간대의 요일·시간대 줄 id (d1, s1, ...). 기존 줄 id(weekday 등)는 그대로 두고 겹치지 않게만 만든다
export function nextRowId(prefix: string, rows: { id: string }[]): string {
  const used = new Set(rows.map((r) => r.id))
  for (let n = 1; ; n++) if (!used.has(`${prefix}${n}`)) return `${prefix}${n}`
}

// 시간대 배지는 "오전 9~12시", "늦은 저녁 20~22시"처럼 이름과 시간을 한 칸에 쓴다. 시간 모양이 시작되기 전까지가 이름
const SLOT = /^(.*?\S) ((?:(?:오전|오후) ?)?\d{1,2}(?:[:시]| ?[~∼～-]).*)$/
export function parseSlot(text: string): { label: string; hours: string } {
  const s = text.trim().replace(/\s+/g, ' ')
  const [, label = s, hours = ''] = SLOT.exec(s) ?? []
  return { label, hours }
}
export const slotText = (s: { label: string; hours: string }) => [s.label, s.hours].filter(Boolean).join(' ')

const tidyList = (xs: string[]) => xs.map((x) => x.trim()).filter(Boolean)

function tidyAvailability(a: AvailabilityConfig): AvailabilityConfig {
  const labels: NonNullable<AvailabilityConfig['labels']> = {}
  for (const [k, v] of Object.entries(a.labels ?? {}) as [AvailabilityLabel, string | undefined][]) {
    if (v?.trim()) labels[k] = v.trim()
  }
  const { labels: _drop, ...rest } = a
  return {
    ...rest,
    days: a.days.map((d) => ({ ...d, label: d.label.trim() })).filter((d) => d.label),
    slots: a.slots.map((s) => ({ ...s, label: s.label.trim(), hours: s.hours.trim() })).filter((s) => s.label),
    methods: tidyList(a.methods),
    contactTimes: tidyList(a.contactTimes),
    ...(Object.keys(labels).length ? { labels } : {}),
  }
}

// 게시 직전 정리: 빈 선택지·빈 줄을 빼고 앞뒤 공백을 지운다
export function tidyDefinition(def: FormDefinition): FormDefinition {
  return {
    intro: def.intro.trim(),
    fields: def.fields.map((f) => ({
      ...f,
      label: f.label.trim(),
      ...(f.help !== undefined ? { help: f.help.trim() || undefined } : {}),
      ...(f.options ? { options: tidyList(f.options) } : {}),
      ...(f.availability ? { availability: tidyAvailability(f.availability) } : {}),
    })),
  }
}
