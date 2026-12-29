// 구매 건의 검사 실시 현황(구매자 아래 검사 목록). 실시 상태 값은 서랍 app.vouchers.exam_status 와 같다.
import { t, type CopyKey } from './copy.ko.ts'

export const EXAM_STATUSES = ['unused', 'in_progress', 'completed', 'deleted'] as const
export type ExamStatus = (typeof EXAM_STATUSES)[number]

export function examStatusLabel(s: string): string {
  return (EXAM_STATUSES as readonly string[]).includes(s) ? t(`exam.status.${s}` as CopyKey) : s
}

export type PurchaseTest = {
  id: string
  test_name: string
  unit_no: number | null
  exam_status: ExamStatus
  exam_started_at: string | null
  exam_completed_at: string | null
  respondent_name: string | null
  result_url: string | null
}

export const PURCHASE_TEST_COLUMNS = 'id, test_name, unit_no, exam_status, exam_started_at, exam_completed_at, respondent_name, result_url'

// 지워진 검사 코드는 세지 않는다
export function liveTests<T extends { exam_status: string }>(tests: T[]): T[] {
  return tests.filter((x) => x.exam_status !== 'deleted')
}

export type ExamSummary = { total: number; completed: number }

export function examSummary(tests: { exam_status: string }[]): ExamSummary {
  const live = liveTests(tests)
  return { total: live.length, completed: live.filter((x) => x.exam_status === 'completed').length }
}
