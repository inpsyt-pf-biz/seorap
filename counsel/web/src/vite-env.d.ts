/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string
  readonly VITE_COUNSEL_ENV?: string
  readonly VITE_DEV_ACCOUNTS?: string
  readonly VITE_DEV_PASSWORD?: string
  readonly VITE_NAVER_MAPS_KEY_ID?: string
  // 서랍 운영 화면이 부르는 서랍 서버 주소 (없으면 같은 출처의 /seorap-api)
  readonly VITE_SEORAP_API?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
