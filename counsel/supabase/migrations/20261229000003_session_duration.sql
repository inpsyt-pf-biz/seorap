-- 상담 길이: 상담마다 몇 분인지 저장한다. 센터가 고객과 정한 만큼(30분 단위, 8시간까지) 잡고, 겹치는지도 실제 길이로 본다.

-- 1) 회차와 기록에 길이를 둔다. 길이가 없던 때 잡은 상담은 한 시간으로 채운다. 기록은 고칠 수 없으므로 예전 줄은 비워 둔다(시작 시각만 보인다)
alter table counsel.sessions add column duration_min integer check (duration_min between 30 and 480 and duration_min % 30 = 0);
update counsel.sessions set duration_min = 60 where scheduled_at is not null;
alter table counsel.sessions add constraint sessions_duration_with_schedule check ((scheduled_at is null) = (duration_min is null));
alter table counsel.session_events add column from_duration_min integer;
alter table counsel.session_events add column to_duration_min integer;

-- 2) 다시 배정하면 일시와 함께 길이도 지운다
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
    if s.status not in ('unassigned', 'requested', 'unable') or s.center_id is not distinct from p_center_id then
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

-- 3) 확정하고 바꿀 때 길이를 함께 받는다. 받는 값이 늘어 함수를 새로 만든다
drop function counsel.rpc_center_update_session(uuid, integer, text, timestamptz, text);
drop function counsel.rpc_update_session(uuid, integer, text, timestamptz, text, text);
drop function counsel_private._change_session(uuid[], uuid, integer, text, timestamptz, text, text);

create function counsel_private._change_session(
  p_center_ids uuid[],
  p_session_id uuid,
  p_version integer,
  p_action text,
  p_scheduled_at timestamptz,
  p_duration_min integer,
  p_method text,
  p_reason text
) returns integer
language plpgsql set search_path = ''
as $$
declare
  s counsel.sessions%rowtype;
  v_reason text := counsel_private._blank_to_null(p_reason);
  v_to text;
  v_schedule boolean := p_action in ('confirm', 'reschedule');
  v_version integer;
begin
  select * into s from counsel.sessions x
  where x.id = p_session_id and (p_center_ids is null or x.center_id = any (p_center_ids)) for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'COUNSEL:NOT_FOUND';
  end if;
  if s.version is distinct from p_version then
    raise exception using errcode = 'P0001', message = 'COUNSEL:VERSION_CONFLICT';
  end if;
  if char_length(v_reason) > 500 or (p_method is not null and p_method not in ('offline', 'online')) then
    raise exception using errcode = 'P0001', message = 'COUNSEL:INVALID_INPUT', detail = 'reason or method';
  end if;
  if p_action = 'confirm' and s.status = 'requested' then v_to := 'confirmed';
  elsif p_action = 'reschedule' and s.status = 'confirmed' then v_to := 'confirmed';
  elsif p_action = 'complete' and s.status = 'confirmed' then v_to := 'completed';
  elsif p_action = 'unable' and s.status in ('requested', 'confirmed') then v_to := 'unable';
  elsif p_action = 'cancel' and s.status in ('unassigned', 'requested', 'confirmed', 'unable') then v_to := 'cancelled';
  elsif p_action in ('confirm', 'reschedule', 'complete', 'unable', 'cancel') then
    raise exception using errcode = 'P0001', message = 'COUNSEL:INVALID_TRANSITION';
  else
    raise exception using errcode = 'P0001', message = 'COUNSEL:INVALID_INPUT', detail = 'action';
  end if;
  if (v_schedule and p_scheduled_at is null)
    or (p_action in ('reschedule', 'unable', 'cancel') and v_reason is null) then
    raise exception using errcode = 'P0001', message = 'COUNSEL:INVALID_INPUT', detail = 'scheduled_at or reason required';
  end if;
  -- 길이는 30분 단위로 8시간까지, 그날 자정을 넘기지 않는다(core/booking.ts 와 같다)
  if v_schedule and (
    p_duration_min is null or p_duration_min not between 30 and 480 or p_duration_min % 30 <> 0
    or (p_scheduled_at at time zone 'Asia/Seoul')::date
      <> ((p_scheduled_at + make_interval(mins => p_duration_min) - interval '1 second') at time zone 'Asia/Seoul')::date
  ) then
    raise exception using errcode = 'P0001', message = 'COUNSEL:INVALID_INPUT', detail = 'duration_min';
  end if;

  update counsel.sessions set
    status = v_to,
    scheduled_at = case when v_schedule then p_scheduled_at else scheduled_at end,
    duration_min = case when v_schedule then p_duration_min else duration_min end,
    method = case when v_schedule then coalesce(p_method, method) else method end,
    updated_by = auth.uid()
  where id = s.id
  returning version into v_version;
  insert into counsel.session_events (
    session_id, actor, kind, from_status, to_status, from_center, to_center,
    from_scheduled_at, to_scheduled_at, from_duration_min, to_duration_min, note
  ) values (
    s.id, auth.uid(), case when p_action = 'reschedule' then 'rescheduled' else 'status_changed' end, s.status, v_to,
    s.center_id, s.center_id, s.scheduled_at, case when v_schedule then p_scheduled_at else s.scheduled_at end,
    s.duration_min, case when v_schedule then p_duration_min else s.duration_min end, v_reason
  );
  return v_version;
end
$$;

create function counsel.rpc_update_session(
  p_session_id uuid,
  p_version integer,
  p_action text,
  p_scheduled_at timestamptz,
  p_duration_min integer,
  p_method text,
  p_reason text
) returns integer
language plpgsql security definer set search_path = ''
as $$
begin
  if not counsel_private.has_cap('session.manage') then
    raise exception using errcode = 'P0001', message = 'COUNSEL:FORBIDDEN';
  end if;
  return counsel_private._change_session(null, p_session_id, p_version, p_action, p_scheduled_at, p_duration_min, p_method, p_reason);
end
$$;

-- 센터: 상담 방식과 길이를 꼭 받고, 일시는 지금 이후 1년 안의 정각이나 30분이어야 한다
create function counsel.rpc_center_update_session(
  p_session_id uuid,
  p_version integer,
  p_action text,
  p_scheduled_at timestamptz,
  p_duration_min integer,
  p_method text
) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  s counsel.sessions%rowtype;
  v_now timestamptz := counsel_private._now();
begin
  perform counsel_private._require_center_booking();
  select * into s from counsel.sessions x where x.id = p_session_id;
  if not found or counsel_private._center_sees(s) is not true then
    raise exception using errcode = 'P0001', message = 'COUNSEL:NOT_FOUND';
  end if;
  if p_action is distinct from 'confirm' then
    raise exception using errcode = 'P0001', message = 'COUNSEL:INVALID_INPUT', detail = 'action';
  end if;
  if p_method is null or p_scheduled_at is null then
    raise exception using errcode = 'P0001', message = 'COUNSEL:INVALID_INPUT', detail = 'scheduled_at or method required';
  end if;
  if p_scheduled_at <= v_now or p_scheduled_at > v_now + interval '1 year' then
    raise exception using errcode = 'P0001', message = 'COUNSEL:INVALID_INPUT', detail = 'scheduled_at out of range';
  end if;
  if p_scheduled_at <> date_bin('30 minutes', p_scheduled_at, timestamptz '2000-01-01 00:00:00+09') then
    raise exception using errcode = 'P0001', message = 'COUNSEL:INVALID_INPUT', detail = 'scheduled_at must be on the half hour';
  end if;
  return counsel_private._change_session(counsel_private.my_center_ids(), p_session_id, p_version, p_action, p_scheduled_at, p_duration_min, p_method, null);
end
$$;

-- 4) 센터 목록과 상세에 길이를 붙인다. 나머지는 20261229000002 와 같다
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
    'note', (select e.note from counsel.session_events e where e.id = v_from),
    -- 상담 전에 해야 할 검사가 남았는지, 이 예약을 확정하면 그 검사가 열리는지
    'tests_pending', v_locked or coalesce(v_left, false), 'tests_locked', v_locked,
    'events', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', e.id, 'at', e.at, 'kind', e.kind, 'to_status', e.to_status, 'to_scheduled_at', e.to_scheduled_at, 'to_duration_min', e.to_duration_min,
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

revoke all on function counsel_private._change_session(uuid[], uuid, integer, text, timestamptz, integer, text, text) from public, anon, authenticated;
revoke all on function counsel.rpc_update_session(uuid, integer, text, timestamptz, integer, text, text) from public, anon, authenticated;
revoke all on function counsel.rpc_center_update_session(uuid, integer, text, timestamptz, integer, text) from public, anon, authenticated;
grant execute on function counsel.rpc_update_session(uuid, integer, text, timestamptz, integer, text, text) to authenticated;
grant execute on function counsel.rpc_center_update_session(uuid, integer, text, timestamptz, integer, text) to authenticated;
