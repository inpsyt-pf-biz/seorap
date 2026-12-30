// 끝에 / 가 남으면 "/admin" 으로 들어왔을 때 라우터가 빈 화면을 그린다.
export const routerBasename = (base: string) => base.replace(/\/+$/, '') || '/'
