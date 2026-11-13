-- 서랍 운영(퇴로) 화면 권한 (11-11). 본사 관리자만 발송 정지·화면 점검 스위치와 비상 발송 목록을 쓴다.
-- 스위치와 목록은 서랍 DB 에 있다. 상담 어드민 화면이 서랍 API(ops/*)를 로그인 토큰과 함께 부르면,
-- 서랍 서버가 그 토큰의 주인을 아래 함수로 확인한다(서랍 연결 통로 ④).

insert into counsel.role_caps (member_role, cap) values ('hq_admin', 'seorap.ops');

create function counsel.rpc_seorap_staff(p_user_id uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'display_name', (select display_name from counsel.profiles where user_id = p_user_id),
    'can_ops', exists (
      select 1 from counsel.center_members m
      join counsel.centers c on c.id = m.center_id
      join counsel.role_caps r on r.member_role = m.member_role
      where m.user_id = p_user_id and m.left_at is null and c.status <> 'terminated' and r.cap = 'seorap.ops'
    )
  )
$$;

revoke all on function counsel.rpc_seorap_staff(uuid) from public, anon, authenticated;
grant execute on function counsel.rpc_seorap_staff(uuid) to service_role;
