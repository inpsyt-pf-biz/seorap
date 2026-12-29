-- 인싸이트가 상세 화면에서 바로 예약을 요청하고, 요청한 뒤에도 센터에 말을 남긴다.

-- 1) 센터에 남기는 말. 요청할 때 적은 말을 나중에 고치거나 더할 수 있다. 기록에는 모두 남고, 센터에는 마지막 말만 보인다
alter table counsel.session_events drop constraint session_events_kind_check;
alter table counsel.session_events add constraint session_events_kind_check
  check (kind in ('created', 'imported', 'assigned', 'reassigned', 'status_changed', 'rescheduled', 'missed_call', 'call_undone', 'center_note'));

create function counsel_private._center_note(s counsel.sessions) returns text
language sql stable set search_path = ''
as $$
  select e.note from counsel.session_events e, counsel_private._center_request_event(s) r
  where e.session_id = s.id and (e.id = r or (e.id > r and e.kind = 'center_note'))
  order by e.id desc limit 1
$$;
revoke all on function counsel_private._center_note(counsel.sessions) from public, anon, authenticated;

-- 요청을 보냈거나 확정된 상담에만 남긴다. 화면이 보던 센터(p_center_id)가 그사이 바뀌었으면 새 센터에 엉뚱한 말이 가지 않게 막는다.
-- 비워서 저장하면 지운 것이 된다. 회차는 바뀌지 않으므로 센터가 시간을 고르던 중이어도 확정할 수 있다
create function counsel.rpc_set_center_note(p_session_id uuid, p_center_id uuid, p_note text) returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  s counsel.sessions%rowtype;
  v_id bigint;
begin
  if not counsel_private.has_cap('session.assign') then
    raise exception using errcode = 'P0001', message = 'COUNSEL:FORBIDDEN';
  end if;
  if char_length(p_note) > 500 then
    raise exception using errcode = 'P0001', message = 'COUNSEL:INVALID_INPUT', detail = 'note too long';
  end if;
  select * into s from counsel.sessions x where x.id = p_session_id for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'COUNSEL:NOT_FOUND';
  end if;
  if s.status not in ('requested', 'confirmed') then
    raise exception using errcode = 'P0001', message = 'COUNSEL:INVALID_TRANSITION';
  end if;
  if s.center_id is distinct from p_center_id then
    raise exception using errcode = 'P0001', message = 'COUNSEL:VERSION_CONFLICT';
  end if;
  insert into counsel.session_events (session_id, actor, kind, from_center, to_center, note)
  values (s.id, auth.uid(), 'center_note', s.center_id, s.center_id, counsel_private._blank_to_null(p_note)) returning id into v_id;
  return v_id;
end
$$;
revoke all on function counsel.rpc_set_center_note(uuid, uuid, text) from public, anon, authenticated;
grant execute on function counsel.rpc_set_center_note(uuid, uuid, text) to authenticated;

-- 2) 맡기 어렵다고 한 센터에도 다시 요청할 수 있다(잘못 눌렀거나 사정이 바뀐 때). 나머지는 20261229000003 과 같다
create or replace function counsel.rpc_assign_sessions(p_session_ids uuid[], p_center_id uuid, p_note text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  s record;
  v_reason text;
  v_assigned integer := 0;
  v_blocked jsonb := '[]'::jsonb;
begin
  if not counsel_private.has_cap('session.assign') then
    raise exception using errcode = 'P0001', message = 'COUNSEL:FORBIDDEN';
  end if;
  if not exists (select 1 from counsel.centers c where c.id = p_center_id and not c.is_headquarters and c.status = 'active') then
    raise exception using errcode = 'P0001', message = 'COUNSEL:CENTER_NOT_ASSIGNABLE';
  end if;
  if char_length(p_note) > 500 then
    raise exception using errcode = 'P0001', message = 'COUNSEL:INVALID_INPUT', detail = 'note too long';
  end if;
  for s in
    select x.id, x.purchase_id, x.status, x.center_id from counsel.sessions x where x.id = any (p_session_ids) order by x.id for update
  loop
    if s.status not in ('unassigned', 'requested', 'unable') or (s.status = 'requested' and s.center_id = p_center_id) then
      continue;
    end if;
    v_reason := counsel_private._request_block(s.purchase_id);
    if v_reason is not null then
      v_blocked := v_blocked || jsonb_build_object('session_id', s.id, 'reason', v_reason);
      continue;
    end if;
    update counsel.sessions set
      status = 'requested', center_id = p_center_id, scheduled_at = null, duration_min = null,
      assigned_at = counsel_private._now(), assigned_by = auth.uid(), updated_by = auth.uid()
    where id = s.id;
    insert into counsel.session_events (session_id, actor, kind, from_status, to_status, from_center, to_center, note)
    values (s.id, auth.uid(), case when s.center_id is null then 'assigned' else 'reassigned' end,
      s.status, 'requested', s.center_id, p_center_id, counsel_private._blank_to_null(p_note));
    v_assigned := v_assigned + 1;
  end loop;
  return jsonb_build_object(
    'assigned', v_assigned,
    'skipped', coalesce(array_length(p_session_ids, 1), 0) - v_assigned - jsonb_array_length(v_blocked),
    'blocked', v_blocked
  );
end
$$;

-- 3) 센터를 고를 때 보이는 진행 중인 상담 수(예약 요청과 확정)
create or replace view counsel.center_stats with (security_invoker = true) as
  select c.id as center_id,
    count(s.id) filter (where s.status <> 'cancelled')::int as assigned_count,
    count(s.id) filter (where s.status = 'completed')::int as completed_count,
    count(s.id) filter (where s.status in ('requested', 'confirmed'))::int as open_count
  from counsel.centers c
  left join counsel.sessions s on s.center_id = c.id
  group by c.id;

-- 4) 센터 목록과 상세에는 마지막으로 남긴 말을 보낸다. 나머지는 20261229000004 와 같다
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
        'status', s.status, 'client_name', coalesce(a.client_name, a.guardian_name), 'scheduled_at', s.scheduled_at, 'duration_min', s.duration_min, 'method', s.method
      )
      || case when s.status = 'requested' then jsonb_build_object(
        'client_phone', a.client_phone, 'guardian_name', a.guardian_name, 'guardian_phone', a.guardian_phone,
        'submitted_at', coalesce(a.submitted_at, p.created_at), 'product_name', coalesce(p.product_name, a.test_name),
        'preferred_schedule', a.preferred_schedule, 'preferred_method', a.preferred_method,
        'note', counsel_private._center_note(s),
        'first_contact', counsel_private._first_contact(s)
      ) || counsel_private._missed_calls(s) else '{}'::jsonb end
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
    'status', s.status, 'version', s.version, 'client_name', coalesce(a.client_name, a.guardian_name), 'scheduled_at', s.scheduled_at, 'duration_min', s.duration_min, 'method', s.method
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
    'note', counsel_private._center_note(s),
    -- 상담 전에 해야 할 검사가 남았는지, 이 예약을 확정하면 그 검사가 열리는지
    'tests_pending', v_locked or coalesce(v_left, false), 'tests_locked', v_locked,
    'events', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', e.id, 'at', e.at, 'kind', e.kind, 'to_status', e.to_status, 'to_scheduled_at', e.to_scheduled_at, 'to_duration_min', e.to_duration_min, 'to_method', e.to_method,
        'by_center', exists (select 1 from counsel.center_members m where m.user_id = e.actor and m.center_id = s.center_id)
      ) order by e.id desc), '[]'::jsonb)
      from counsel.session_events e where e.session_id = s.id and e.id >= v_from
        -- 잘못 눌러 되돌린 전화는 되돌린 기록과 함께 보이지 않는다
        and e.undo_of is null and not exists (select 1 from counsel.session_events u where u.undo_of = e.id)
    )
  );
  if s.status = 'requested' then
    v := v || jsonb_build_object('first_contact', counsel_private._first_contact(s)) || counsel_private._missed_calls(s);
  end if;
  -- 가능한 때는 시간을 정하거나 바꿀 때만 쓴다
  if s.status in ('requested', 'confirmed') then
    v := v || jsonb_build_object('availability', v_availability);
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
