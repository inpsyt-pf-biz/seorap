-- 센터가 확정하거나 바꾼 일정을 인싸이트가 열어 봤는지. 목록의 '새로 확정된 일정'은 아직 열어 보지 않은 것만 보인다.
-- 회차 줄에 적으면 version 이 올라 센터가 저장하던 일이 거절되므로 따로 둔다. 누가 열어 봐도 모두에게 본 것이 된다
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

-- 화면에 보인 확정·변경 기록까지 본 것으로 남긴다. 그 뒤에 센터가 또 바꾸면 다시 새 일정이 된다
create function counsel.rpc_mark_session_seen(p_session_id uuid, p_event_id bigint) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not counsel_private.has_cap('session.assign') then
    raise exception using errcode = 'P0001', message = 'COUNSEL:FORBIDDEN';
  end if;
  if not exists (select 1 from counsel.session_events e where e.id = p_event_id and e.session_id = p_session_id) then
    raise exception using errcode = 'P0001', message = 'COUNSEL:NOT_FOUND';
  end if;
  insert into counsel.session_seen as x (session_id, event_id, seen_at, seen_by)
  values (p_session_id, p_event_id, counsel_private._now(), auth.uid())
  on conflict (session_id) do update set event_id = excluded.event_id, seen_at = excluded.seen_at, seen_by = excluded.seen_by
    where x.event_id < excluded.event_id;
end
$$;
revoke all on function counsel.rpc_mark_session_seen(uuid, bigint) from public, anon, authenticated;
grant execute on function counsel.rpc_mark_session_seen(uuid, bigint) to authenticated;
