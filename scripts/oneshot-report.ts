// 마지막으로 실제 발송한 인증번호가 도착했는지 원샷에 묻는다 (발송하지 않는다). 번호·인증번호·키는 출력하지 않는다
// 사용: source scripts/local-env.sh && deno run -A scripts/oneshot-report.ts
import { createClient } from '@supabase/supabase-js'
import { oneshotReport } from '../supabase/functions/_shared/adapters/oneshot.ts'

const id = (await Deno.readTextFile('supabase/functions/.env')).match(/^ONESHOT_ID=(\S+)/m)?.[1]
if (!id) throw new Error('supabase/functions/.env 에 ONESHOT_ID 가 없습니다')
const db = createClient(Deno.env.get('SEED_SUPABASE_URL')!, Deno.env.get('SEED_SECRET_KEY')!, { db: { schema: 'app' } })
const { data, error } = await db.from('messages').select('created_at, final_status, accept_code, vendor_message_key')
  .eq('purpose', 'otp').eq('requested_channel', 'alimtalk').order('created_at', { ascending: false }).limit(1).maybeSingle()
if (error) throw error
if (!data) console.log('실제로 보낸 인증번호가 없습니다')
else {
  console.log('접수:', data.created_at, data.final_status, 'result_code', data.accept_code)
  if (data.vendor_message_key) console.log('도착:', await oneshotReport({ id }, data.vendor_message_key))
}
