-- 서랍의 상담 카드에 보일 내용. 예약이 잡힌 회차에는 길이와 방식, 센터 주소와 전화번호를 붙이고,
-- 아직 잡히지 않은 회차에는 고객이 신청서에 적은 가능한 때와, 신청하고 처음 하는 연락인지를 붙인다(기한을 말할지 정한다).
-- 센터 이름과 달리 주소와 전화번호는 예약이 잡힌 뒤에만 넘긴다. 연락을 기다리는 동안에는 어느 센터인지 고객에게 보이지 않는다
create or replace function counsel.rpc_seorap_counsel_status(p_purchase_ids uuid[]) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'purchase_id', s.purchase_id, 'seq', s.seq, 'status', s.status, 'scheduled_at', s.scheduled_at, 'center_name', c.name
  ) || case when s.status in ('confirmed', 'completed') then jsonb_build_object(
    'duration_min', s.duration_min, 'method', s.method, 'center_address', c.address, 'center_phone', c.phone
  ) else jsonb_build_object(
    'preferred_schedule', a.preferred_schedule, 'preferred_method', a.preferred_method, 'first_contact', counsel_private._first_contact(s)
  ) end order by s.purchase_id, s.seq), '[]'::jsonb)
  from counsel.sessions s
  left join counsel.centers c on c.id = s.center_id
  left join counsel.applications a on a.purchase_id = s.purchase_id
  where s.purchase_id = any (p_purchase_ids)
$$;
