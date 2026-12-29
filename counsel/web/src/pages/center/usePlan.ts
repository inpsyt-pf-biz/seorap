import { useState } from 'react'
import {
  DEFAULT_DURATION, busyBlocks, canPick, firstWeek, freeTime, maxDuration, methodFromPreference, mondayOf, slotIso, slotOf, weekOf, type Slot,
} from '@counsel-core/booking.ts'
import { t } from '@counsel-core/copy.ko.ts'
import type { SessionMethod } from '@counsel-core/sessions.ts'
import type { CenterBookedDetail, CenterRequestDetail } from '../../lib/api'
import { useCenterHome } from './centerHome'

// 고객과 통화하며 시간을 정하거나 바꿀 때 쓰는 값: 고른 날짜와 시각, 길이, 상담 방식, 이미 잡힌 상담, 고객이 가능한 때.
// 확정된 상담이면 지금 일정에서 시작한다
export function usePlan(s: CenterRequestDetail | CenterBookedDetail) {
  const { home, reload } = useCenterHome()
  const wish = (s.seq === 1 && s.availability?.wish_date) || null
  const current = s.status !== 'requested' && s.scheduled_at ? { ...slotOf(s.scheduled_at), duration: s.duration_min ?? DEFAULT_DURATION } : null
  const [pick, setPick] = useState<Slot | null>(() => (current && canPick(current.day, current.minutes, new Date()) ? { day: current.day, minutes: current.minutes } : null))
  const [week, setWeek] = useState(() => (pick ? mondayOf(pick.day) : firstWeek(new Date(), wish ?? s.availability?.start_date)))
  // 고른 길이. 자정에 가까운 시각을 고르면 자정까지만 쓴다
  const [length, setLength] = useState(current?.duration ?? DEFAULT_DURATION)
  const duration = pick ? Math.min(length, maxDuration(pick.minutes)) : length
  const [method, setMethod] = useState<SessionMethod | ''>(() => (current ? (s.method as SessionMethod | null) ?? '' : methodFromPreference(s.preferred_method)))
  // 확정한 직후 목록이 먼저 새로 읽혀도 자기 자신과 겹친다고 하지 않게 이 건은 뺀다
  const booked = home.sessions.flatMap((x) => (x.id !== s.id && x.status === 'confirmed' && x.scheduled_at
    ? [{ id: x.id, name: x.client_name ?? t('center.empty'), scheduledAt: x.scheduled_at, duration: x.duration_min ?? DEFAULT_DURATION }] : []))
  return {
    center: home.center, reload, wish, current, free: freeTime(s.availability ?? null), booked, busy: busyBlocks(booked, weekOf(week)),
    week, setWeek, pick, setPick, at: pick ? slotIso(pick.day, pick.minutes) : null, duration, setLength, method, setMethod,
  }
}
export type Plan = ReturnType<typeof usePlan>
