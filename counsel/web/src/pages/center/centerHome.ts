import { useEffect } from 'react'
import { useOutletContext } from 'react-router-dom'
import type { CenterHome } from '../../lib/api'

// 센터 틀(CenterShell)이 읽어 둔 센터 정보와 회차 목록. 할 일, 시간표가 함께 쓴다
export type CenterOutlet = { home: CenterHome; reload: () => Promise<void> }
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
