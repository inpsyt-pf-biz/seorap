-- 서랍 약관 관리 화면 권한 (11-13). 본사 관리자만 서랍 이용 동의·개인정보 처리방침을 고치고 게시한다.
-- 약관 본문과 판은 서랍 DB 에 있다(상담 어드민 연결이 끊겨도 고객이 동의 화면을 볼 수 있어야 한다).
-- 상담 어드민 화면이 서랍 API(ops/terms*)를 로그인 토큰과 함께 부르고, 서랍 서버가 아래 함수로 권한을 확인한다

insert into counsel.role_caps (member_role, cap) values ('hq_admin', 'seorap.terms');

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
    'can_terms', exists (select 1 from caps where cap = 'seorap.terms')
  )
$$;

revoke all on function counsel.rpc_seorap_staff(uuid) from public, anon, authenticated;
grant execute on function counsel.rpc_seorap_staff(uuid) to service_role;
