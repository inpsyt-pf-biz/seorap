-- 주문 받기 (12-24 건우님 승인, Works-archive mvp-build-plan 조각 1 · 연동 09 §2-2)
-- 인싸이트가 코드까지 발급한 주문을 넘겨주면 서랍 · 주문 · 발송권 · 고유 링크를 한 번에 만든다.
-- 하나라도 저장하지 못하면 전부 되돌리고 거절한다 → 인싸이트가 지금처럼 코드 알림톡을 보낸다.

-- 고유 링크의 원문을 암호화해 둔다. 두 번째 주문 때 같은 링크를 다시 보내기 위해서다(찾기는 지금처럼 token_hash)
alter table app.access_links add column token_enc text;

-- 상담 종류 코드(01-plan §0 11-17). 상담 신청서는 상품 관리코드가 아니라 이 코드로 고른다
alter table app.order_items add column counsel_code text check (counsel_code ~ '^[A-Za-z0-9_-]{1,20}$');
-- 지금까지는 상품 매핑(includes_counsel)과 관리코드로 알았다
update app.order_items i set counsel_code = i.manage_code
  from app.product_mappings m where m.id = i.mapping_id and m.includes_counsel and i.manage_code is not null;

-- 관리코드는 더 이상 신청서의 열쇠가 아니므로 20자에 묶지 않는다
alter table app.order_items drop constraint order_items_manage_code_check;
alter table app.order_items add constraint order_items_manage_code_check check (manage_code ~ '^[A-Za-z0-9_-]{1,50}$');

-- 받은 내용의 지문(HMAC). 같은 상품주문번호로 다시 왔을 때 내용이 같은지 본다
alter table app.order_items add column intake_hash text;

-- p: { orderNo, paidAt, ordererDiffers, recipient: { phoneEnc, phoneHash, phoneLast4, nameEnc, nameMasked, nameKeyHash },
--      ordererNameEnc, ordererNameMasked, tokenHash, tokenEnc,
--      items: [{ productOrderNo, hash, productName, optionName, manageCode, quantity, paymentAmount, counselCode,
--                vouchers: [{ codeEnc, codeHash, testItemId, testName, unitNo, amount }] }] }
-- 이름 · 번호 · 코드 · 링크는 암호문과 해시로만 들어온다.
-- 거절은 INTAKE:<이유> 예외로 알린다(트랜잭션 전체가 되돌아간다). 돌려주는 값은 주문 ID
create function app.intake_order(p jsonb) returns uuid
language plpgsql set search_path = app, public as $$
declare
  r jsonb := p->'recipient';
  v_paid timestamptz := (p->>'paidAt')::timestamptz;
  v_recipient app.recipients%rowtype;
  v_order app.orders%rowtype;
  v_item jsonb;
  v_item_id uuid;
  v_hash text;
  v_new jsonb := '[]'::jsonb;
  v_locks text[];
  v_constraint text;
begin
  -- 같은 주문이 동시에 여러 번 오면 차례로 처리한다
  perform pg_advisory_xact_lock(hashtextextended('intake:' || (p->>'orderNo'), 0));

  for v_item in select * from jsonb_array_elements(p->'items') loop
    select i.intake_hash into v_hash from app.order_items i where i.naver_product_order_id = v_item->>'productOrderNo';
    if not found then
      v_new := v_new || jsonb_build_array(v_item);
    elsif v_hash is distinct from v_item->>'hash' then
      raise exception 'INTAKE:content_differs';
    end if;
  end loop;

  select * into v_order from app.orders where source = 'naver_api' and external_order_id = p->>'orderNo';
  -- 모두 이미 받은 것이면 바꾸지 않는다 (발송 정지 중이어도 "받았다"고 답한다)
  if jsonb_array_length(v_new) = 0 then
    return v_order.id;
  end if;

  -- 스위치는 함수의 설정 캐시(30초)를 거치지 않고 여기서 바로 본다
  if exists (select 1 from app.settings where key = 'link_send_paused' and value = 'true'::jsonb) then
    raise exception 'INTAKE:link_send_paused';
  end if;

  insert into app.recipients (phone_enc, phone_hash, phone_last4, name_enc, name_masked, name_key_hash, first_order_at, last_order_at)
  values (r->>'phoneEnc', r->>'phoneHash', r->>'phoneLast4', r->>'nameEnc', r->>'nameMasked', r->>'nameKeyHash', v_paid, v_paid)
  on conflict (phone_hash, coalesce(name_key_hash, '')) do update
    set first_order_at = least(recipients.first_order_at, excluded.first_order_at),
        last_order_at = greatest(recipients.last_order_at, excluded.last_order_at), updated_at = now()
  returning * into v_recipient; -- 이 줄이 잠기므로 같은 고객의 다른 주문과 링크를 겹쳐 만들지 않는다
  if v_recipient.status <> 'active' then
    raise exception 'INTAKE:recipient_blocked';
  end if;

  if v_order.id is null then
    insert into app.orders (source, external_order_id, recipient_id, paid_at, ordered_at, recipient_name_enc, recipient_name_masked,
                            orderer_name_enc, orderer_name_masked, orderer_differs)
    values ('naver_api', p->>'orderNo', v_recipient.id, v_paid, v_paid, r->>'nameEnc', r->>'nameMasked',
            p->>'ordererNameEnc', p->>'ordererNameMasked', (p->>'ordererDiffers')::boolean)
    returning * into v_order;
  else
    if v_order.recipient_id <> v_recipient.id then
      raise exception 'INTAKE:recipient_differs';
    end if;
    -- 비상 발송함으로 표시한 주문에는 링크를 보내지 않는다(core/ops.linkSendBlock) → 새 상품주문은 인싸이트가 보낸다
    if v_order.emergency_sent_at is not null then
      raise exception 'INTAKE:emergency_sent';
    end if;
    -- 나중에 따로 온 상품주문도 고객에게 알려야 하므로 링크를 다시 보낼 주문으로 돌린다
    update app.orders set link_sent_at = null, updated_at = now() where id = v_order.id;
  end if;

  for v_item in select * from jsonb_array_elements(v_new) loop
    insert into app.order_items (order_id, naver_product_order_id, product_name, option_name, manage_code, counsel_code,
                                 quantity, payment_amount, process_status, intake_hash)
    values (v_order.id, v_item->>'productOrderNo', v_item->>'productName', v_item->>'optionName', v_item->>'manageCode', v_item->>'counselCode',
            (v_item->>'quantity')::int, (v_item->>'paymentAmount')::int, 'link_queued', v_item->>'hash')
    returning id into v_item_id;

    -- 상담이 든 상품은 예약이 확정될 때까지 검사를 잠근다. 이미 예약이 확정된 주문이면 다시 잠그지 않는다(풀어 줄 일이 없다)
    v_locks := case
      when v_item->>'counselCode' is not null
       and not exists (select 1 from app.counsel_submissions s where s.order_id = v_order.id and s.unlocked_at is not null)
      then array['counsel_pending'] else '{}'::text[] end;

    insert into app.vouchers (order_item_id, order_id, test_item_id, test_name, unit_no, code_enc, code_hash, issue_status, amount, lock_reasons)
    select v_item_id, v_order.id, x->>'testItemId', x->>'testName', (x->>'unitNo')::int, x->>'codeEnc', x->>'codeHash', 'issued', (x->>'amount')::int, v_locks
      from jsonb_array_elements(v_item->'vouchers') x;
  end loop;

  -- 서랍 하나에 살아 있는 링크 하나. 원문을 남기지 않던 때 만든 링크는 다시 보낼 수 없으므로 새것으로 바꾼다
  update app.access_links set revoked_at = now(), revoked_reason = 'resent', revoked_by = 'intake'
   where recipient_id = v_recipient.id and link_type = 'box' and revoked_at is null and token_enc is null;
  insert into app.access_links (token_hash, token_enc, link_type, recipient_id)
  values (p->>'tokenHash', p->>'tokenEnc', 'box', v_recipient.id)
  on conflict (recipient_id) where link_type = 'box' and revoked_at is null do nothing;

  return v_order.id;
exception when unique_violation then
  get stacked diagnostics v_constraint = constraint_name;
  if v_constraint = 'vouchers_code_hash_key' then
    raise exception 'INTAKE:code_in_use';
  elsif v_constraint = 'order_items_naver_product_order_id_key' then
    raise exception 'INTAKE:content_differs';
  end if;
  raise;
end;
$$;

-- 링크를 보낼 차례를 하나만 갖는다. 이미 보냈거나 비상 발송함이거나 발송 정지면 빈 결과 (core/ops.linkSendBlock 과 같은 규칙)
-- 메시지 줄도 함께 만든다. 보내지 못하면 link_send_release 로 되돌린다
create function app.link_send_claim(p_order_id uuid)
returns table (out_message_id uuid, out_phone_enc text, out_name_enc text, out_token_enc text)
language plpgsql set search_path = app, public as $$
declare
  v_recipient uuid;
begin
  update app.orders set link_sent_at = now(), updated_at = now()
   where id = p_order_id and link_sent_at is null and emergency_sent_at is null and purged_at is null
     and not exists (select 1 from app.settings where key = 'link_send_paused' and value = 'true'::jsonb)
  returning recipient_id into v_recipient;
  if v_recipient is null then
    return;
  end if;
  return query
  with m as (
    insert into app.messages (purpose, template_code, requested_channel, to_kind, to_phone_hash, to_phone_last4, recipient_id)
    select 't1_box', 't1_box', 'alimtalk', 'recipient', r.phone_hash, r.phone_last4, r.id from app.recipients r where r.id = v_recipient
    returning id
  )
  select m.id, r.phone_enc, r.name_enc, l.token_enc
    from m, app.recipients r
    join app.access_links l on l.recipient_id = r.id and l.link_type = 'box' and l.revoked_at is null
   where r.id = v_recipient;
  update app.order_items set process_status = 'link_sent', updated_at = now() where order_id = p_order_id and process_status = 'link_queued';
end;
$$;

create function app.link_send_release(p_order_id uuid, p_message_id uuid) returns void
language sql set search_path = app, public as $$
  update app.messages set final_status = 'failed', final_at = now() where id = p_message_id;
  update app.order_items set process_status = 'link_queued', updated_at = now() where order_id = p_order_id and process_status = 'link_sent';
  update app.orders set link_sent_at = null, updated_at = now() where id = p_order_id;
$$;

revoke all on function app.intake_order(jsonb) from public, anon, authenticated;
revoke all on function app.link_send_claim(uuid) from public, anon, authenticated;
revoke all on function app.link_send_release(uuid, uuid) from public, anon, authenticated;
grant execute on function app.intake_order(jsonb) to service_role;
grant execute on function app.link_send_claim(uuid) to service_role;
grant execute on function app.link_send_release(uuid, uuid) to service_role;
