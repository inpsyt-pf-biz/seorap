-- 센터 예약: 표와 공용 규칙. 센터는 자기 센터로 온 예약 요청을 보고, 고객과 전화로 정한 일시로 확정한다.
-- 센터에는 표를 열지 않는다. 정해진 칸만 돌려주는 함수로만 보여 주고, 바꾸는 일도 센터 전용 함수로만 받는다(20261229000002).

-- 1) 센터 일정 담당자의 능력. 본사의 session.manage 와 나눈다(그 능력은 모든 센터의 건을 바꿀 수 있다)
insert into counsel.role_caps (member_role, cap) values ('center_scheduler', 'session.book');

-- 2) 센터 표와 상담사 표에는 본사 메모·계약 기간·담당자 연락처가 함께 있어 본사만 읽는다
drop policy centers_read on counsel.centers;
create policy centers_read on counsel.centers for select to authenticated using ((select counsel_private.is_hq()));
drop policy center_counselors_read on counsel.center_counselors;
create policy center_counselors_read on counsel.center_counselors for select to authenticated using ((select counsel_private.is_hq()));

-- 3) 상담 길이. 상담마다 다르며 30분 단위로 8시간까지다. 길이가 없던 때 잡은 상담은 한 시간으로 채운다
alter table counsel.sessions add column duration_min integer check (duration_min between 30 and 480 and duration_min % 30 = 0);
update counsel.sessions set duration_min = 60 where scheduled_at is not null;
alter table counsel.sessions add constraint sessions_duration_with_schedule check ((scheduled_at is null) = (duration_min is null));

-- 4) 기록. 길이와 방식을 앞뒤로 남긴다. 예전 줄은 고칠 수 없으므로 비워 둔다(시작 시각만 보인다).
--    missed_call 은 센터가 전화했는데 안 받으신 것, center_note 는 인싸이트가 센터에 남긴 말이다.
--    잘못 누른 전화 기록은 지울 수 없으므로 되돌린 기록(call_undone, undo_of)을 덧붙여 없던 일로 친다
alter table counsel.session_events drop constraint session_events_kind_check;
alter table counsel.session_events add constraint session_events_kind_check
  check (kind in ('created', 'imported', 'assigned', 'reassigned', 'status_changed', 'rescheduled', 'missed_call', 'call_undone', 'center_note'));
alter table counsel.session_events add column from_duration_min integer;
alter table counsel.session_events add column to_duration_min integer;
alter table counsel.session_events add column undo_of bigint unique references counsel.session_events (id);
alter table counsel.session_events add constraint session_events_undo_check check ((kind = 'call_undone') = (undo_of is not null));
alter table counsel.session_events add column from_method text;
alter table counsel.session_events add column to_method text;

-- 5) 고객이 서랍에서 고른 가능한 때와 희망 상담일. 모양은 서랍 core/counselForm.ts 의 LedgerAvailability:
--    {"cells": [{"day": "평일", "slot": "저녁", "hours": "18~21시"}], "start_date": null, "wish_date": "2027-01-06"}
--    이 칸이 생기기 전에 받은 신청서, 구글폼과 직접 등록한 건은 비어 있고, 센터 화면은 글(applications.preferred_schedule)만 보인다
alter table counsel.application_answers add column availability jsonb check (jsonb_typeof(availability) = 'object');

-- 6) 센터 계정이 고객 정보를 연 기록. 덧붙이기만 되고, 화면에는 아직 열지 않는다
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
revoke all on counsel.center_access_log from public, anon, authenticated;

-- 7) 센터가 확정하거나 바꾼 일정을 인싸이트가 열어 봤는지. 목록의 '새로 확정된 일정'은 아직 열어 보지 않은 것만 보인다.
--    회차 줄에 적으면 version 이 올라 센터가 저장하던 일이 거절되므로 따로 둔다. 누가 열어 봐도 모두에게 본 것이 된다
create table counsel.session_seen (
  session_id uuid primary key references counsel.sessions (id) on delete cascade,
  event_id bigint not null references counsel.session_events (id) on delete cascade,
  seen_at timestamptz not null default now(),
  seen_by uuid references auth.users (id) on delete set null
);
alter table counsel.session_seen enable row level security;
revoke all on counsel.session_seen from public, anon, authenticated;
grant select on counsel.session_seen to authenticated;
create policy session_seen_read on counsel.session_seen for select to authenticated using ((select counsel_private.is_hq()));

-- 8) 센터에 예약을 요청할 수 없는 이유. 센터가 전화하려면 신청서·개인정보 제3자 제공 동의·전화번호가 모두 있어야 한다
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

-- 9) 상담 진행 바꾸기의 본문. 본사 함수와 센터 함수가 함께 쓴다. 능력은 부르는 함수가 먼저 확인한다.
--    p_center_ids 가 있으면 그 센터들의 회차만 바꾸고, 아니면 없는 회차와 똑같이 거부한다. 할 수 있는 일은 상태마다 정해져 있다(core/sessions.ts 와 같다).
--   confirm    예약 요청 → 예약 확정 (예약 일시·길이 필수)
--   reschedule 예약 확정 → 예약 확정 (새 예약 일시·길이·사유 필수)
--   complete   예약 확정 → 상담 완료
--   unable     예약 요청·예약 확정 → 상담 불가 (사유 필수)
--   cancel     미배정·예약 요청·예약 확정·상담 불가 → 취소 (사유 필수)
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

-- 10) 센터에 보이는 회차: 지금 내 센터의 예약 요청·예약 확정·상담 완료, 그리고 요청이나 확정 뒤에 취소된 회차(취소된 사실만).
--     상담 불가로 돌려보낸 회차와 다른 센터로 넘어간 회차는 보이지 않는다.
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

-- 센터에 보이는 말. 요청할 때 적은 말을 나중에 고치거나 더할 수 있다. 기록에는 모두 남고, 센터에는 마지막 말만 보인다
create function counsel_private._center_note(s counsel.sessions) returns text
language sql stable set search_path = ''
as $$
  select e.note from counsel.session_events e, counsel_private._center_request_event(s) r
  where e.session_id = s.id and (e.id = r or (e.id > r and e.kind = 'center_note'))
  order by e.id desc limit 1
$$;

-- 신청한 고객에게 처음 연락하는 건인지. 연락 기한은 이런 건에만 보인다.
-- 다음 회차와, 한 번 확정했다가 다시 배정한 건은 고객이 이미 연락을 받았다
create function counsel_private._first_contact(s counsel.sessions) returns boolean
language sql stable set search_path = ''
as $$
  select s.seq = 1 and not exists (select 1 from counsel.session_events e where e.session_id = s.id and e.to_status = 'confirmed')
$$;

-- 지금의 요청을 받은 뒤 전화했는데 안 받으신 횟수와 마지막 때
create function counsel_private._missed_calls(s counsel.sessions) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object('missed_calls', count(*)::int, 'missed_at', max(e.at))
  from counsel.session_events e
  where e.session_id = s.id and e.kind = 'missed_call' and e.id >= counsel_private._center_request_event(s)
    and not exists (select 1 from counsel.session_events u where u.undo_of = e.id)
$$;

-- 센터 함수를 부를 수 있는 계정인지
create function counsel_private._require_center_booking() returns void
language plpgsql stable set search_path = ''
as $$
begin
  if not counsel_private.has_cap('session.book') then
    raise exception using errcode = 'P0001', message = 'COUNSEL:FORBIDDEN';
  end if;
end
$$;

revoke all on all functions in schema counsel_private from public, anon;
revoke all on function counsel_private._request_block(uuid) from authenticated;
revoke all on function counsel_private._change_session(uuid[], uuid, integer, text, timestamptz, integer, text, text) from authenticated;
revoke all on function counsel_private._center_sees(counsel.sessions) from authenticated;
revoke all on function counsel_private._center_request_event(counsel.sessions) from authenticated;
revoke all on function counsel_private._center_note(counsel.sessions) from authenticated;
revoke all on function counsel_private._first_contact(counsel.sessions) from authenticated;
revoke all on function counsel_private._missed_calls(counsel.sessions) from authenticated;
revoke all on function counsel_private._require_center_booking() from authenticated;
