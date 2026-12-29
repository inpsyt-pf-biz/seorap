import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { t } from '@core/copy.ko.ts'
import { type Answers, type FormDefinition, WISH_AVAILABILITY } from '@core/counselForm.ts'
import CounselSteps from './CounselSteps'

afterEach(cleanup)

// 11-10 상담메인 새 판의 모양을 줄인 정의
const DEF: FormDefinition = {
  intro: '안내',
  fields: [
    { id: 'c1', type: 'consent', label: '개인정보 제3자 제공 동의', required: true, consentKind: 'third_party', help: '제공받는 자: 상담센터' },
    { id: 'c3', type: 'consent', label: '취소 및 환불 규정 확인', required: true, consentKind: 'refund' },
    { id: 'birth', type: 'date', label: '생년월일', required: true, mapsTo: 'client_birth' },
    { id: 'topics', type: 'multi', label: '이야기하고 싶은 주제를 골라 주세요', options: ['소통', '대인관계 (예: 여사친·남사친)'], other: true },
    { id: 'span', type: 'single', label: '{{topics}}에 대해 갈등이 있었다면, 지속된 기간을 알려 주세요', required: true, options: ['최근 3개월 이내', '1년~3년'], showIf: { field: 'topics' } },
    { id: 'c2', type: 'consent', label: '민감정보 수집·이용 동의(선택)', consentKind: 'sensitive', help: '보유·이용 기간: 상담 종료 후 2주' },
    { id: 'drug', type: 'long', label: '복용 중인 약이나 진단받은 질환이 있나요?', sensitive: true },
    { id: 'exp', type: 'single', label: '심리상담을 받아 본 적 있나요?', options: ['있어요', '없어요'] },
  ],
}

function Harness({ onSubmit }: { onSubmit: (a: Answers) => void }) {
  const [v, setV] = useState<Answers>({})
  return <CounselSteps definition={DEF} value={v} onChange={setV} onSubmit={onSubmit} />
}
const heading = () => screen.getByRole('heading', { level: 2 }).textContent

const agreeSheet = async () => userEvent.click(await screen.findByRole('button', { name: t('steps.sheet.agree') }))
// 시작하기 → 약관 2개를 시트로 차례로 동의
const agreeTerms = async () => {
  await userEvent.click(await screen.findByRole('button', { name: t('steps.begin') }))
  await agreeSheet()
  await agreeSheet()
}
const toTopics = async () => {
  await agreeTerms()
  await userEvent.type(await screen.findByLabelText('생년월일'), '19950312')
  await screen.findByRole('heading', { name: '이야기하고 싶은 주제를 골라 주세요' })
}

describe('상담 신청서 단계형 화면', () => {
  it('시작하기를 누르면 약관을 하나씩 시트로 보여 주고, 마지막 약관에 동의하면 첫 질문으로 간다', async () => {
    render(<Harness onSubmit={vi.fn()} />)
    expect(heading()).toBe(t('steps.start.title'))
    await userEvent.click(screen.getByRole('button', { name: t('steps.begin') }))
    const first = await screen.findByRole('dialog', { name: '개인정보 제3자 제공 동의' })
    expect(first.textContent).toContain(t('steps.sheet.count', { i: 1, n: 2 }))
    expect(first.textContent).toContain('제공받는 자: 상담센터')
    await agreeSheet()
    const second = await screen.findByRole('dialog', { name: '취소 및 환불 규정 확인' })
    expect(second.textContent).toContain(t('steps.sheet.count', { i: 2, n: 2 }))
    // 필수 약관에는 "동의하지 않기"가 없다
    expect(screen.queryByRole('button', { name: t('steps.sheet.decline') })).toBeNull()
    await agreeSheet()
    expect(await screen.findByLabelText('생년월일')).toBeTruthy()
  })

  it('시트를 중간에 닫으면 시작 화면에 남고, 다시 시작하면 아직 동의하지 않은 약관부터 보여 준다', async () => {
    render(<Harness onSubmit={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: t('steps.begin') }))
    await agreeSheet()
    await screen.findByRole('dialog', { name: '취소 및 환불 규정 확인' })
    await userEvent.click(screen.getByRole('button', { name: t('steps.sheet.close') }))
    // 시트가 닫히는 동안에는 뒤 화면이 가려져 있다
    expect(await screen.findByRole('heading', { level: 2, name: t('steps.start.title') })).toBeTruthy()
    expect(screen.getByRole('button', { name: /개인정보 제3자 제공 동의/ }).textContent).toContain(t('steps.agreed'))
    await userEvent.click(screen.getByRole('button', { name: t('steps.begin') }))
    expect(await screen.findByRole('dialog', { name: '취소 및 환불 규정 확인' })).toBeTruthy()
  })

  it('생년월일은 8자리를 다 쓰면 만 나이를 보여 주고 넘어가며, 없는 날짜면 멈춰서 알린다', async () => {
    render(<Harness onSubmit={vi.fn()} />)
    await agreeTerms()
    await userEvent.type(await screen.findByLabelText('생년월일'), '19951332')
    expect(screen.getByText(t('form.error.format'))).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
    await userEvent.clear(screen.getByLabelText('생년월일'))
    await userEvent.type(screen.getByLabelText('생년월일'), '19950312')
    expect(screen.getByRole('status').textContent).toMatch(/^만 \d+세$/)
    expect(await screen.findByRole('heading', { name: '이야기하고 싶은 주제를 골라 주세요' })).toBeTruthy()
  })

  it('생년월일은 6자리(950312)로 쓰면 바로 넘어가고, 돌아오면 6자리로 보인다', async () => {
    render(<Harness onSubmit={vi.fn()} />)
    await agreeTerms()
    await userEvent.type(await screen.findByLabelText('생년월일'), '950312')
    // 시트가 닫히는 잠깐 동안 뒤 화면이 접근성 트리에서 가려져 있어 글자로 찾는다
    expect(screen.getByText(/^만 \d+세$/)).toBeTruthy()
    await screen.findByRole('heading', { name: '이야기하고 싶은 주제를 골라 주세요' })
    await userEvent.click(screen.getByRole('button', { name: t('steps.back') }))
    expect((await screen.findByLabelText('생년월일') as HTMLInputElement).value).toBe('950312')
  })

  it('19·20으로 시작하는 6자리는 8자리를 쓰는 중일 수 있어 기다리고, 엔터를 누르면 6자리로 읽는다', async () => {
    const onSubmit = vi.fn()
    render(<Harness onSubmit={onSubmit} />)
    await agreeTerms()
    await userEvent.type(await screen.findByLabelText('생년월일'), '010203')
    await screen.findByRole('heading', { name: '이야기하고 싶은 주제를 골라 주세요' })
    await userEvent.click(screen.getByRole('button', { name: t('steps.back') }))
    const input = await screen.findByLabelText('생년월일')
    await userEvent.clear(input)
    await userEvent.type(input, '200101')
    expect(screen.getByLabelText('생년월일')).toBeTruthy()
    await userEvent.type(input, '{Enter}')
    await screen.findByRole('heading', { name: '이야기하고 싶은 주제를 골라 주세요' })
    await userEvent.click(screen.getByRole('button', { name: t('steps.skip') }))
    await userEvent.click(await screen.findByRole('button', { name: t('steps.sensitive.skip') }))
    await userEvent.click(await screen.findByRole('button', { name: '없어요' }))
    await screen.findByText(t('steps.review.title'))
    await userEvent.click(screen.getByRole('button', { name: t('steps.submit') }))
    expect(onSubmit.mock.calls[0][0].birth).toBe('2020-01-01')
  })

  it('민감정보는 "동의하고 적기"를 누르면 약관 시트를 먼저 보여 주고, 동의하면 그 질문으로 간다', async () => {
    render(<Harness onSubmit={vi.fn()} />)
    await toTopics()
    await userEvent.click(screen.getByRole('button', { name: t('steps.skip') }))
    await userEvent.click(await screen.findByRole('button', { name: t('steps.sensitive.agree') }))
    const sheet = await screen.findByRole('dialog', { name: '민감정보 수집·이용 동의(선택)' })
    expect(sheet.textContent).toContain('보유·이용 기간')
    await agreeSheet()
    expect(await screen.findByLabelText('복용 중인 약이나 진단받은 질환이 있나요?')).toBeTruthy()
  })

  it('기타는 누르면 그 자리가 입력 칸이 되고, 고른 주제가 다음 질문 제목에 들어간다', async () => {
    render(<Harness onSubmit={vi.fn()} />)
    await toTopics()
    await userEvent.click(screen.getByRole('button', { name: '소통' }))
    await userEvent.click(screen.getByRole('button', { name: '대인관계 (예: 여사친·남사친)' }))
    const other = screen.getByRole('textbox', { name: t('form.other') }) as HTMLInputElement
    expect(other.placeholder).toBe(t('form.other'))
    await userEvent.click(other)
    expect(document.activeElement).toBe(other)
    expect(other.placeholder).toBe(t('form.otherPlaceholder'))
    await userEvent.type(other, '육아{Enter}')
    expect(await screen.findByRole('heading', { name: '소통, 대인관계, 육아에 대해 갈등이 있었다면, 지속된 기간을 알려 주세요' })).toBeTruthy()
  })

  it('주제를 고르지 않고 넘기면 기간 질문도 건너뛴다', async () => {
    render(<Harness onSubmit={vi.fn()} />)
    await toTopics()
    await userEvent.click(screen.getByRole('button', { name: t('steps.skip') }))
    // 다음은 민감정보 동의 화면: 제목은 그 뒤 질문
    expect(await screen.findByRole('heading', { name: '복용 중인 약이나 진단받은 질환이 있나요?' })).toBeTruthy()
    expect(screen.getByRole('button', { name: t('steps.sensitive.agree') })).toBeTruthy()
  })

  it('민감정보 동의를 하지 않으면 그 질문을 건너뛰고, 내는 답에는 숨은 답이 없다', async () => {
    const onSubmit = vi.fn()
    render(<Harness onSubmit={onSubmit} />)
    await toTopics()
    await userEvent.click(screen.getByRole('button', { name: '소통' }))
    await userEvent.click(screen.getByRole('button', { name: t('steps.next') }))
    await userEvent.click(await screen.findByRole('button', { name: '1년~3년' }))
    await userEvent.click(await screen.findByRole('button', { name: t('steps.sensitive.skip') }))
    await userEvent.click(await screen.findByRole('button', { name: '없어요' }))
    // 확인 화면에서 주제를 지우러 돌아갔다가 오면, 숨은 기간 답은 빠진다
    await screen.findByText(t('steps.review.title'))
    await userEvent.click(screen.getByRole('button', { name: /이야기하고 싶은 주제/ }))
    await userEvent.click(await screen.findByRole('button', { name: '소통' }))
    await userEvent.click(screen.getByRole('button', { name: t('steps.skip') }))
    await screen.findByText(t('steps.review.title'))
    await userEvent.click(screen.getByRole('button', { name: t('steps.submit') }))
    expect(onSubmit).toHaveBeenCalledWith({ c1: true, c3: true, birth: '1995-03-12', topics: [], c2: false, exp: '없어요' })
  })

  it('확인 화면에서 줄을 누르면 그 질문으로 가고, 답하면 확인 화면으로 돌아온다', async () => {
    render(<Harness onSubmit={vi.fn()} />)
    await toTopics()
    await userEvent.click(screen.getByRole('button', { name: t('steps.skip') }))
    await userEvent.click(await screen.findByRole('button', { name: t('steps.sensitive.skip') }))
    await userEvent.click(await screen.findByRole('button', { name: '있어요' }))
    await screen.findByText(t('steps.review.title'))
    await userEvent.click(screen.getByRole('button', { name: /심리상담을 받아 본 적/ }))
    await userEvent.click(await screen.findByRole('button', { name: '없어요' }))
    expect(await screen.findByText(t('steps.review.title'))).toBeTruthy()
    expect(screen.getByRole('button', { name: /심리상담을 받아 본 적/ }).textContent).toContain('없어요')
  })

  it('이전 질문 버튼으로 한 단계씩 돌아간다', async () => {
    render(<Harness onSubmit={vi.fn()} />)
    await toTopics()
    await userEvent.click(screen.getByRole('button', { name: t('steps.back') }))
    expect((await screen.findByLabelText('생년월일') as HTMLInputElement).value).toBe('950312')
  })
})

describe('가능 시간대의 질문 아래 설명 (11-10)', () => {
  it('상담 방식 질문 아래에 어드민에서 적은 설명이 보인다', async () => {
    const def: FormDefinition = {
      intro: '',
      fields: [{
        id: 'when', type: 'availability', label: '상담 가능한 시간대', required: true,
        availability: {
          days: [{ id: 'weekday', label: '평일' }], slots: [{ id: 'evening', label: '저녁', hours: '18~21시' }],
          askStartDate: false, methods: ['대면 (방문)', '비대면 (ZOOM)'], contactTimes: [],
          helps: { method: '대면 상담은 서울시 마포구 홍대입구 인근의 직영 상담센터에서 진행됩니다.' },
        },
      }],
    }
    function H() {
      const [v, setV] = useState<Answers>({})
      return <CounselSteps definition={def} value={v} onChange={setV} onSubmit={vi.fn()} />
    }
    render(<H />)
    await userEvent.click(screen.getByRole('button', { name: t('steps.begin') }))
    expect(await screen.findByText('대면 상담은 서울시 마포구 홍대입구 인근의 직영 상담센터에서 진행됩니다.')).toBeTruthy()
  })
})

describe('희망 상담일 (개발 계획 2단계)', () => {
  beforeEach(() => { vi.useFakeTimers({ now: new Date('2026-12-29T10:00:00+09:00'), shouldAdvanceTime: true, toFake: ['Date'] }) })
  afterEach(() => { vi.useRealTimers() })
  const WISH: FormDefinition = { intro: '', fields: [{ id: 'when', type: 'availability', label: '상담 가능한 시간대', required: true, mapsTo: 'preferred_schedule', availability: WISH_AVAILABILITY }] }
  const click = async (name: string) => userEvent.click(await screen.findByRole('button', { name }))
  function open() {
    const onSubmit = vi.fn()
    function H() {
      const [v, setV] = useState<Answers>({})
      return <CounselSteps definition={WISH} value={v} onChange={setV} onSubmit={onSubmit} />
    }
    render(<H />)
    return onSubmit
  }
  const toCalendar = async () => {
    await click(t('steps.begin'))
    await click('대면')
    await click('평일 저녁 상담 가능')
    await click(t('steps.next'))
    await screen.findByRole('heading', { name: t('form.avail.wish') })
  }

  it('오늘까지는 고를 수 없고, 다음 달로 넘겨 고르면 확인 화면과 답에 남는다. 확인 화면에서 바로 고칠 수 있다', async () => {
    const onSubmit = open()
    await toCalendar()
    expect(screen.getByText('상담센터에서 전화로 일정을 잡을 때 참고해요')).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '12월 29일(화)' }).disabled).toBe(true)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '12월 30일(수)' }).disabled).toBe(false)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: t('form.calendar.prev') }).disabled).toBe(true)
    await click(t('form.calendar.next'))
    expect(screen.getByText('2027년 1월')).toBeTruthy()
    await click('1월 6일(수)')
    expect(screen.getByRole('status').textContent).toBe('1월 6일(수)')
    await click(t('steps.next'))
    await click('평일 저녁')
    await screen.findByText(t('steps.review.title'))
    await userEvent.click(screen.getByRole('button', { name: /희망하는 상담일을 알려 주세요/ }))
    await click('1월 7일(목)')
    await click(t('steps.next'))
    expect((await screen.findByRole('button', { name: /희망하는 상담일을 알려 주세요/ })).textContent).toContain('1월 7일(목)')
    await click(t('steps.submit'))
    expect(onSubmit).toHaveBeenCalledWith({ when: { cells: ['weekday|evening'], wishDate: '2027-01-07', method: '대면', contactTime: '평일 저녁' } })
  })

  it('고르지 않고 넘어갈 수 있고, 고른 날을 다시 누르면 비워진다', async () => {
    open()
    await toCalendar()
    expect(screen.getByRole('status').textContent).toBe(t('form.avail.wishNone'))
    await click('12월 30일(수)')
    expect(screen.queryByRole('button', { name: t('steps.skip') })).toBeNull()
    await click('12월 30일(수)')
    await click(t('steps.skip'))
    await click('평일 저녁')
    expect((await screen.findByRole('button', { name: /희망하는 상담일을 알려 주세요/ })).textContent).toContain(t('steps.review.empty'))
  })

  it('쓰다가 날이 지나 희망일이 지났으면, 내기 전에 달력으로 돌아가 다시 고르게 한다', async () => {
    const onSubmit = open()
    await toCalendar()
    await click('12월 30일(수)')
    await click(t('steps.next'))
    await click('평일 저녁')
    await screen.findByText(t('steps.review.title'))
    vi.setSystemTime(new Date('2026-12-30T10:00:00+09:00'))
    await click(t('steps.submit'))
    expect(await screen.findByRole('heading', { name: t('form.avail.wish') })).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toBe(t('form.error.past_date'))
    expect(screen.getByRole('status').textContent).toBe(t('form.avail.wishNone'))
    expect(onSubmit).not.toHaveBeenCalled()
    await click('12월 31일(목)')
    expect(screen.queryByRole('alert')).toBeNull()
    // 나머지는 이미 답했으므로 바로 확인 화면으로 돌아온다
    await click(t('steps.next'))
    await screen.findByText(t('steps.review.title'))
    await click(t('steps.submit'))
    expect(onSubmit).toHaveBeenCalledWith({ when: { cells: ['weekday|evening'], wishDate: '2026-12-31', method: '대면', contactTime: '평일 저녁' } })
  })

  it('고른 날은 지우기 버튼으로도 비울 수 있다', async () => {
    open()
    await toCalendar()
    expect(screen.queryByRole('button', { name: t('form.calendar.clear') })).toBeNull()
    await click('12월 30일(수)')
    await click(t('form.calendar.clear'))
    expect(screen.getByRole('status').textContent).toBe(t('form.avail.wishNone'))
    expect(screen.getByRole('button', { name: t('steps.skip') })).toBeTruthy()
  })

  it('달력을 띄워 둔 채 달이 바뀌면 고를 수 있는 달을 보인다', async () => {
    vi.setSystemTime(new Date('2026-12-30T10:00:00+09:00'))
    open()
    await toCalendar()
    await click('12월 31일(목)')
    vi.setSystemTime(new Date('2026-12-31T10:00:00+09:00'))
    await click(t('steps.next'))
    expect(screen.getByRole('alert').textContent).toBe(t('form.error.past_date'))
    expect(screen.getByText('2027년 1월')).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: t('form.calendar.prev') }).disabled).toBe(true)
  })

  it('달력 화면을 띄워 둔 채 날이 지났으면 비우고, 고르지 않고 넘어갈 수 있다', async () => {
    open()
    await toCalendar()
    await click('12월 30일(수)')
    vi.setSystemTime(new Date('2026-12-30T10:00:00+09:00'))
    await click(t('steps.next'))
    expect(screen.getByRole('alert').textContent).toBe(t('form.error.past_date'))
    expect(screen.getByRole('status').textContent).toBe(t('form.avail.wishNone'))
    await click(t('steps.skip'))
    expect(await screen.findByRole('button', { name: '평일 저녁' })).toBeTruthy()
  })
})
