import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BoxLine, BoxResponse } from '@core/apiTypes.ts'
import { tokens } from '../theme/seorap'
import BoxPage from './BoxPage'
import Placeholder from './Placeholder'

// vitest 에 globals 가 없어 RTL 의 자동 정리가 꺼져 있다. 테스트마다 직접 비우고, 가짜 fetch·location 도 되돌린다.
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })

const launchable: BoxLine = {
  voucherId: 'v1', testItemId: 'T', testName: 'STS 성인 기질검사', unitNo: 1, unitsOfTest: 1, firstLaunchedAt: null, forwardTo: null, recipientLabels: [],
  status: { label: '실시 전', tone: 'neutral', actions: ['launch', 'forward'] },
}
const forwarded: BoxLine = {
  ...launchable, voucherId: 'v2',
  forwardTo: { name: '홍길동', phone: '010-1234-5678' },
  status: { label: '홍길동님께 전달', tone: 'warm', actions: ['resend', 'reforward'] },
}
const boxOf = (lines: BoxLine[]): BoxResponse => ({
  ownerName: '김서랍', notStartedCount: lines.length, noticeBanner: null, pinSet: true, counsel: [],
  groups: [{ orderId: 'o1', purchasedAt: '2026-10-01T00:00:00.000Z', productName: 'STS', lineCount: lines.length, done: false, lines }],
})

// 경로별로 응답을 정하는 가짜 fetch. 서랍 조회는 항상 같은 서랍을 돌려준다.
function stubApi(lines: BoxLine[], routes: Record<string, () => Promise<Response>>) {
  const calls: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const path = url.replace(/^\/api\//, '')
    calls.push(path)
    if (path === 'box') return json(200, boxOf(lines))
    const route = routes[path]
    if (!route) throw new Error(`unexpected call: ${path}`)
    return route()
  }))
  return calls
}
const count = (calls: string[], path: string) => calls.filter((c) => c === path).length

function open() {
  render(<MemoryRouter><BoxPage /></MemoryRouter>)
}

describe('BoxPage 처리 중 잠금', () => {
  it('실시하기 연타는 한 번만 부르고, 성공하면 새 창으로 열고 서랍을 다시 불러온다', async () => {
    const assign = vi.fn()
    vi.stubGlobal('open', vi.fn(() => ({ opener: {}, close: vi.fn(), location: { set href(v: string) { assign(v) } } })))
    let release: (r: Response) => void = () => {}
    const calls = stubApi([launchable], {
      'voucher/launch': () => new Promise<Response>((resolve) => { release = resolve }),
    })
    open()
    const launch = await screen.findByRole('button', { name: '실시하기' })
    // 화면이 다시 그려지기 전에 두 번째 탭이 들어오는 연타를 한 번의 act 안에서 흉내 낸다
    act(() => { launch.click(); launch.click() })
    expect(count(calls, 'voucher/launch')).toBe(1)
    await act(async () => { release(json(200, { url: 'https://exam.test/start' })) })
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://exam.test/start'))
    // 서랍은 그대로 남아 있으므로 바뀐 상태(실시함)를 보이게 다시 불러온다
    await waitFor(() => expect(count(calls, 'box')).toBe(2))
  })

  it('실패하면 잠금이 풀려 다시 누를 수 있다', async () => {
    const calls = stubApi([launchable], {
      'voucher/launch': async () => json(500, { error: { code: 'UPSTREAM_FAILED' } }),
    })
    open()
    await userEvent.click(await screen.findByRole('button', { name: '실시하기' }))
    expect(await screen.findByText('잠시 문제가 생겼어요. 잠시 후 다시 시도해 주세요')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: '실시하기' }))
    await waitFor(() => expect(count(calls, 'voucher/launch')).toBe(2))
  })

  it('다시 보내기 확인을 연타해도 한 번만 보낸다', async () => {
    const calls = stubApi([forwarded], {
      'forward/resend': async () => json(200, { forwardId: 'f1', created: true }),
    })
    open()
    await userEvent.click(await screen.findByRole('button', { name: '다시 보내기' }))
    const confirm = await screen.findByRole('button', { name: '보내기' })
    act(() => { confirm.click(); confirm.click() })
    await waitFor(() => expect(count(calls, 'forward/resend')).toBe(1))
  })
})

// 성공 안내는 토스트(Snackbar), 오류는 화면 위 경고 창(Alert). 성공을 Alert 로 보이지 않는다.
const toastRoot = () => document.querySelector('.MuiSnackbar-root') as HTMLElement | null

// jsdom 의 getComputedStyle 은 @media 를 계산하지 않아 넓은 화면에서의 값을 못 준다. 화면 폭에 맞는 min-width 구간까지
// 이 요소에 걸린 규칙을 쓰인 순서대로 겹쳐 적용해 본다 (같은 우선순위에서는 뒤에 쓰인 규칙이 이긴다).
function effectiveStyle(el: Element, viewportWidth: number): Record<string, string> {
  // jsdom 이 모르는 선택자(::-moz-focus-inner 같은 브라우저 전용)는 걸리지 않은 것으로 본다
  const matches = (e: Element, selector: string) => { try { return e.matches(selector) } catch { return false } }
  const out: Record<string, string> = {}
  type MaybeMedia = CSSRule & { media?: { mediaText: string }; cssRules?: CSSRuleList; selectorText?: string; style?: CSSStyleDeclaration }
  const apply = (rules: CSSRuleList) => {
    for (const r of Array.from(rules) as MaybeMedia[]) {
      if (r.media && r.cssRules) {
        const min = /min-width:\s*(\d+)px/.exec(r.media.mediaText)
        if (min && viewportWidth >= Number(min[1])) apply(r.cssRules)
      } else if (r.selectorText && r.style && matches(el, r.selectorText)) {
        for (const name of Array.from(r.style)) out[name] = r.style.getPropertyValue(name)
      }
    }
  }
  for (const sheet of Array.from(document.styleSheets)) apply(sheet.cssRules)
  return out
}

describe('BoxPage 다시 보내기 결과 안내', () => {
  it('성공하면 받는 분 이름과 함께 토스트로 알리고, 성공 경고 창은 쓰지 않는다', async () => {
    stubApi([forwarded], { 'forward/resend': async () => json(200, { forwardId: 'f1', created: true }) })
    open()
    await userEvent.click(await screen.findByRole('button', { name: '다시 보내기' }))
    await userEvent.click(await screen.findByRole('button', { name: '보내기' }))
    const text = await screen.findByText('홍길동님께 보냈어요')
    expect(text.closest('.MuiSnackbar-root')).not.toBeNull()
    expect(text.closest('.MuiAlert-root')).toBeNull()
  })

  it('토스트는 3초 뒤에 사라진다', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      stubApi([forwarded], { 'forward/resend': async () => json(200, { forwardId: 'f1', created: true }) })
      open()
      await userEvent.click(await screen.findByRole('button', { name: '다시 보내기' }))
      await userEvent.click(await screen.findByRole('button', { name: '보내기' }))
      expect(await screen.findByText('홍길동님께 보냈어요')).toBeTruthy()
      await act(async () => { vi.advanceTimersByTime(2000) })
      expect(screen.queryByText('홍길동님께 보냈어요')).not.toBeNull() // 아직 3초가 안 됐다
      await act(async () => { vi.advanceTimersByTime(1500) }) // 3초가 지나 닫기 시작
      await act(async () => { vi.advanceTimersByTime(1000) }) // 사라지는 효과가 끝난다
      expect(screen.queryByText('홍길동님께 보냈어요')).toBeNull()
    } finally { vi.useRealTimers() }
  })

  it('토스트는 화면 아래 가운데, 주 컬럼 폭 안에 놓이고 아래 안전 여백을 둔다', async () => {
    stubApi([forwarded], { 'forward/resend': async () => json(200, { forwardId: 'f1', created: true }) })
    open()
    await userEvent.click(await screen.findByRole('button', { name: '다시 보내기' }))
    await userEvent.click(await screen.findByRole('button', { name: '보내기' }))
    await screen.findByText('홍길동님께 보냈어요')
    const root = toastRoot()!
    expect(root.className).toContain('MuiSnackbar-anchorOriginBottomCenter')
    const content = root.querySelector('.MuiSnackbarContent-root')!
    // MUI 기본은 600px 이상에서 위치를 따로 정하므로, 폰 폭과 넓은 화면 폭을 모두 본다
    for (const width of [390, 1280]) {
      const css = effectiveStyle(root, width)
      expect(css['max-width'], `${width}px`).toBe(`${tokens.layout.maxWidth}px`)
      expect(css.width, `${width}px`).toBe('100%')
      expect([css['margin-left'], css['margin-right']], `${width}px`).toEqual(['auto', 'auto'])
      expect([parseFloat(css.left), parseFloat(css.right)], `${width}px`).toEqual([0, 0])
      expect(css.transform, `${width}px`).toBe('none')
      expect(css.bottom, `${width}px`).toContain('env(safe-area-inset-bottom)')
      expect(effectiveStyle(content, width)['flex-grow'], `${width}px`).toBe('1')
    }
  })

  it('실패하면 경고 안내를 보이고 성공 안내는 없다', async () => {
    stubApi([forwarded], { 'forward/resend': async () => json(500, { error: { code: 'UPSTREAM_FAILED' } }) })
    open()
    await userEvent.click(await screen.findByRole('button', { name: '다시 보내기' }))
    await userEvent.click(await screen.findByRole('button', { name: '보내기' }))
    const text = await screen.findByText('잠시 문제가 생겼어요. 잠시 후 다시 시도해 주세요')
    expect(text.closest('[role="alert"]')?.className).toContain('MuiAlert-colorWarning')
    expect(screen.queryByText('홍길동님께 보냈어요')).toBeNull()
    expect(toastRoot()).toBeNull() // 오류는 토스트가 아니다
  })
})

// 전달 시트는 [직접 전달]로 휴대폰 공유 창을 연다 (10-30). 시험에서는 공유 창을 바로 성공시킨다
const DIRECT = { url: 'https://seorap.test/f/abc', text: '문구 https://seorap.test/f/abc', kakaoText: '문구' }
function nativeShare() {
  Object.defineProperty(navigator, 'share', { value: vi.fn(async () => {}), configurable: true })
}
afterEach(() => { Reflect.deleteProperty(navigator, 'share') })

describe('BoxPage 전달 시트 결과', () => {
  it('전달에 성공하면 시트를 닫고 서랍을 새로 불러온 뒤 토스트로 알린다', async () => {
    const calls = stubApi([launchable], { 'forward/direct': async () => json(200, DIRECT) })
    nativeShare()
    open()
    await userEvent.click(await screen.findByRole('button', { name: '전달하기' }))
    await userEvent.click(screen.getByRole('button', { name: '직접 전달' }))
    const text = await screen.findByText('전달했어요')
    expect(text.closest('.MuiSnackbar-root')).not.toBeNull()
    expect(text.closest('.MuiAlert-root')).toBeNull()
    expect(screen.queryByRole('button', { name: '직접 전달' })).toBeNull() // 시트는 닫혔다
    expect(count(calls, 'box')).toBe(2) // 처음 한 번 + 전달 뒤 새로고침
  })
})

const GENERIC = '잠시 문제가 생겼어요. 잠시 후 다시 시도해 주세요'
const EXPIRED = '다시 인증해 주세요. 받은 알림톡의 링크를 다시 눌러 주세요'

describe('BoxPage 세션 끝 판단', () => {
  it('세션 코드가 아닌 401(게이트웨이 등)은 다시 인증 화면이 아니라 오류 화면', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(401, { msg: 'Invalid JWT' })))
    open()
    expect(await screen.findByText(GENERIC)).toBeTruthy()
    expect(screen.queryByText(EXPIRED)).toBeNull()
  })

  it('SESSION_EXPIRED 면 다시 인증 화면', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(401, { error: { code: 'SESSION_EXPIRED' } })))
    open()
    expect(await screen.findByText(EXPIRED)).toBeTruthy()
  })
})

describe('BoxPage 코드 보기 없음 (10-29 검수)', () => {
  it('줄 카드에 [코드 보기]가 없다: 실시는 새 창으로 바로 연다', async () => {
    stubApi([launchable], {})
    open()
    await screen.findByRole('button', { name: '실시하기' })
    expect(screen.queryByRole('button', { name: '코드 보기' })).toBeNull()
  })
})

describe('BoxPage 로그아웃', () => {
  it('머리 판의 [설정]으로 설정 화면에 간다 (로그아웃은 설정 안에 있다)', async () => {
    stubApi([launchable], {})
    render(
      <MemoryRouter initialEntries={['/box']}>
        <Routes>
          <Route path="/box" element={<BoxPage />} />
          <Route path="/box/settings" element={<div>설정 화면</div>} />
        </Routes>
      </MemoryRouter>,
    )
    await userEvent.click(await screen.findByRole('button', { name: '설정' }))
    expect(await screen.findByText('설정 화면')).toBeTruthy()
  })

  it('그냥 첫 화면으로 오면 준비 중 안내 그대로', () => {
    render(<MemoryRouter initialEntries={['/']}><Placeholder /></MemoryRouter>)
    expect(screen.getByText('서비스를 준비하고 있어요.')).toBeTruthy()
  })
})

// 묶음 펼침: 처음 볼 때만 done 으로 정하고, 서랍을 다시 불러와도(동작 뒤·탭을 오간 뒤) 사용자가 보던 상태를 바꾸지 않는다.
// 펼침 기억은 화면을 다시 열어도 이어지므로, 시험마다 다른 주문 ID 를 쓴다.
describe('BoxPage 묶음 펼침', () => {
  const groupOf = (orderId: string, done: boolean, lines: BoxLine[]): BoxResponse => ({
    ownerName: '김서랍', notStartedCount: 0, noticeBanner: null, pinSet: true, counsel: [],
    groups: [{ orderId, purchasedAt: '2026-10-01T00:00:00.000Z', productName: 'STS', lineCount: lines.length, done, lines }],
  })
  const sent: BoxLine = { ...forwarded, voucherId: 'v1', status: { ...forwarded.status, actions: ['resend', 'reforward'] } }
  // 첫 조회는 할 일이 남은 묶음, 그 뒤 조회는 방금 전달해 끝난(done) 묶음
  function stubSequence(orderId: string) {
    let n = 0
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const path = url.replace(/^\/api\//, '')
      if (path === 'box') return json(200, n++ === 0 ? groupOf(orderId, false, [launchable]) : groupOf(orderId, true, [sent]))
      if (path === 'forward/direct') return json(200, DIRECT)
      throw new Error(`unexpected call: ${path}`)
    }))
  }
  const summary = () => screen.getByRole('button', { name: /2026-10-01 구매/ })
  async function forwardFirstLine() {
    nativeShare()
    await userEvent.click(await screen.findByRole('button', { name: '전달하기' }))
    await userEvent.click(screen.getByRole('button', { name: '직접 전달' }))
    await screen.findByText('전달했어요')
  }

  it('처음 볼 때 끝난 묶음은 접혀 있고, 눌러서 펼 수 있다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(200, groupOf('o-done', true, [sent]))))
    open()
    await screen.findByText('홍길동님께 전달')
    expect(summary().getAttribute('aria-expanded')).toBe('false')
    await userEvent.click(summary())
    expect(summary().getAttribute('aria-expanded')).toBe('true')
  })

  it('동작으로 묶음이 끝나도(done) 다시 불러온 뒤 펼친 채로 두고, MUI 경고도 없다', async () => {
    const errors = vi.spyOn(console, 'error')
    stubSequence('o-same')
    open()
    await screen.findByRole('button', { name: '실시하기' })
    expect(summary().getAttribute('aria-expanded')).toBe('true')
    await forwardFirstLine()
    expect(await screen.findByText('홍길동님께 전달')).toBeTruthy()
    expect(summary().getAttribute('aria-expanded')).toBe('true')
    expect(errors.mock.calls.some((c) => String(c[0]).includes('uncontrolled'))).toBe(false)
  })

  it('전달 이력 탭에 갔다 돌아와도 방금 동작한 묶음은 펼쳐져 있다', async () => {
    stubSequence('o-tab')
    render(
      <MemoryRouter initialEntries={['/box']}>
        <Routes>
          <Route path="/box" element={<BoxPage />} />
          <Route path="/box/history" element={<Link to="/box">back</Link>} />
        </Routes>
      </MemoryRouter>,
    )
    await forwardFirstLine()
    await userEvent.click(screen.getByRole('tab', { name: '전달 이력' }))
    await userEvent.click(await screen.findByRole('link', { name: 'back' }))
    expect(await screen.findByText('홍길동님께 전달')).toBeTruthy()
    expect(summary().getAttribute('aria-expanded')).toBe('true')
  })
})

describe('BoxPage 다른 분께 확인 문구', () => {
  it('링크로 전달한 줄은 받는 분 이름 없이 묻는다', async () => {
    const direct: BoxLine = {
      ...launchable, voucherId: 'v3', forwardTo: null,
      status: { label: '링크로 전달함', tone: 'info', actions: ['reforward'] },
    }
    stubApi([direct], {})
    open()
    await userEvent.click(await screen.findByRole('button', { name: '다른 분께' }))
    expect(await screen.findByText('복사해 둔 링크는 더 이상 열리지 않아요. 다른 분께 보낼까요?')).toBeTruthy()
    expect(screen.queryByText(/^님께/)).toBeNull()
  })

  it('이름·번호로 보낸 줄은 받는 분 이름을 넣어 묻는다', async () => {
    stubApi([forwarded], {})
    open()
    await userEvent.click(await screen.findByRole('button', { name: '다른 분께' }))
    expect(await screen.findByText('홍길동님께 보낸 링크는 더 이상 열리지 않아요. 다른 분께 보낼까요?')).toBeTruthy()
  })
})

// 이어서 하기는 응시 중일 때만, 실시한 줄은 [결과 보기]. 두 버튼은 한 줄에 함께 없다.
describe('BoxPage 결과 보기·이어서 하기', () => {
  const at = '2026-10-02T00:00:00.000Z'
  const launched: BoxLine = {
    ...launchable, voucherId: 'v-done', unitsOfTest: 2, unitNo: 1, firstLaunchedAt: at,
    status: { label: '실시함 (10-02)', tone: 'info', actions: ['result'] },
  }
  const inProgress: BoxLine = { ...launched, voucherId: 'v-prog', status: { label: '응시 중', tone: 'info', actions: ['continue'] } }
  const fresh: BoxLine = { ...launchable, voucherId: 'v-new', unitsOfTest: 2, unitNo: 2 }
  const CHOOSE = '이어서 할까요, 새 1매를 쓸까요?'

  // 실시 주소를 열기까지의 호출을 모은다: 어떤 줄로 launch 를 불렀는지, 어디로 이동했는지
  function stubLaunch(lines: BoxLine[]) {
    const assign = vi.fn()
    vi.stubGlobal('open', vi.fn(() => ({ opener: {}, close: vi.fn(), location: { set href(v: string) { assign(v) } } })))
    const ids: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const path = url.replace(/^\/api\//, '')
      if (path === 'box') return json(200, boxOf(lines))
      if (path === 'voucher/launch') {
        const id = JSON.parse(String(init?.body)).voucherId as string
        ids.push(id)
        return json(200, { url: `https://exam.test/${id}` })
      }
      throw new Error(`unexpected call: ${path}`)
    }))
    return { assign, ids }
  }

  it('[결과 보기]는 선택 창 없이 바로 플랫폼 주소를 연다', async () => {
    const { assign, ids } = stubLaunch([launched, fresh])
    open()
    await userEvent.click(await screen.findByRole('button', { name: '결과 보기' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://exam.test/v-done'))
    expect(ids).toEqual(['v-done'])
    expect(screen.queryByText(CHOOSE)).toBeNull()
  })

  it('실시한 줄(결과 보기)이 같은 검사에 있어도 새 1매는 선택 창 없이 바로 실시한다', async () => {
    const { assign, ids } = stubLaunch([launched, fresh])
    open()
    await userEvent.click(await screen.findByRole('button', { name: '실시하기' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://exam.test/v-new'))
    expect(ids).toEqual(['v-new'])
    expect(screen.queryByText(CHOOSE)).toBeNull()
  })

  it('같은 검사에 응시 중(이어서 하기)인 줄이 있으면 [실시하기]가 선택 창을 먼저 연다', async () => {
    const { assign, ids } = stubLaunch([inProgress, fresh])
    open()
    await userEvent.click(await screen.findByRole('button', { name: '실시하기' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(CHOOSE)).toBeTruthy()
    expect(ids).toEqual([])
    await userEvent.click(within(dialog).getByRole('button', { name: '이어서 하기' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://exam.test/v-prog'))
    expect(ids).toEqual(['v-prog'])
  })

  it('선택 창에서 [새 1매 쓰기]를 고르면 새 줄로 실시한다', async () => {
    const { assign, ids } = stubLaunch([inProgress, fresh])
    open()
    await userEvent.click(await screen.findByRole('button', { name: '실시하기' }))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '새 1매 쓰기' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://exam.test/v-new'))
    expect(ids).toEqual(['v-new'])
  })

  it('응시 중인 줄의 [이어서 하기]는 선택 창 없이 바로 그 줄로 연다', async () => {
    const { assign, ids } = stubLaunch([inProgress, fresh])
    open()
    await userEvent.click(await screen.findByRole('button', { name: '이어서 하기' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://exam.test/v-prog'))
    expect(ids).toEqual(['v-prog'])
    expect(screen.queryByText(CHOOSE)).toBeNull()
  })

})

describe('BoxPage 배치 (R1 restyle)', () => {
  it('주문 묶음은 상품명을 제목으로, 구매일을 그 아래 한 줄로 (매수 문구 없이) 보인다 (점 이음 없이)', async () => {
    stubApi([launchable, { ...launchable, voucherId: 'v3', unitNo: 2, unitsOfTest: 2 }], {})
    open()
    expect(await screen.findByText('STS')).toBeTruthy()
    expect(screen.getByText('2026-10-01 구매')).toBeTruthy()
  })
  it('묶음은 그림자 판으로 감싸지 않는다 (카드 안의 카드 해소)', async () => {
    stubApi([launchable], {})
    const { container } = render(<MemoryRouter><BoxPage /></MemoryRouter>)
    await screen.findByText('STS')
    const acc = container.querySelector('.MuiAccordion-root')!
    expect(acc.className).toMatch(/MuiPaper-elevation0/)
  })
  it('실시 전 매수가 0이면 요약 줄을 보이지 않는다', async () => {
    stubApi([forwarded], {})
    vi.mocked(fetch).mockImplementation(async (url) => {
      const path = String(url).replace(/^\/api\//, '')
      if (path === 'box') return json(200, { ...boxOf([forwarded]), notStartedCount: 0 })
      throw new Error(`unexpected call: ${path}`)
    })
    open()
    await screen.findByText('홍길동님께 전달')
    expect(screen.queryByText('실시 전 0매')).toBeNull()
  })
})

describe('BoxPage 묶음 (10-29 검수: 시각적 청킹)', () => {
  it('머리 판과 내용 영역이 나뉘고, 주문마다 제목과 줄이 한 덩어리(order)로 묶인다', async () => {
    stubApi([launchable, { ...launchable, voucherId: 'v3', unitNo: 2, unitsOfTest: 2 }], {})
    open()
    await screen.findByText('STS')
    const shell = document.querySelector('[data-region="shell"]')!
    const content = document.querySelector('[data-region="content"]')!
    expect(shell.contains(content)).toBe(false)
    const orders = content.querySelectorAll('[data-region="order"]')
    expect(orders.length).toBe(1)
    expect(within(orders[0] as HTMLElement).getByText('STS')).toBeTruthy()
    expect(within(orders[0] as HTMLElement).getAllByRole('button', { name: '실시하기' }).length).toBe(2)
  })
})

describe('BoxPage 1매 주문·바닥 (10-30 비평)', () => {
  it('1매이고 검사명이 상품명과 같으면 묶음 층 없이 카드 하나로, 이름은 한 번만 보인다', async () => {
    const one: BoxLine = { ...launchable, testName: 'STS', unitsOfTest: 1 }
    stubApi([one], {})
    open()
    await screen.findByRole('button', { name: '실시하기' })
    expect(screen.getAllByText('STS').length).toBe(1)
    expect(screen.getByText('2026-10-01 구매')).toBeTruthy()
    expect(document.querySelector('.MuiAccordion-root')).toBeNull()
  })
  it('묶음 제목은 카드 제목보다 큰 제목(h5)이다', async () => {
    stubApi([launchable, { ...launchable, voucherId: 'v3', unitNo: 2, unitsOfTest: 2 }], {})
    open()
    expect(await screen.findByRole('heading', { level: 5, name: 'STS' })).toBeTruthy()
  })
  it('내용 끝에 바닥(도움말 링크)이 있어 화면이 끝난 것이 보인다', async () => {
    stubApi([launchable], {})
    open()
    await screen.findByRole('button', { name: '실시하기' })
    const floor = document.querySelector('[data-region="floor"]') as HTMLElement
    expect(floor).toBeTruthy()
    expect(within(floor).getByRole('link', { name: '도움말' }).getAttribute('href')).toBe('/help')
  })
})

describe('BoxPage 10-30 검수 2차', () => {
  it('바닥에는 도움말만 둔다 (인싸이트 서랍 병기 없음)', async () => {
    stubApi([launchable], {})
    open()
    await screen.findByRole('button', { name: '실시하기' })
    const floor = document.querySelector('[data-region="floor"]') as HTMLElement
    expect(within(floor).queryByText(/인싸이트/)).toBeNull()
  })
  it('"실시 전 N매"는 머리 판이 아니라 내 검사 탭 아래 내용에 있다 (탭을 오가도 머리 판 높이가 같게)', async () => {
    stubApi([launchable, { ...launchable, voucherId: 'v3', unitNo: 2, unitsOfTest: 2 }], {})
    open()
    await screen.findByText('실시 전 2매')
    const shell = document.querySelector('[data-region="shell"]') as HTMLElement
    const content = document.querySelector('[data-region="content"]') as HTMLElement
    expect(within(shell).queryByText('실시 전 2매')).toBeNull()
    expect(within(content).getByText('실시 전 2매')).toBeTruthy()
  })
  it('여러 매 주문은 한 판(group) 안에 제목과 하위 검사들이 들어가 종속 관계가 보인다', async () => {
    stubApi([launchable, { ...launchable, voucherId: 'v3', unitNo: 2, unitsOfTest: 2 }], {})
    open()
    await screen.findByText('실시 전 2매')
    const order = document.querySelector('[data-region="order"]') as HTMLElement
    expect(order.getAttribute('data-kind')).toBe('group')
    const children = order.querySelector('[data-region="children"]') as HTMLElement
    expect(within(children).getAllByRole('button', { name: '실시하기' }).length).toBe(2)
  })
})

describe('BoxPage 상담 카드는 패키지의 하위 요소 (10-30 검수)', () => {
  it('상담 카드는 서랍 맨 위가 아니라 그 주문 판 안 첫 자리에 있다 (1매 주문이어도 판으로)', async () => {
    const one: BoxLine = { ...launchable, testName: 'STS', unitsOfTest: 1 }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const path = url.replace(/^\/api\//, '')
      if (path === 'box') return json(200, { ...boxOf([one]), counsel: [{ orderId: 'o1', productName: 'STS', submitted: false }] })
      throw new Error(`unexpected call: ${path}`)
    }))
    open()
    const btn = await screen.findByRole('button', { name: '상담 신청서 작성' })
    const order = btn.closest('[data-region="order"]') as HTMLElement
    expect(order).toBeTruthy()
    expect(order.getAttribute('data-kind')).toBe('group')
    const children = order.querySelector('[data-region="children"]') as HTMLElement
    expect(children.firstElementChild?.contains(btn)).toBe(true)
  })
})

// 서랍 첫 화면은 할 일 중심 (12-01 조각 ②, 01-plan §0 11-17 · 12-01)
describe('BoxPage 할 일 중심 순서', () => {
  const done: BoxLine = {
    ...launchable, voucherId: 'v3', testName: 'STS 영유아 기질검사', firstLaunchedAt: '2026-10-22T03:00:00Z',
    status: { label: '실시함 (10-22)', tone: 'info', actions: ['result'] },
  }
  it('남은 검사가 위, 내가 한 검사가 그 아래, 전달한 검사는 "전달한 검사 N" 아래 작은 줄로', async () => {
    stubApi([done, forwarded, launchable], {})
    open()
    await screen.findByText('실시 전')
    const order = [...document.querySelectorAll('[data-region=children] > *')].map((el) => el.textContent ?? '')
    expect(order[0]).toContain('실시 전')
    expect(order[1]).toContain('실시함 (10-22)')
    expect(order[2]).toBe('전달한 검사 1')
    expect(order[3]).toContain('홍길동님께 전달')
    // 작은 줄에는 받는 분 번호를 싣지 않는다 (번호는 전달 이력에, 12-01 건우님)
    const row = document.querySelector('[data-kind=forwarded]') as HTMLElement
    expect(row.textContent).not.toContain('010-1234-5678')
    expect(within(row).getByRole('button', { name: '다시 보내기' })).toBeTruthy()
    expect(within(row).getByRole('button', { name: '다른 분께' })).toBeTruthy()
  })
  it('전달한 검사가 없으면 "전달한 검사" 머리도 없다', async () => {
    stubApi([done, launchable], {})
    open()
    await screen.findByText('실시 전')
    expect(screen.queryByText(/^전달한 검사/)).toBeNull()
  })
})
