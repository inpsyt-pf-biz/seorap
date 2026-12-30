// 상담 어드민을 검수용 미리보기 주소의 /admin 에 함께 올린다 (12-30 건우님 요청).
// Vercel 미리보기 빌드에서만 만든다. 운영 빌드에는 어떤 경우에도 들어가지 않는다.
// 로컬에서 확인할 때: VERCEL_ENV=preview VITE_SUPABASE_PUBLISHABLE_KEY=... node scripts/build-admin.mjs
import { execSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

if (process.env.VERCEL_ENV !== 'preview') {
  console.log('admin: skipped (not a preview build)')
  process.exit(0)
}
// 어드민 화면의 localGuard 도 이 주소 하나만 허용한다
const PREVIEW_URL = 'https://wmbjnwmfqoquanrpgiqh.supabase.co'
if (!process.env.VITE_SUPABASE_PUBLISHABLE_KEY) throw new Error('admin: VITE_SUPABASE_PUBLISHABLE_KEY is missing')

const admin = fileURLToPath(new URL('../../counsel/web', import.meta.url))
const out = fileURLToPath(new URL('../dist/admin', import.meta.url))
const env = { ...process.env, VITE_SUPABASE_URL: PREVIEW_URL, VITE_COUNSEL_ENV: 'preview', VITE_SEORAP_API: '/api', VITE_DEV_ACCOUNTS: '', VITE_DEV_PASSWORD: '' }
const run = (cmd) => execSync(cmd, { cwd: admin, env, stdio: 'inherit' })
if (!existsSync(`${admin}/node_modules`)) run('npm ci --no-audit --no-fund')
run(`npx vite build --base /admin/ --outDir "${out}" --emptyOutDir`)
