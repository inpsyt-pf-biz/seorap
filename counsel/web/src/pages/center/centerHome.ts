import { useOutletContext } from 'react-router-dom'
import type { CenterHome } from '../../lib/api'

// 센터 틀(CenterShell)이 읽어 둔 센터 정보와 회차 목록. 할 일, 시간표가 함께 쓴다
export type CenterOutlet = { home: CenterHome; reload: () => Promise<void> }
export const useCenterHome = () => useOutletContext<CenterOutlet>()
