-- 서랍 검사 설정 화면 권한 (12-01). 본사 관리자만 검사마다 실시하기 · 전달하기 버튼과 전달 호칭을 정한다.
-- 설정은 서랍 DB(app.test_settings)에 있고, 상담 어드민 화면이 서랍 API(ops/tests*)를 로그인 토큰과 함께 부른다

insert into counsel.role_caps (member_role, cap) values ('hq_admin', 'seorap.tests');

create or replace function counsel.rpc_seorap_staff(p_user_id uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  with caps as (
    select r.cap from counsel.center_members m
    join counsel.centers c on c.id = m.center_id
    join counsel.role_caps r on r.member_role = m.member_role
    where m.user_id = p_user_id and m.left_at is null and c.status <> 'terminated'
  )
  select jsonb_build_object(
    'display_name', (select display_name from counsel.profiles where user_id = p_user_id),
    'can_ops', exists (select 1 from caps where cap = 'seorap.ops'),
    'can_terms', exists (select 1 from caps where cap = 'seorap.terms'),
    'can_tests', exists (select 1 from caps where cap = 'seorap.tests')
  )
$$;

revoke all on function counsel.rpc_seorap_staff(uuid) from public, anon, authenticated;
grant execute on function counsel.rpc_seorap_staff(uuid) to service_role;
