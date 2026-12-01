-- 서랍 검사 설정 (11-17 건우님 결정, 12-01 계획 승인. Works-archive 01-plan §0)
-- 검사마다 고객 서랍에 보일 버튼(실시하기 · 전달하기)과 전달 호칭을 상담 어드민 "서랍 검사 설정"에서 정한다.
-- - 열쇠는 검사상품 ID(vouchers.test_item_id)다. 관리코드(상품)를 보지 않는다 → 담당자가 서랍에 상품을 등록하지 않는다
-- - 처음 보는 검사는 발송권이 생길 때 저절로 한 줄 생긴다. 기본값은 둘 다 켬
-- - 둘 다 끌 수는 없다
-- - 관리코드 구성표(product_mapping_items)의 호칭은 여기로 옮기고, 그 칸은 더 읽지 않는다(지우는 것은 다음 조각)

create table app.test_settings (
  test_item_id text primary key,
  test_name text not null,
  allow_launch boolean not null default true,
  allow_forward boolean not null default true,
  recipient_labels text[] not null default '{}' check (cardinality(recipient_labels) <= 12),
  first_seen_at timestamptz not null default now(),
  updated_at timestamptz,
  updated_by text,
  check (allow_launch or allow_forward)
);
alter table app.test_settings enable row level security;

-- 바꾼 기록. 전후 값과 누가 언제
create table app.test_setting_logs (
  id uuid primary key default gen_random_uuid(),
  test_item_id text not null references app.test_settings (test_item_id),
  before jsonb not null,
  after jsonb not null,
  changed_by text not null,
  changed_at timestamptz not null default now()
);
alter table app.test_setting_logs enable row level security;
create index test_setting_logs_item on app.test_setting_logs (test_item_id, changed_at desc);

-- 발송권이 생기면 처음 보는 검사를 목록에 채운다
create function app.test_settings_touch() returns trigger
language plpgsql set search_path = app, public as $$
begin
  insert into app.test_settings (test_item_id, test_name) values (new.test_item_id, new.test_name)
  on conflict (test_item_id) do nothing;
  return new;
end;
$$;
create trigger vouchers_test_settings after insert on app.vouchers
  for each row execute function app.test_settings_touch();

-- 이미 있는 발송권의 검사와, 관리코드 구성표에 적어 둔 호칭을 옮긴다 (검사마다 처음 만난 비어 있지 않은 호칭 목록)
insert into app.test_settings (test_item_id, test_name, first_seen_at)
select distinct on (v.test_item_id) v.test_item_id, v.test_name, v.created_at
  from app.vouchers v order by v.test_item_id, v.created_at
on conflict (test_item_id) do nothing;

update app.test_settings t set recipient_labels = m.recipient_labels
  from (
    select distinct on (psy_item_id) psy_item_id, recipient_labels
      from app.product_mapping_items where cardinality(recipient_labels) > 0
     order by psy_item_id, id
  ) m
 where m.psy_item_id = t.test_item_id and cardinality(t.recipient_labels) = 0;

-- 어드민 목록: 검사마다 아직 쓰지 않은 발송권 수를 함께 준다 (스위치 확인 창의 "N매")
-- 쓰지 않은 발송권 = 발급됨 · 취소 아님 · 실시 · 코드 보기 · 전달 · 플랫폼 삭제 없음
create function app.test_settings_list()
returns table (
  test_item_id text, test_name text, allow_launch boolean, allow_forward boolean, recipient_labels text[],
  first_seen_at timestamptz, updated_at timestamptz, updated_by text, unused_count int
)
language sql stable set search_path = app, public as $$
  select t.test_item_id, t.test_name, t.allow_launch, t.allow_forward, t.recipient_labels,
         t.first_seen_at, t.updated_at, t.updated_by,
         (select count(*)::int from app.vouchers v
           where v.test_item_id = t.test_item_id and v.issue_status = 'issued'
             and v.cancel_status in ('none', 'rejected') and v.first_launched_at is null
             and v.first_code_exposed_at is null and v.current_forward_id is null and v.platform_deleted_at is null)
    from app.test_settings t
   order by t.test_name, t.test_item_id
$$;

-- 저장. 줄을 잠그고 전후 값을 기록한다. 없는 검사면 false
create function app.test_setting_save(
  p_test_item_id text, p_allow_launch boolean, p_allow_forward boolean, p_labels text[], p_by text
) returns boolean
language plpgsql set search_path = app, public as $$
declare
  v_old app.test_settings%rowtype;
begin
  select * into v_old from app.test_settings where test_item_id = p_test_item_id for update;
  if not found then
    return false;
  end if;
  update app.test_settings
     set allow_launch = p_allow_launch, allow_forward = p_allow_forward, recipient_labels = p_labels,
         updated_at = now(), updated_by = p_by
   where test_item_id = p_test_item_id;
  insert into app.test_setting_logs (test_item_id, before, after, changed_by)
  values (
    p_test_item_id,
    jsonb_build_object('allowLaunch', v_old.allow_launch, 'allowForward', v_old.allow_forward, 'recipientLabels', to_jsonb(v_old.recipient_labels)),
    jsonb_build_object('allowLaunch', p_allow_launch, 'allowForward', p_allow_forward, 'recipientLabels', to_jsonb(p_labels)),
    p_by
  );
  return true;
end;
$$;

revoke all on function app.test_settings_list() from public, anon, authenticated;
grant execute on function app.test_settings_list() to service_role;
revoke all on function app.test_setting_save(text, boolean, boolean, text[], text) from public, anon, authenticated;
grant execute on function app.test_setting_save(text, boolean, boolean, text[], text) to service_role;
