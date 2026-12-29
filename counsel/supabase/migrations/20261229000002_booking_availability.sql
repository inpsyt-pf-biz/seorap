-- 고객이 고른 가능한 때와 희망 상담일을 센터 시간표에 색으로 표시한다 (개발 계획 2단계).
-- 원장의 희망 일정(applications.preferred_schedule)은 사람이 읽는 글 한 줄이라 시간표에 옮길 수 없다. 고른 칸을 따로 함께 받는다.

-- 1) 가능한 때. 모양은 서랍 core/counselForm.ts 의 LedgerAvailability:
--    {"cells": [{"day": "평일", "slot": "저녁", "hours": "18~21시"}], "start_date": null, "wish_date": "2027-01-06"}
--    이 칸이 생기기 전에 받은 신청서, 구글폼과 직접 등록한 건은 비어 있고, 센터 화면은 글만 보인다
alter table counsel.application_answers add column availability jsonb check (jsonb_typeof(availability) = 'object');

-- 2) 서랍 제출: 가능한 때를 함께 저장한다. 보내지 않는 옛 서랍 서버의 제출도 그대로 받는다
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

-- 3) 신청한 고객에게 처음 연락하는 건인지. 연락 기한은 이런 건에만 보인다.
--    다음 회차와, 한 번 확정했다가 다시 배정한 건은 고객이 이미 연락을 받았다
create function counsel_private._first_contact(s counsel.sessions) returns boolean
language sql stable set search_path = ''
as $$
  select s.seq = 1 and not exists (select 1 from counsel.session_events e where e.session_id = s.id and e.to_status = 'confirmed')
$$;
revoke all on function counsel_private._first_contact(counsel.sessions) from public, anon, authenticated;

-- 4) 센터 목록: 예약 요청에 first_contact 를 붙인다. 나머지는 20261229000001 과 같다
create or replace function counsel.rpc_center_sessions() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v jsonb;
  v_ids uuid[];
begin
  perform counsel_private._require_center_booking();
  select coalesce(jsonb_agg(x.row order by x.at, x.id), '[]'::jsonb), coalesce(array_agg(x.id), '{}') into v, v_ids
  from (
    select s.id, coalesce(s.scheduled_at, s.assigned_at) as at,
      jsonb_build_object(
        'id', s.id, 'seq', s.seq, 'seq_count', (select count(*)::int from counsel.sessions y where y.purchase_id = s.purchase_id and y.status <> 'cancelled'),
        'status', s.status, 'client_name', coalesce(a.client_name, a.guardian_name), 'scheduled_at', s.scheduled_at, 'method', s.method
      )
      || case when s.status = 'requested' then jsonb_build_object(
        'client_phone', a.client_phone, 'guardian_name', a.guardian_name, 'guardian_phone', a.guardian_phone,
        'submitted_at', coalesce(a.submitted_at, p.created_at), 'product_name', coalesce(p.product_name, a.test_name),
        'preferred_schedule', a.preferred_schedule, 'preferred_method', a.preferred_method,
        'note', (select e.note from counsel.session_events e where e.id = counsel_private._center_request_event(s)),
        'first_contact', counsel_private._first_contact(s)
      ) else '{}'::jsonb end
      || case when s.status in ('confirmed', 'completed') then (
        select jsonb_build_object('tests_total', count(*)::int, 'tests_left', (count(*) filter (where x.exam_status <> 'completed'))::int)
        from counsel.purchase_tests x where x.purchase_id = s.purchase_id and x.exam_status <> 'deleted'
      ) else '{}'::jsonb end as row
    from counsel.sessions s
    join counsel.purchases p on p.id = s.purchase_id
    left join counsel.applications a on a.purchase_id = s.purchase_id
    where counsel_private._center_sees(s)
  ) x;
  if array_length(v_ids, 1) > 0 then
    insert into counsel.center_access_log (user_id, kind, session_ids) values (auth.uid(), 'list', v_ids);
  end if;
  return jsonb_build_object(
    'center', (
      select jsonb_build_object('name', c.name, 'phone', c.phone, 'address', c.address, 'operating_hours', c.operating_hours)
      from counsel.centers c where c.id = any (counsel_private.my_center_ids())
    ),
    'hq_phone', (select c.phone from counsel.centers c where c.is_headquarters),
    'sessions', v
  );
end
$$;

-- 5) 센터 상세: 예약 요청일 때만 가능한 때와 first_contact 를 붙인다. 시간을 정한 뒤에는 쓰지 않는다
create or replace function counsel.rpc_center_session(p_session_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  s counsel.sessions%rowtype;
  a counsel.applications%rowtype;
  p counsel.purchases%rowtype;
  v jsonb;
  v_from bigint;
  v_extra jsonb;
  v_availability jsonb;
  v_left boolean;
  v_locked boolean;
begin
  perform counsel_private._require_center_booking();
  select * into s from counsel.sessions x where x.id = p_session_id;
  if not found or counsel_private._center_sees(s) is not true then
    raise exception using errcode = 'P0001', message = 'COUNSEL:NOT_FOUND';
  end if;
  select * into p from counsel.purchases x where x.id = s.purchase_id;
  select * into a from counsel.applications x where x.purchase_id = s.purchase_id;
  insert into counsel.center_access_log (user_id, kind, session_ids) values (auth.uid(), 'detail', array[s.id]);

  v := jsonb_build_object(
    'id', s.id, 'seq', s.seq, 'seq_count', (select count(*)::int from counsel.sessions y where y.purchase_id = s.purchase_id and y.status <> 'cancelled'),
    'status', s.status, 'version', s.version, 'client_name', coalesce(a.client_name, a.guardian_name), 'scheduled_at', s.scheduled_at, 'method', s.method
  );
  if s.status = 'cancelled' then
    return v;
  end if;

  v_from := counsel_private._center_request_event(s);
  select x.extra, x.availability into v_extra, v_availability from counsel.application_answers x where x.purchase_id = s.purchase_id;
  select count(*) filter (where x.exam_status <> 'completed') > 0 into v_left
  from counsel.purchase_tests x where x.purchase_id = s.purchase_id and x.exam_status <> 'deleted' having count(*) > 0;
  -- 서랍에서 신청한 구매 건은 회차가 한 번이라도 확정돼야 검사가 열리고, 열린 검사는 다시 잠기지 않는다(서랍 api/lib/counsel.ts). 이미 다 마쳤으면 열 것이 없다
  v_locked := v_extra is not null and v_left is not false
    and not exists (
      select 1 from counsel.session_events e join counsel.sessions x on x.id = e.session_id
      where x.purchase_id = s.purchase_id and e.to_status in ('confirmed', 'completed')
    );
  v := v || jsonb_build_object(
    'client_phone', a.client_phone, 'client_birth', a.client_birth, 'guardian_name', a.guardian_name, 'guardian_phone', a.guardian_phone,
    'submitted_at', coalesce(a.submitted_at, p.created_at), 'product_name', coalesce(p.product_name, a.test_name),
    'preferred_schedule', a.preferred_schedule, 'preferred_method', a.preferred_method,
    'note', (select e.note from counsel.session_events e where e.id = v_from),
    -- 상담 전에 해야 할 검사가 남았는지, 이 예약을 확정하면 그 검사가 열리는지
    'tests_pending', v_locked or coalesce(v_left, false), 'tests_locked', v_locked,
    'events', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', e.id, 'at', e.at, 'kind', e.kind, 'to_status', e.to_status, 'to_scheduled_at', e.to_scheduled_at,
        'by_center', exists (select 1 from counsel.center_members m where m.user_id = e.actor and m.center_id = s.center_id)
      ) order by e.id desc), '[]'::jsonb)
      from counsel.session_events e where e.session_id = s.id and e.id >= v_from
    )
  );
  if s.status = 'requested' then
    v := v || jsonb_build_object('availability', v_availability, 'first_contact', counsel_private._first_contact(s));
  end if;
  if s.status in ('confirmed', 'completed') then
    v := v || jsonb_build_object(
      'reason', a.reason, 'expectation', a.expectation,
      -- 서랍 신청서는 주제와 만난 기간을 원장 칸이 아니라 추가 답변에 담는다. 문항 이름으로 이 둘만 고른다
      'counsel_field', coalesce(a.counsel_field, (select x->>'value' from jsonb_array_elements(v_extra) x where x->>'id' = 'topics' limit 1)),
      'together', (select x->>'value' from jsonb_array_elements(v_extra) x where x->>'id' = 'dating' limit 1),
      'tests', (
        select coalesce(jsonb_agg(jsonb_build_object('test_name', x.test_name, 'unit_no', x.unit_no, 'exam_status', x.exam_status)
          order by x.unit_no, x.created_at, x.id), '[]'::jsonb)
        from counsel.purchase_tests x where x.purchase_id = s.purchase_id and x.exam_status <> 'deleted'
      )
    );
  end if;
  return v;
end
$$;
