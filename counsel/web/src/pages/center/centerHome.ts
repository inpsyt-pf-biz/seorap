import { useCallback, useEffect, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import type { CenterHome } from '../../lib/api'

// 센터 틀(CenterShell)이 읽어 둔 센터 정보와 회차 목록. 할 일, 시간표, 상담 목록이 함께 쓴다. notify 는 화면을 옮겨도 남는 짧은 안내, drop 은 돌려보낸 요청을 목록에서 바로 빼는 것
export type CenterOutlet = { home: CenterHome; reload: () => Promise<void>; drop: (id: string) => void; notify: (message: string) => void }
export const useCenterHome = () => useOutletContext<CenterOutlet>()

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
