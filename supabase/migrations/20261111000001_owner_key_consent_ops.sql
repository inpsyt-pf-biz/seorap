-- 11-11 건우님 결정 (Works-archive 01-plan §0 11-11)
-- 1) 서랍 열쇠: 받는 분 번호 하나에 서랍 하나 → 번호 + 이름 하나에 서랍 하나
-- 2) 서랍 이용 동의: 최초 인증 때 필수 동의 1건, 동의한 문구 판과 시각을 남긴다
-- 3) 퇴로: 새 링크 발송 정지 · 고객 화면 점검 스위치(app.settings), 비상 발송 목록과 "비상 발송함" 표시

-- 1) 서랍 열쇠 ------------------------------------------------------------
-- name_key_hash: 이름 비교 열쇠(name.ts nameKey)의 HMAC. 원래 이름은 name_enc 에만 있다.
-- 이 마이그레이션 전에 만든 서랍은 비어 있다 → 로그인·인증 때 이름을 풀어 비교하고 채운다(키가 함수에만 있어 SQL 로 채울 수 없다)
alter table app.recipients add column name_key_hash text;
alter table app.recipients drop constraint recipients_phone_hash_key;
create unique index recipients_phone_name_key on app.recipients (phone_hash, coalesce(name_key_hash, ''));
create index recipients_phone_idx on app.recipients (phone_hash);

-- 2) 서랍 이용 동의 --------------------------------------------------------
alter table app.recipients add column consent_version text, add column consent_at timestamptz;
create table app.recipient_consents (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references app.recipients (id),
  version text not null,
  agreed_at timestamptz not null default now(),
  via text not null check (via in ('otp', 'pin', 'login'))
);
create index recipient_consents_recipient_idx on app.recipient_consents (recipient_id, agreed_at desc);
alter table app.recipient_consents enable row level security;
-- 인증번호를 받을 때 동의한 판. 인증에 성공해야 동의로 남긴다(링크만 가진 사람이 대신 동의하지 못하게)
alter table app.otp_challenges add column consent_version text;

-- 3) 퇴로 ------------------------------------------------------------------
-- 비상 발송함: 운영자가 인싸이트 어드민 수기 발송으로 처리한 주문. 링크 발송 프로그램은 이 주문에 링크를 보내지 않는다
alter table app.orders add column emergency_sent_at timestamptz, add column emergency_sent_by text;

-- 아직 코드에 닿지 못한 주문: 비상 발송함 표시가 없고, 쓸 수 있는 발송권이 남았으며,
-- 링크를 보내지 않았거나(unsent) 보냈지만 그 뒤로 서랍에 인증해 들어온 적이 없는(unopened) 주문.
-- (서랍 링크는 연 시각을 따로 남기지 않는다. 인증·로그인 때 남는 recipients.last_login_at 으로 본다)
-- 개인정보는 넣지 않는다(이름·번호는 인싸이트 어드민에 있다)
create function app.ops_emergency_list() returns table (
  order_id uuid, external_order_id text, product_order_ids text[], product_names text[], quantity int,
  paid_at timestamptz, state text, is_test boolean
)
language sql stable set search_path = app, public as $$
  select o.id, o.external_order_id,
         array_agg(distinct i.naver_product_order_id order by i.naver_product_order_id),
         array_agg(distinct i.product_name order by i.product_name),
         sum(i.quantity)::int,
         o.paid_at,
         case when o.link_sent_at is null then 'unsent' else 'unopened' end,
         o.is_test
    from app.orders o
    join app.recipients r on r.id = o.recipient_id
    join app.order_items i on i.order_id = o.id
   where o.emergency_sent_at is null and o.purged_at is null
     and exists (
       select 1 from app.vouchers v
        where v.order_id = o.id and v.issue_status in ('pending', 'issued') and v.cancel_status <> 'cancelled'
          and v.first_code_exposed_at is null and v.first_launched_at is null
     )
     and (o.link_sent_at is null or r.last_login_at is null or r.last_login_at < o.link_sent_at)
   group by o.id
   order by o.paid_at;
$$;

-- 비상 발송함 표시. 이미 표시한 주문은 건드리지 않는다. 표시한 수를 돌려준다
create function app.ops_mark_emergency_sent(p_order_ids uuid[], p_by text) returns int
language sql set search_path = app, public as $$
  with u as (
    update app.orders set emergency_sent_at = now(), emergency_sent_by = p_by, updated_at = now()
     where id = any (p_order_ids) and emergency_sent_at is null
    returning 1
  )
  select count(*)::int from u;
$$;

revoke all on function app.ops_emergency_list() from public, anon, authenticated;
revoke all on function app.ops_mark_emergency_sent(uuid[], text) from public, anon, authenticated;
grant execute on function app.ops_emergency_list() to service_role;
grant execute on function app.ops_mark_emergency_sent(uuid[], text) to service_role;
