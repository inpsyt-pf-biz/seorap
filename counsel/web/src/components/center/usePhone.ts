import { useMediaQuery, useTheme } from '@mui/material'

// 휴대폰 폭. 창은 아래에서 올라오고, 시간표 대신 날짜와 시각 단추로 고른다
export function usePhone() {
  const theme = useTheme()
  return useMediaQuery(theme.breakpoints.down('md'))
}
