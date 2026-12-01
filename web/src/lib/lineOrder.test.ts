import { describe, expect, it } from 'vitest'
import type { BoxLine } from '@core/apiTypes.ts'
import type { LineStatus } from '@core/lineStatus.ts'
import { splitLines } from './lineOrder'

// 조각 ② (01-plan §0 11-17 시안): 묶음 안에서 남은 검사를 위로, 내가 한 검사는 그 아래, 전달한 검사는 따로 맨 아래
const l = (id: string, status: LineStatus, forwardTo: BoxLine['forwardTo'] = null): BoxLine => ({
  voucherId: id, testItemId: 'T', testName: '검사', unitNo: 1, unitsOfTest: 1, firstLaunchedAt: null, forwardTo, recipientLabels: [], status,
})
const ids = (xs: BoxLine[]) => xs.map((x) => x.voucherId)

describe('splitLines', () => {
  it('남은 검사 → 내가 한 검사 → 쓸 수 없는 줄, 전달한 검사는 따로', () => {
    const r = splitLines([
      l('done', { label: '실시함', tone: 'info', actions: ['result'] }),
      l('fwd', { label: '김영희님께 전달', tone: 'warm', actions: ['resend'] }, { name: '김영희', phone: '010' }),
      l('cancel', { label: '취소됨', tone: 'muted', actions: [] }),
      l('todo', { label: '실시 전', tone: 'neutral', actions: ['launch', 'forward'] }),
      l('going', { label: '응시 중', tone: 'info', actions: ['continue'] }),
    ])
    expect(ids(r.main)).toEqual(['todo', 'going', 'done', 'cancel'])
    expect(ids(r.forwarded)).toEqual(['fwd'])
  })
  it('상담 전 꺼진 버튼 · 준비 중 · 문의하기 줄도 할 일 쪽, 같은 무리 안에서는 원래 순서', () => {
    const r = splitLines([
      l('a', { label: '실시함', tone: 'info', actions: ['result'] }),
      l('wait', { label: '대기 중', tone: 'neutral', actions: [], disabled: ['launch', 'forward'] }),
      l('prep', { label: '준비 중', tone: 'muted', actions: [] }),
      l('ask', { label: '코드 확인함', tone: 'info', actions: ['contact'] }),
    ])
    expect(ids(r.main)).toEqual(['wait', 'prep', 'ask', 'a'])
  })
  it('링크로 직접 전달한 줄(받는 분 이름 없음)도 전달한 검사', () => {
    const r = splitLines([l('d', { label: '링크로 전달함', tone: 'warm', actions: ['reforward'] })])
    expect(ids(r.forwarded)).toEqual(['d'])
  })
})
