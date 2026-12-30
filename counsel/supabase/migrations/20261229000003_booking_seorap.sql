-- 센터 예약: 서랍 서버가 부르는 함수. 표와 공용 규칙은 20261229000001 에 있다.

-- 1) 서랍 제출: 가능한 때를 함께 저장한다. 보내지 않는 옛 서랍 서버의 제출도 그대로 받는다
create or replace function counsel.rpc_seorap_submit_application(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_order text := p->>'naver_product_order_id';
  v_link counsel.form_product_links%rowtype;
  v_pid uuid;
  v_session uuid;
begin
  if v_order is null or v_order !~ '^[0-9]{1,40}$' or jsonb_typeof(p->'application') is distinct from 'object' then
    raise exception using errcode = 'P0001', message = 'COUNSEL:INVALID_INPUT', detail = 'order or application';
  end if;
  select * into v_link from counsel.form_product_links where manage_code = p->>'manage_code' and template_id = (p->>'template_id')::uuid and enabled;
  if not found or not exists (
    select 1 from counsel.form_template_versions where template_id = v_link.template_id and version = (p->>'template_version')::integer
  ) then
    raise exception using errcode = 'P0001', message = 'COUNSEL:INVALID_INPUT', detail = 'template';
  end if;

  -- 같은 주문의 동시 제출을 한 줄로 세운다
  perform pg_advisory_xact_lock(hashtext('seorap_submit:' || v_order));
  select purchase_id into v_pid from counsel.naver_product_orders where naver_product_order_id = v_order;
  if v_pid is not null and exists (select 1 from counsel.application_answers where purchase_id = v_pid) then
    return jsonb_build_object('purchase_id', v_pid, 'created', false);
  end if;
  if v_pid is not null and exists (select 1 from counsel.applications where purchase_id = v_pid) then
    raise exception using errcode = 'P0001', message = 'COUNSEL:ALREADY_HAS_APPLICATION';
  end if;

  if v_pid is null then
    -- 주문번호는 구매 건이 아니라 네이버 주문 표(external_order_id)에 둔다 (20261012000004 이후)
    insert into counsel.purchases (purchase_type, product_name, source)
    values (v_link.purchase_type, counsel_private._blank_to_null(p->>'product_name'), 'seorap')
    returning id into v_pid;
    insert into counsel.naver_product_orders (purchase_id, naver_product_order_id, external_order_id) values (v_pid, v_order, counsel_private._blank_to_null(p->>'external_order_id'));
    insert into counsel.sessions (purchase_id, seq) values (v_pid, 1) returning id into v_session;
    insert into counsel.session_events (session_id, kind, to_status, note) values (v_session, 'imported', 'unassigned', '서랍 신청서');
  end if;

  perform counsel_private._insert_application(v_pid, (p->'application') || jsonb_build_object('submitted_at', p->>'submitted_at'));
  if jsonb_array_length(coalesce(p->'sensitive_extra', '[]'::jsonb)) > 0 then
    insert into counsel.application_sensitive (purchase_id, extra) values (v_pid, p->'sensitive_extra')
    on conflict (purchase_id) do update set extra = excluded.extra;
  end if;
  insert into counsel.application_answers (purchase_id, template_id, template_version, extra, consents, availability)
  values (v_pid, v_link.template_id, (p->>'template_version')::integer, coalesce(p->'extra', '[]'::jsonb), coalesce(p->'consents', '[]'::jsonb), nullif(p->'availability', 'null'::jsonb));
  return jsonb_build_object('purchase_id', v_pid, 'created', true);
end
$$;

-- 2) 서랍의 상담 카드에 보일 내용. 예약이 잡힌 회차에는 길이와 방식, 센터 주소와 전화번호를 붙이고,
--    아직 잡히지 않은 회차에는 고객이 신청서에 적은 가능한 때와, 신청하고 처음 하는 연락인지를 붙인다(기한을 말할지 정한다).
--    센터 이름과 달리 주소와 전화번호는 예약이 잡힌 뒤에만 넘긴다. 연락을 기다리는 동안에는 어느 센터인지 고객에게 보이지 않는다
create or replace function counsel.rpc_seorap_counsel_status(p_purchase_ids uuid[]) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'purchase_id', s.purchase_id, 'seq', s.seq, 'status', s.status, 'scheduled_at', s.scheduled_at, 'center_name', c.name
  ) || case when s.status in ('confirmed', 'completed') then jsonb_build_object(
    'duration_min', s.duration_min, 'method', s.method, 'center_address', c.address, 'center_phone', c.phone
  ) else jsonb_build_object(
    'preferred_schedule', a.preferred_schedule, 'preferred_method', a.preferred_method, 'first_contact', counsel_private._first_contact(s)
  ) end order by s.purchase_id, s.seq), '[]'::jsonb)
  from counsel.sessions s
  left join counsel.centers c on c.id = s.center_id
  left join counsel.applications a on a.purchase_id = s.purchase_id
  where s.purchase_id = any (p_purchase_ids)
$$;
