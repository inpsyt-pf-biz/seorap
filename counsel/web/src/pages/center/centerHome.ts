import { useCallback, useEffect, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import type { CenterHome } from '../../lib/api'

// 센터 틀(CenterShell)이 읽어 둔 센터 정보와 회차 목록. 할 일, 시간표, 상담 목록이 함께 쓴다. notify 는 화면을 옮겨도 남는 짧은 안내, drop 은 돌려보낸 요청을 목록에서 바로 빼는 것.
// reload(true)는 예약을 확정하거나 바꾸거나 돌려보낸 뒤에 쓴다. 저장하기 전에 시작한 읽기는 늦게 와도 버린다
export type CenterOutlet = { home: CenterHome; reload: (fresh?: boolean) => Promise<void>; drop: (id: string) => void; notify: (message: string) => void }
export const useCenterHome = () => useOutletContext<CenterOutlet>()

// 겹쳐 읽을 때의 차례. 화면에 보인 것보다 먼저 시작한 읽기는 버리고, 나머지는 온 대로 보인다
export function readOrder() {
  let turn = 0
  let shown = 0
  // 이보다 먼저 시작한 읽기는 버린다
  let floor = 0
  return {
    // fresh 로 시작하면 그 앞에 시작한 읽기를 모두 버린다
    start(fresh = false) {
      turn += 1
      if (fresh) floor = turn
      return turn
    },
    late: (mine: number) => mine < Math.max(shown, floor),
    // 뒤에 시작한 읽기가 이미 화면에 보였는지
    passed: (mine: number) => mine < shown,
    last: (mine: number) => mine === turn,
    show(mine: number) { shown = mine },
  }
}

// 처음 한 번, 그리고 다른 창을 보다 돌아올 때마다 읽는다. 그사이 온 요청이나 바뀐 일정이 보이게
export function useReadOnReturn(read: () => Promise<void>) {
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') void read() }
    const first = setTimeout(() => void read(), 0)
    document.addEventListener('visibilitychange', onVisible)
    return () => { clearTimeout(first); document.removeEventListener('visibilitychange', onVisible) }
  }, [read])
}

// 칸의 실제 높이. 글이 두 줄이 되거나 창 너비가 바뀌면 다시 잰다
export function useHeight() {
  const [height, setHeight] = useState(0)
  const ref = useCallback((el: HTMLElement | null) => {
    if (!el || typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(() => setHeight(Math.round(el.getBoundingClientRect().height)))
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  return [ref, height] as const
}
