-- 받는 분이 결과를 잠글지 고른다 (01-plan §0 12-24, mvp-build-plan 조각 2)
-- [바로 시작하기]: 지금처럼 링크만으로 연다. 한 번 시작하면(코드가 나가면) 잠글 수 없다.
-- [나만 볼 수 있게 시작하기]: 휴대전화 인증을 한 번 하고, 그 번호로 인증한 기기에서만 다시 열린다.

alter table app.access_links
  add column locked_at timestamptz,
  add column locked_phone_hash text,
  add column locked_phone_enc text,
  add column locked_phone_last4 text,
  add column lock_consent_version int,
  add constraint access_links_lock_whole check (
    (locked_at is null and locked_phone_hash is null and locked_phone_enc is null and locked_phone_last4 is null and lock_consent_version is null)
    or (link_type = 'forward' and locked_at is not null and locked_phone_hash is not null and locked_phone_enc is not null
        and locked_phone_last4 is not null and lock_consent_version is not null));
create index access_links_locked_phone_idx on app.access_links (locked_phone_hash) where locked_phone_hash is not null;

-- 잠근 링크는 기한 없이 연다 (엣지 14). 나머지 판정은 그대로
create or replace function app.forward_link_status(p_link app.access_links, p_voucher app.vouchers)
returns text
language sql stable as $$
  select case
    when p_link.revoked_at is not null then coalesce(p_link.revoked_reason, 'admin')
    when p_link.locked_at is null and p_link.expires_at <= now() then 'expired'
    when p_voucher.cancel_status = 'cancelled' then 'voucher_cancelled'
    when p_voucher.issue_status <> 'issued' or p_voucher.cancel_status = 'checking' or p_voucher.platform_deleted_at is not null
      or cardinality(p_voucher.lock_reasons) > 0 or p_voucher.current_forward_id is distinct from p_link.forward_id then 'unavailable'
    else 'ok'
  end;
$$;

-- p_verified_link: 이 기기가 휴대전화 인증을 마친 링크(받는 분 세션). 잠근 링크는 이것이 맞아야 코드를 준다
drop function app.forward_link_use(text, boolean);
create function app.forward_link_use(p_token_hash text, p_launch boolean, p_verified_link uuid default null)
returns table (out_status text, out_voucher_id uuid)
language plpgsql set search_path = app, public as $$
declare
  v_link app.access_links;
  v_voucher app.vouchers;
  v_status text;
begin
  select * into v_link from app.access_links where token_hash = p_token_hash and link_type = 'forward';
  if not found then
    return query select 'invalid'::text, null::uuid;
    return;
  end if;
  select * into v_voucher from app.vouchers where id = v_link.voucher_id for update;
  select * into v_link from app.access_links where id = v_link.id for update;
  v_status := app.forward_link_status(v_link, v_voucher);
  if v_status = 'ok' and v_link.locked_at is not null and p_verified_link is distinct from v_link.id then
    v_status := 'locked';
  end if;
  if v_status <> 'ok' then
    return query select v_status, null::uuid;
    return;
  end if;
  update app.access_links
     set first_opened_at = coalesce(first_opened_at, now()),
         code_exposed_at = coalesce(code_exposed_at, now()),
         first_launched_at = case when p_launch then coalesce(first_launched_at, now()) else first_launched_at end,
         last_launched_at = case when p_launch then now() else last_launched_at end
   where id = v_link.id;
  return query select 'ok'::text, v_voucher.id;
end;
$$;

-- 잠그기. 바로 시작하기와 겹치면 먼저 온 쪽만 이긴다(같은 순서로 발송권 → 링크를 잠근다).
-- 잠그는 순간을 시작한 것으로 본다(code_exposed_at) → 구매자의 전달 취소가 막히고, 구매자에게는 바로 시작한 줄과 똑같이 보인다
create function app.forward_link_lock(p_token_hash text, p_phone_hash text, p_phone_enc text, p_phone_last4 text, p_consent_version int)
returns text
language plpgsql set search_path = app, public as $$
declare
  v_link app.access_links;
  v_voucher app.vouchers;
  v_status text;
begin
  select * into v_link from app.access_links where token_hash = p_token_hash and link_type = 'forward';
  if not found then
    return 'invalid';
  end if;
  select * into v_voucher from app.vouchers where id = v_link.voucher_id for update;
  select * into v_link from app.access_links where id = v_link.id for update;
  v_status := app.forward_link_status(v_link, v_voucher);
  if v_status <> 'ok' then
    return v_status;
  end if;
  if v_link.locked_at is not null then
    return case when v_link.locked_phone_hash = p_phone_hash then 'ok' else 'locked' end;
  end if;
  if v_link.code_exposed_at is not null then
    return 'already_started';
  end if;
  if exists (select 1 from app.orders o join app.recipients r on r.id = o.recipient_id where o.id = v_voucher.order_id and r.phone_hash = p_phone_hash) then
    return 'owner_phone';
  end if;
  update app.access_links
     set locked_at = now(), locked_phone_hash = p_phone_hash, locked_phone_enc = p_phone_enc, locked_phone_last4 = p_phone_last4,
         lock_consent_version = p_consent_version, first_opened_at = coalesce(first_opened_at, now()), code_exposed_at = now()
   where id = v_link.id;
  return 'ok';
end;
$$;

-- 화면 정보 (기록 없음). 잠금에 관한 칸은 서버만 쓰고 응답에 싣지 않는다
drop function app.forward_link_peek(text);
create function app.forward_link_peek(p_token_hash text)
returns table (
  out_status text, out_test_name text, out_sender_masked text, out_launched boolean,
  out_link_id uuid, out_voucher_id uuid, out_started boolean, out_owner_phone_hash text,
  out_locked_phone_hash text, out_locked_phone_enc text, out_locked_phone_last4 text
)
language sql stable set search_path = app, public as $$
  select app.forward_link_status(l, v), v.test_name, r.name_masked, l.first_launched_at is not null,
         l.id, v.id, l.code_exposed_at is not null, r.phone_hash,
         l.locked_phone_hash, l.locked_phone_enc, l.locked_phone_last4
    from app.access_links l
    join app.vouchers v on v.id = l.voucher_id
    join app.orders o on o.id = v.order_id
    join app.recipients r on r.id = o.recipient_id
   where l.token_hash = p_token_hash and l.link_type = 'forward';
$$;

revoke all on function app.forward_link_use(text, boolean, uuid) from public, anon, authenticated;
revoke all on function app.forward_link_lock(text, text, text, text, int) from public, anon, authenticated;
revoke all on function app.forward_link_peek(text) from public, anon, authenticated;
grant execute on function app.forward_link_use(text, boolean, uuid) to service_role;
grant execute on function app.forward_link_lock(text, text, text, text, int) to service_role;
grant execute on function app.forward_link_peek(text) to service_role;

-- 아래는 20261030000001 의 forward_apply 와 같고, 다시 보내기가 잠금도 이어받는 것만 다르다.
-- 이어받지 않으면 구매자가 [다시 보내기]로 만든 새 링크로 잠긴 검사를 열 수 있다
create or replace function app.forward_apply(
  p_action text,
  p_voucher_id uuid,
  p_client_request_id text,
  p_actor_type text,
  p_token_hash text,
  p_link_ttl_days int,
  p_to_name_enc text default null,
  p_to_name_masked text default null,
  p_to_phone_enc text default null,
  p_to_phone_hash text default null,
  p_to_phone_last4 text default null,
  p_is_self boolean default false,
  p_day_start timestamptz default null,
  p_per_voucher_day int default null,
  p_per_box_day int default null,
  p_same_number_gap_min int default null
)
returns table (out_forward_id uuid, out_message_id uuid, out_access_link_id uuid, out_created boolean)
language plpgsql set search_path = app, public as $$
declare
  v_existing app.voucher_forwards%rowtype;
  v_voucher app.vouchers%rowtype;
  v_recipient_id uuid;
  v_current app.voucher_forwards%rowtype;
  v_current_link app.access_links%rowtype;
  v_forward_id uuid := gen_random_uuid();
  v_msg_id uuid := null;
  v_link_id uuid := null;
  v_voucher_today int;
  v_box_today int;
  v_unused int;
  v_last_same timestamptz;
begin
  if p_action not in ('forward', 'resend', 'cancel', 'direct_share') then
    raise exception 'INVALID_ACTION';
  end if;

  -- 같은 요청 ID는 한 번만 처리 (연타)
  select * into v_existing from app.voucher_forwards where client_request_id = p_client_request_id and voucher_id = p_voucher_id;
  if found then
    return query select v_existing.id, v_existing.message_id, v_existing.access_link_id, false;
    return;
  end if;

  -- 잠금 순서는 항상 수취인 → 발송권 (교착 방지). 같은 서랍의 전달·다시 보내기는 여기서 한 줄로 선다.
  -- 수취인 잠금은 no key update: 이 함수끼리는 서로 기다리지만, 수취인을 참조하는 외래 키 삽입(주문·세션·OTP)은 막지 않는다.
  select o.recipient_id into v_recipient_id
    from app.vouchers v join app.orders o on o.id = v.order_id where v.id = p_voucher_id;
  if v_recipient_id is null then
    raise exception 'NOT_FORWARDABLE';
  end if;
  perform 1 from app.recipients where id = v_recipient_id for no key update;
  select * into v_voucher from app.vouchers where id = p_voucher_id for update;
  if not found then
    raise exception 'NOT_FORWARDABLE';
  end if;
  select f.* into v_current from app.voucher_forwards f where f.id = v_voucher.current_forward_id;

  if p_action in ('forward', 'direct_share') and v_current.id is not null then
    raise exception 'ALREADY_FORWARDED';
  end if;
  -- 새로 보내는 전달은 잠금 아래에서 자격을 다시 본다 (그사이 실시·코드 보기·취소·잠금이 생겼을 수 있다)
  -- 취소 신청이 거절된 발송권은 그대로 쓸 수 있다 (lineStatus 도 전달하기를 내어 준다)
  -- 서랍 주인이 [코드 보기]로 코드를 봤으면 이미 썼을 수 있으므로 넘기지 않는다 (lineStatus 의 '코드 확인함'과 같은 규칙)
  if p_action in ('forward', 'direct_share') and not (
    v_voucher.issue_status = 'issued'
    and v_voucher.cancel_status in ('none', 'rejected')
    and v_voucher.first_launched_at is null
    and v_voucher.first_code_exposed_at is null
    and v_voucher.platform_deleted_at is null
    and cardinality(v_voucher.lock_reasons) = 0
  ) then
    raise exception 'NOT_FORWARDABLE';
  end if;
  if p_action in ('resend', 'cancel') and v_current.id is null then
    raise exception 'NO_ACTIVE_FORWARD';
  end if;
  if p_action = 'resend' and v_current.delivery_mode = 'direct_share' then
    raise exception 'NOT_RESENDABLE';
  end if;

  -- 한도는 잠금 아래에서 forward_counts 와 같은 정의로 다시 센다 (병렬 요청으로 넘기지 못하게)
  if p_action in ('forward', 'resend') then
    if p_day_start is not null and p_per_voucher_day is not null then
      select count(*)::int into v_voucher_today from app.voucher_forwards f
       where f.voucher_id = p_voucher_id and f.action in ('forward', 'resend') and f.created_at >= p_day_start;
      if v_voucher_today >= p_per_voucher_day then
        raise exception 'LIMIT_EXCEEDED';
      end if;
    end if;
    if p_day_start is not null and p_per_box_day is not null then
      select count(*)::int into v_box_today from app.voucher_forwards f
       where f.voucher_id in (select v.id from app.vouchers v join app.orders o on o.id = v.order_id where o.recipient_id = v_recipient_id)
         and f.action in ('forward', 'resend') and f.created_at >= p_day_start;
      -- 하루 한도는 아직 쓰지 않은 줄 수보다 낮아지지 않는다 (checkForwardLimits 와 같은 규칙)
      select count(*)::int into v_unused from app.vouchers v join app.orders o on o.id = v.order_id
       where o.recipient_id = v_recipient_id and v.issue_status = 'issued' and v.cancel_status = 'none'
         and v.first_launched_at is null and v.current_forward_id is null and cardinality(v.lock_reasons) = 0;
      if v_box_today >= greatest(p_per_box_day, v_unused) then
        raise exception 'LIMIT_EXCEEDED';
      end if;
    end if;
    if p_same_number_gap_min is not null and p_to_phone_hash is not null then
      select max(f.created_at) into v_last_same from app.voucher_forwards f
       where f.voucher_id in (select v.id from app.vouchers v join app.orders o on o.id = v.order_id where o.recipient_id = v_recipient_id)
         and f.to_phone_hash = p_to_phone_hash and f.action in ('forward', 'resend');
      if v_last_same is not null and v_last_same > now() - make_interval(mins => p_same_number_gap_min) then
        raise exception 'LIMIT_EXCEEDED';
      end if;
    end if;
  end if;

  if p_action = 'cancel' then
    -- 현재 링크 행을 잠가, 코드 노출 확인과 링크 닫기 사이에 받는 분의 코드 노출이 끼어들지 못하게 한다
    select * into v_current_link from app.access_links where voucher_id = p_voucher_id and link_type = 'forward' and revoked_at is null for update;
    if v_current_link.code_exposed_at is not null then
      raise exception 'CODE_EXPOSED';
    end if;
    update app.access_links set revoked_at = now(), revoked_reason = 'forward_cancelled', revoked_by = p_actor_type
     where voucher_id = p_voucher_id and link_type = 'forward' and revoked_at is null;
    insert into app.voucher_forwards (id, voucher_id, action, resend_of_forward_id, actor_type, client_request_id, delivery_mode)
    values (v_forward_id, p_voucher_id, 'cancel', v_current.id, p_actor_type, p_client_request_id, v_current.delivery_mode);
    update app.vouchers set current_forward_id = null, updated_at = now() where id = p_voucher_id;
    return query select v_forward_id, null::uuid, null::uuid, true;
    return;
  end if;

  -- forward / resend / direct_share: 새 링크를 만들고, 다시 보내기면 옛 링크를 닫는다
  -- 다시 보내기는 옛 링크의 코드 노출 기록을 새 링크로 이어 받는다 (취소 차단을 우회하지 못하게)
  if p_action = 'resend' then
    -- 잠근 뒤 읽어야 이어 받는 코드 노출 기록이 낡지 않는다
    select * into v_current_link from app.access_links where voucher_id = p_voucher_id and link_type = 'forward' and revoked_at is null for update;
  end if;
  update app.access_links set revoked_at = now(), revoked_reason = 'resent', revoked_by = p_actor_type
   where voucher_id = p_voucher_id and link_type = 'forward' and revoked_at is null;

  v_link_id := gen_random_uuid();
  if p_action <> 'direct_share' then
    v_msg_id := gen_random_uuid();
  end if;

  insert into app.voucher_forwards (
    id, voucher_id, action, resend_of_forward_id, actor_type, client_request_id, delivery_mode,
    to_name_enc, to_name_masked, to_phone_enc, to_phone_hash, to_phone_last4, is_self_number, message_id, access_link_id)
  values (
    v_forward_id, p_voucher_id, p_action,
    case when p_action = 'resend' then v_current.id end,
    p_actor_type, p_client_request_id,
    case when p_action = 'direct_share' then 'direct_share' else 'seorap_message' end,
    case when p_action = 'resend' then v_current.to_name_enc when p_action in ('forward', 'direct_share') then p_to_name_enc end,
    case when p_action = 'resend' then v_current.to_name_masked when p_action in ('forward', 'direct_share') then p_to_name_masked end,
    case when p_action = 'resend' then v_current.to_phone_enc when p_action = 'forward' then p_to_phone_enc end,
    case when p_action = 'resend' then v_current.to_phone_hash when p_action = 'forward' then p_to_phone_hash end,
    case when p_action = 'resend' then v_current.to_phone_last4 when p_action = 'forward' then p_to_phone_last4 end,
    case when p_action = 'resend' then v_current.is_self_number else coalesce(p_is_self, false) end,
    v_msg_id, v_link_id);

  insert into app.access_links (id, token_hash, link_type, voucher_id, forward_id, expires_at, code_exposed_at,
                                locked_at, locked_phone_hash, locked_phone_enc, locked_phone_last4, lock_consent_version)
  values (v_link_id, p_token_hash, 'forward', p_voucher_id, v_forward_id, now() + make_interval(days => p_link_ttl_days), v_current_link.code_exposed_at,
          v_current_link.locked_at, v_current_link.locked_phone_hash, v_current_link.locked_phone_enc, v_current_link.locked_phone_last4, v_current_link.lock_consent_version);

  if v_msg_id is not null then
    insert into app.messages (id, purpose, template_code, template_version, requested_channel, to_kind, to_phone_hash, to_phone_last4, forward_id)
    select v_msg_id, 't2_forward', 't2_forward', 1, 'alimtalk', 'forward_receiver', f.to_phone_hash, f.to_phone_last4, v_forward_id
      from app.voucher_forwards f where f.id = v_forward_id;
  end if;

  update app.vouchers set current_forward_id = v_forward_id, updated_at = now() where id = p_voucher_id;
  return query select v_forward_id, v_msg_id, v_link_id, true;
end $$;
