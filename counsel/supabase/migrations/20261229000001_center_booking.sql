-- 센터 공용 계정 1차 (개발 계획 1단계): 센터가 자기 센터로 온 예약 요청을 보고, 고객과 정한 일시로 확정한다.
-- 센터에는 표를 열지 않는다. 정해진 칸만 돌려주는 함수(rpc_center_sessions · rpc_center_session)로만 보여 주고,
-- 바꾸는 일도 센터 전용 함수(rpc_center_update_session) 하나로만 받는다.

-- 1) 센터 일정 담당자의 능력. 본사의 session.manage 와 나눈다(그 능력은 모든 센터의 건을 바꿀 수 있다)
insert into counsel.role_caps (member_role, cap) values ('center_scheduler', 'session.book');

-- 2) 센터 표와 상담사 표에는 본사 메모·계약 기간·담당자 연락처가 함께 있어 본사만 읽는다
drop policy centers_read on counsel.centers;
create policy centers_read on counsel.centers for select to authenticated using ((select counsel_private.is_hq()));
drop policy center_counselors_read on counsel.center_counselors;
create policy center_counselors_read on counsel.center_counselors for select to authenticated using ((select counsel_private.is_hq()));

-- 3) 센터에 예약을 요청할 수 없는 이유. 센터가 전화하려면 신청서·개인정보 제3자 제공 동의·전화번호가 모두 있어야 한다
--    (core/purchases.ts 의 requestBlock 과 같다)
create function counsel_private._request_block(p_purchase_id uuid) returns text
language sql stable set search_path = ''
as $$
  select case
    when a.purchase_id is null then 'no_application'
    when not a.consent_third_party then 'no_consent'
    when coalesce(counsel_private._blank_to_null(a.client_phone), counsel_private._blank_to_null(a.guardian_phone)) is null then 'no_phone'
  end
  from (select p_purchase_id as id) p
  left join counsel.applications a on a.purchase_id = p.id
$$;

-- 4) 센터 배정. 요청할 수 없는 회차는 배정하지 않고 이유와 함께 blocked 로 돌려준다(assigned + skipped + blocked = 받은 회차 수)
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
      status = 'requested', center_id = p_center_id, scheduled_at = null,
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

-- 5) 상담 진행 바꾸기의 본문. 본사 함수와 센터 함수가 함께 쓴다. 능력은 부르는 함수가 먼저 확인한다.
--    p_center_ids 가 있으면 그 센터들의 회차만 바꾸고, 아니면 없는 회차와 똑같이 거부한다. 할 수 있는 일은 상태마다 정해져 있다(core/sessions.ts 와 같다).
--   confirm    예약 요청 → 예약 확정 (예약 일시 필수)
--   reschedule 예약 확정 → 예약 확정 (새 예약 일시·사유 필수)
--   complete   예약 확정 → 상담 완료
--   unable     예약 요청·예약 확정 → 상담 불가 (사유 필수)
--   cancel     미배정·예약 요청·예약 확정·상담 불가 → 취소 (사유 필수)
create function counsel_private._change_session(
  p_center_ids uuid[],
  p_session_id uuid,
  p_version integer,
  p_action text,
  p_scheduled_at timestamptz,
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

  update counsel.sessions set
    status = v_to,
    scheduled_at = case when v_schedule then p_scheduled_at else scheduled_at end,
    method = case when v_schedule then coalesce(p_method, method) else method end,
    updated_by = auth.uid()
  where id = s.id
  returning version into v_version;
  insert into counsel.session_events (
    session_id, actor, kind, from_status, to_status, from_center, to_center, from_scheduled_at, to_scheduled_at, note
  ) values (
    s.id, auth.uid(), case when p_action = 'reschedule' then 'rescheduled' else 'status_changed' end, s.status, v_to,
    s.center_id, s.center_id, s.scheduled_at, case when v_schedule then p_scheduled_at else s.scheduled_at end, v_reason
  );
  return v_version;
end
$$;

-- 본사: 받는 값과 결과는 전과 같다
create or replace function counsel.rpc_update_session(
  p_session_id uuid,
  p_version integer,
  p_action text,
  p_scheduled_at timestamptz,
  p_method text,
  p_reason text
) returns integer
language plpgsql security definer set search_path = ''
as $$
begin
  if not counsel_private.has_cap('session.manage') then
    raise exception using errcode = 'P0001', message = 'COUNSEL:FORBIDDEN';
  end if;
  return counsel_private._change_session(null, p_session_id, p_version, p_action, p_scheduled_at, p_method, p_reason);
end
$$;

-- 6) 센터에 보이는 회차: 지금 내 센터의 예약 요청·예약 확정·상담 완료, 그리고 요청이나 확정 뒤에 취소된 회차(취소된 사실만).
--    상담 불가로 돌려보낸 회차와 다른 센터로 넘어간 회차는 보이지 않는다.
create function counsel_private._center_sees(s counsel.sessions) returns boolean
language sql stable set search_path = ''
as $$
  select s.center_id = any (counsel_private.my_center_ids()) and (
    s.status in ('requested', 'confirmed', 'completed')
    or (s.status = 'cancelled' and (
      select e.from_status in ('requested', 'confirmed') from counsel.session_events e
      where e.session_id = s.id and e.to_status = 'cancelled' order by e.id desc limit 1
    ))
  )
$$;

-- 이 센터가 지금의 요청을 받은 기록 줄. 이보다 앞의 기록(이전 센터의 일)은 센터에 보이지 않는다
create function counsel_private._center_request_event(s counsel.sessions) returns bigint
language sql stable set search_path = ''
as $$
  select max(e.id) from counsel.session_events e
  where e.session_id = s.id and e.kind in ('assigned', 'reassigned') and e.to_center = s.center_id
$$;

-- 센터 계정이 고객 정보를 연 기록. 덧붙이기만 되고, 화면에는 아직 열지 않는다
create table counsel.center_access_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default counsel_private._now(),
  user_id uuid not null references auth.users (id),
  kind text not null check (kind in ('list', 'detail')),
  session_ids uuid[] not null
);
create index center_access_log_at on counsel.center_access_log (at);
create trigger center_access_log_append_only before update or delete on counsel.center_access_log
  for each row execute function counsel_private.append_only();
alter table counsel.center_access_log enable row level security;
alter table counsel.center_access_log force row level security;

create function counsel_private._require_center_booking() returns void
language plpgsql stable set search_path = ''
as $$
begin
  if not counsel_private.has_cap('session.book') then
    raise exception using errcode = 'P0001', message = 'COUNSEL:FORBIDDEN';
  end if;
end
$$;

-- 7) 센터 목록: 내 센터 정보, 인싸이트 대표 전화, 보이는 회차 전부.
--    전화번호와 신청 내용은 전화해야 하는 예약 요청 회차에만 붙는다.
create function counsel.rpc_center_sessions() returns jsonb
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
        'note', (select e.note from counsel.session_events e where e.id = counsel_private._center_request_event(s))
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

-- 8) 센터 상세. 신청한 이유·기대하는 점·상담 주제·만난 기간과 검사 상태는 확정한 뒤에만 붙는다(그 전에는 칸 이름도 없다).
--    복용 약물·진단명, 유입 경로, 정산, 주문자, 본사 메모, 결과지 주소, 이전 센터의 기록은 어느 때에도 담지 않는다.
create function counsel.rpc_center_session(p_session_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  s counsel.sessions%rowtype;
  a counsel.applications%rowtype;
  p counsel.purchases%rowtype;
  v jsonb;
  v_from bigint;
  v_extra jsonb;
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
  select x.extra into v_extra from counsel.application_answers x where x.purchase_id = s.purchase_id;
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

-- 9) 센터가 자기 회차를 바꾼다. 지금은 예약 확정만 한다. 상담 방식을 꼭 받고, 일시는 지금 이후 1년 안의 정각이나 30분이어야 한다
create function counsel.rpc_center_update_session(
  p_session_id uuid,
  p_version integer,
  p_action text,
  p_scheduled_at timestamptz,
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
  return counsel_private._change_session(counsel_private.my_center_ids(), p_session_id, p_version, p_action, p_scheduled_at, p_method, null);
end
$$;

revoke all on all functions in schema counsel_private from public, anon;
revoke all on function counsel_private._request_block(uuid) from authenticated;
revoke all on function counsel_private._change_session(uuid[], uuid, integer, text, timestamptz, text, text) from authenticated;
revoke all on function counsel_private._center_sees(counsel.sessions) from authenticated;
revoke all on function counsel_private._center_request_event(counsel.sessions) from authenticated;
revoke all on function counsel_private._require_center_booking() from authenticated;
revoke all on function counsel.rpc_center_sessions() from public, anon, authenticated;
revoke all on function counsel.rpc_center_session(uuid) from public, anon, authenticated;
revoke all on function counsel.rpc_center_update_session(uuid, integer, text, timestamptz, text) from public, anon, authenticated;
grant execute on function counsel.rpc_center_sessions() to authenticated;
grant execute on function counsel.rpc_center_session(uuid) to authenticated;
grant execute on function counsel.rpc_center_update_session(uuid, integer, text, timestamptz, text) to authenticated;
revoke all on counsel.center_access_log from public, anon, authenticated;
