-- 서랍 약관 관리 (11-13 건우님 결정, Works-archive 01-plan §0)
-- 서랍 이용 동의의 본문·판을 코드에서 꺼내 상담 어드민 "서랍 약관"에서 게시하게 한다. 개인정보 처리방침 전문도 같은 자리에서 관리한다.
-- - 게시한 판은 고치거나 지울 수 없다(방아쇠로 막는다). 고치려면 새 판을 게시한다
-- - 서랍 이용 동의는 게시할 때 "다시 동의받기"를 고른다(reconsent). 표기만 고친 판은 이미 동의한 고객에게 다시 묻지 않는다

create table app.terms_versions (
  id uuid primary key default gen_random_uuid(),
  doc text not null check (doc in ('owner_consent', 'privacy_policy')),
  version int not null check (version >= 1),
  title text not null,
  body text not null,
  -- 서랍 이용 동의만 쓴다. 이 판부터 다시 동의받는가 (첫 판은 언제나 true)
  reconsent boolean not null default false,
  change_note text not null,
  -- 개인정보 처리방침만 쓴다. 화면에 보이는 시행일(표시용, 게시는 누르는 즉시 적용된다)
  effective_on date,
  published_at timestamptz not null default now(),
  published_by text not null,
  unique (doc, version),
  check (doc <> 'owner_consent' or version > 1 or reconsent),
  check (doc <> 'privacy_policy' or effective_on is not null)
);
alter table app.terms_versions enable row level security;

create function app.terms_versions_immutable() returns trigger
language plpgsql as $$
begin
  raise exception 'published terms are immutable';
end;
$$;
create trigger terms_versions_no_change before update or delete on app.terms_versions
  for each row execute function app.terms_versions_immutable();

-- 고치는 중인 초안. 문서마다 하나. 게시하면 지운다
create table app.terms_drafts (
  doc text primary key check (doc in ('owner_consent', 'privacy_policy')),
  title text not null,
  body text not null,
  updated_at timestamptz not null default now(),
  updated_by text not null
);
alter table app.terms_drafts enable row level security;

-- 다음 판으로 게시한다. 같은 문서를 동시에 게시해도 판 번호가 겹치지 않게 문서별로 줄을 세운다. 게시한 판 번호를 돌려준다
create function app.terms_publish(
  p_doc text, p_title text, p_body text, p_reconsent boolean, p_change_note text, p_effective_on date, p_by text
) returns int
language plpgsql set search_path = app, public as $$
declare
  v_next int;
begin
  perform pg_advisory_xact_lock(hashtext('terms:' || p_doc));
  select coalesce(max(version), 0) + 1 into v_next from app.terms_versions where doc = p_doc;
  insert into app.terms_versions (doc, version, title, body, reconsent, change_note, effective_on, published_by)
  values (
    p_doc, v_next, p_title, p_body,
    case when p_doc = 'owner_consent' then (v_next = 1 or coalesce(p_reconsent, true)) else false end,
    p_change_note,
    case when p_doc = 'privacy_policy' then p_effective_on end,
    p_by
  );
  delete from app.terms_drafts where doc = p_doc;
  return v_next;
end;
$$;
revoke all on function app.terms_publish(text, text, text, boolean, text, date, text) from public, anon, authenticated;
grant execute on function app.terms_publish(text, text, text, boolean, text, date, text) to service_role;

-- 동의한 판: 날짜 글자('2026-11-11') → 판 번호. 지금까지 받은 동의는 모두 1판 동의다
alter table app.recipients alter column consent_version type int using (case when consent_version is null then null else 1 end);
alter table app.recipient_consents alter column version type int using 1;
alter table app.otp_challenges alter column consent_version type int using (case when consent_version is null then null else 1 end);

-- 1판: 11-11 초안 그대로 (사내 개인정보 담당 검토 전). 확정되면 어드민에서 2판으로 게시한다
select app.terms_publish(
  'owner_consent',
  '서랍 이용을 위한 개인정보 수집·이용 동의',
  $body$서랍은 구매하신 검사를 보관하고, 실시하거나 다른 분께 전달할 수 있도록 아래 정보를 처리해요.

1. 수집 항목
이름, 휴대전화번호, 서랍 비밀번호(알아볼 수 없게 바꿔 저장해요), 구매 내역(주문번호, 상품, 수량), 검사 실시·전달 기록, 접속 기록

2. 이용 목적
구매하신 검사의 보관·실시·전달, 상담 신청 연결, 본인 확인, 문의 응대

3. 보유·이용 기간
서랍 삭제를 요청하실 때까지 보관해요. 다만 법령에서 보관하도록 정한 정보는 그 기간 동안 보관해요.

동의하지 않으실 수 있어요. 이 경우 서랍을 이용하실 수 없지만, 고객센터로 연락하시면 구매하신 검사 코드를 따로 보내 드려요.$body$,
  true, '초안 (사내 개인정보 담당 검토 전)', null, '처음'
);

-- 개인정보 처리방침은 게시하지 않고 초안만 넣어 둔다 (Works-archive privacy-consent-draft-2026-11-11.md 3절 골격).
-- 게시하기 전에는 서랍 화면에 처리방침 링크가 보이지 않는다
insert into app.terms_drafts (doc, title, body, updated_by) values (
  'privacy_policy',
  '개인정보 처리방침',
  $body$## 1. 처리 목적

구매한 검사의 보관·실시·전달, 상담 신청 연결, 본인 확인, 문의 응대

## 2. 처리 항목

| 구분 | 항목 |
| --- | --- |
| 서랍 주인 | 이름, 휴대전화번호, 비밀번호(복원할 수 없는 방식), 구매 내역, 이용 기록, 접속 기록 |
| 받는 분 (전달할 때) | 이름, 휴대전화번호 |
| 상담 신청 | 신청서 내용 (민감정보는 별도 동의) |

## 3. 보유 기간

| 구분 | 보유 기간 |
| --- | --- |
| 서랍 주인 정보 | 삭제 요청 때까지 |
| 받는 분 정보 | 전달일로부터 1년 |
| 상담 신청서 | 상담 완료 후 1년 |
| 접속 기록 | 2년 |
| 법령 보관 정보 | 법령에서 정한 기간 |

## 4. 처리 위탁과 국외 이전

[확인 필요] 서버·DB 운영, 알림톡·문자 발송 대행 업체를 적어 주세요.

## 5. 제3자 제공

상담을 신청하시면 협력 상담센터에 신청서 내용을 제공해요 (신청서에서 따로 동의를 받아요).

## 6. 파기

삭제를 요청하시거나 보유 기간이 끝나면 지체 없이 파기해요.

## 7. 권리 행사

열람·정정·삭제는 서랍 설정 화면의 "서랍 삭제 요청" 또는 문의처로 요청해 주세요.$body$,
  '처음'
);
