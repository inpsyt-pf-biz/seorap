-- 센터가 상담마다 하는 일을 마저 연다: 전화를 안 받으셨을 때 남기기와 되돌리기, 맡기 어려운 요청 돌려보내기, 확정한 예약 바꾸기.

-- 1) 전화 기록. 기록은 고치거나 지울 수 없으므로, 잘못 누른 것은 되돌린 기록(undo_of)을 덧붙여 없던 일로 친다
alter table counsel.session_events drop constraint session_events_kind_check;
alter table counsel.session_events add constraint session_events_kind_check
  check (kind in ('created', 'imported', 'assigned', 'reassigned', 'status_changed', 'rescheduled', 'missed_call', 'call_undone'));
alter table counsel.session_events add column undo_of bigint unique references counsel.session_events (id);
alter table counsel.session_events add constraint session_events_undo_check check ((kind = 'call_undone') = (undo_of is not null));

-- 지금의 요청을 받은 뒤 전화했는데 안 받으신 횟수와 마지막 때
create function counsel_private._missed_calls(s counsel.sessions) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object('missed_calls', count(*)::int, 'missed_at', max(e.at))
  from counsel.session_events e
  where e.session_id = s.id and e.kind = 'missed_call' and e.id >= counsel_private._center_request_event(s)
    and not exists (select 1 from counsel.session_events u where u.undo_of = e.id)
$$;
revoke all on function counsel_private._missed_calls(counsel.sessions) from public, anon, authenticated;

-- 센터: 전화했는데 안 받으셨다고 남긴다. 되돌릴 때 쓸 기록 번호를 돌려준다. 회차는 바뀌지 않으므로 version 도 그대로다
create function counsel.rpc_center_missed_call(p_session_id uuid) returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  s counsel.sessions%rowtype;
  v_id bigint;
begin
  perform counsel_private._require_center_booking();
  select * into s from counsel.sessions x where x.id = p_session_id for update;
  if not found or counsel_private._center_sees(s) is not true then
    raise exception using errcode = 'P0001', message = 'COUNSEL:NOT_FOUND';
  end if;
  if s.status <> 'requested' then
    raise exception using errcode = 'P0001', message = 'COUNSEL:INVALID_TRANSITION';
  end if;
  insert into counsel.session_events (session_id, actor, kind, from_center, to_center)
  values (s.id, auth.uid(), 'missed_call', s.center_id, s.center_id) returning id into v_id;
  return v_id;
end
$$;

-- 센터: 방금 남긴 것을 되돌린다. 지금 요청에 남긴 전화 기록만, 한 번만 되돌릴 수 있다
create function counsel.rpc_center_undo_missed_call(p_session_id uuid, p_event_id bigint) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  s counsel.sessions%rowtype;
begin
  perform counsel_private._require_center_booking();
  select * into s from counsel.sessions x where x.id = p_session_id for update;
  if not found or counsel_private._center_sees(s) is not true then
    raise exception using errcode = 'P0001', message = 'COUNSEL:NOT_FOUND';
  end if;
  if not exists (
    select 1 from counsel.session_events e
    where e.id = p_event_id and e.session_id = s.id and e.kind = 'missed_call' and e.id >= counsel_private._center_request_event(s)
  ) then
    raise exception using errcode = 'P0001', message = 'COUNSEL:NOT_FOUND';
  end if;
  insert into counsel.session_events (session_id, actor, kind, from_center, to_center, undo_of)
  values (s.id, auth.uid(), 'call_undone', s.center_id, s.center_id, p_event_id)
  on conflict (undo_of) do nothing;
end
$$;

-- 2) 기록에 상담 방식도 앞뒤로 남긴다. 일시는 그대로 두고 방식만 바꿀 수도 있어, 적어 두지 않으면 무엇이 바뀌었는지 알 수 없다.
-- 나머지는 20261229000003 과 같다
alter table counsel.session_events add column from_method text;
alter table counsel.session_events add column to_method text;
create or replace function counsel_private._change_session(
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
    from_scheduled_at, to_scheduled_at, from_duration_min, to_duration_min, from_method, to_method, note
  ) values (
    s.id, auth.uid(), case when p_action = 'reschedule' then 'rescheduled' else 'status_changed' end, s.status, v_to,
    s.center_id, s.center_id, s.scheduled_at, case when v_schedule then p_scheduled_at else s.scheduled_at end,
    s.duration_min, case when v_schedule then p_duration_min else s.duration_min end,
    s.method, case when v_schedule then coalesce(p_method, s.method) else s.method end, v_reason
  );
  return v_version;
end
$$;

-- 3) 센터가 하는 일에 맡기 어려움(decline)과 예약 변경(reschedule)을 더한다. 둘 다 이유를 꼭 받는다
drop function counsel.rpc_center_update_session(uuid, integer, text, timestamptz, integer, text);
create function counsel.rpc_center_update_session(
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
declare
  s counsel.sessions%rowtype;
  v_now timestamptz := counsel_private._now();
begin
  perform counsel_private._require_center_booking();
  select * into s from counsel.sessions x where x.id = p_session_id;
  if not found or counsel_private._center_sees(s) is not true then
    raise exception using errcode = 'P0001', message = 'COUNSEL:NOT_FOUND';
  end if;
  -- 맡기 어렵다고 돌려보내는 것은 시간을 정하기 전까지다. 확정한 뒤에는 고객과 약속이 있으므로 인싸이트와 정한다
  if p_action = 'decline' then
    if s.version is not distinct from p_version and s.status <> 'requested' then
      raise exception using errcode = 'P0001', message = 'COUNSEL:INVALID_TRANSITION';
    end if;
    return counsel_private._change_session(counsel_private.my_center_ids(), p_session_id, p_version, 'unable', null, null, null, p_reason);
  end if;
  if p_action is null or p_action not in ('confirm', 'reschedule') then
    raise exception using errcode = 'P0001', message = 'COUNSEL:INVALID_INPUT', detail = 'action';
  end if;
  if p_method is null or p_scheduled_at is null then
    raise exception using errcode = 'P0001', message = 'COUNSEL:INVALID_INPUT', detail = 'scheduled_at or method required';
  end if;
  if p_scheduled_at <= v_now or p_scheduled_at > v_now + interval '1 year' then
    raise exception using errcode = 'P0001', message = 'COUNSEL:INVALID_INPUT', detail = 'scheduled_at out of range';
  end if;
  -- 인싸이트가 정각이나 30분이 아닌 시각에 잡은 상담도, 시각을 그대로 두면 길이와 방식을 바꿀 수 있다
  if p_scheduled_at is distinct from s.scheduled_at and p_scheduled_at <> date_bin('30 minutes', p_scheduled_at, timestamptz '2000-01-01 00:00:00+09') then
    raise exception using errcode = 'P0001', message = 'COUNSEL:INVALID_INPUT', detail = 'scheduled_at must be on the half hour';
  end if;
  return counsel_private._change_session(counsel_private.my_center_ids(), p_session_id, p_version, p_action, p_scheduled_at, p_duration_min, p_method, case when p_action = 'reschedule' then p_reason end);
end
$$;

-- 4) 센터 목록과 상세에 안 받으신 횟수를 붙이고, 확정된 상담에도 고객이 가능한 때를 보낸다(예약을 바꿀 때 쓴다). 나머지는 20261229000003 과 같다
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
    'note', (select e.note from counsel.session_events e where e.id = v_from),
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

revoke all on function counsel.rpc_center_update_session(uuid, integer, text, timestamptz, integer, text, text) from public, anon, authenticated;
revoke all on function counsel.rpc_center_missed_call(uuid) from public, anon, authenticated;
revoke all on function counsel.rpc_center_undo_missed_call(uuid, bigint) from public, anon, authenticated;
grant execute on function counsel.rpc_center_update_session(uuid, integer, text, timestamptz, integer, text, text) to authenticated;
grant execute on function counsel.rpc_center_missed_call(uuid) to authenticated;
grant execute on function counsel.rpc_center_undo_missed_call(uuid, bigint) to authenticated;
