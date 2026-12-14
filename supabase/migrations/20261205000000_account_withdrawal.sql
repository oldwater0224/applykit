-- 회원 탈퇴 (docs/기능명세서-회원탈퇴.md 4절)
--
-- !! 적용 전 부록 A 확인 필수 !!
-- - 명세 부록 A의 SELECT를 Supabase SQL Editor에서 먼저 실행해 현재 FK·정책을 work-log에 기록한다.
-- - storage.objects.owner FK가 있으면 처리 추가: 1_fk_auth_users 결과에 storage.objects.owner(NO ACTION)가
--   있으면 이 파일에 그 FK 처리(SET NULL로 교체 등)를 추가한 뒤 적용한다. 남겨 두면 첨부를 올린 사용자의
--   auth.admin.deleteUser 가 "Database error deleting user"로 실패한다.
-- - applications를 참조하는 자식 FK(application_files, notifications, review_assignments, review_scores)가
--   NO ACTION이면 앱의 삭제 순서를 그에 맞춘다.
-- - 운영 DB 쓰기다. 사용자 승인 후 적용한다(결정 D1). 기능 플래그(ACCOUNT_WITHDRAWAL_ENABLED)를 켜기 전에 적용한다.

-- 회원 탈퇴: 제출 지원서는 탈퇴 후에도 보관(계정 연결만 끊음), 작성 중 지원서는 작성자 필수, 탈퇴 처리 건수 로그
-- 적용: Supabase SQL Editor(postgres). 기능 배포 전에 적용한다.
begin;
-- 락 대기 상한: ACCESS EXCLUSIVE(applications)·SHARE ROW EXCLUSIVE(auth.users) 대기 중 로그인까지 막히는 것 방지. 타임아웃 시 전체 롤백되므로 한가할 때 재실행
set local lock_timeout = '5s';

-- 1) applications.user_id -> auth.users ON DELETE SET NULL (기존 FK가 있으면 이름과 관계없이 교체)
do $$
declare r record;
begin
  for r in
    select c.conname from pg_constraint c
    where c.conrelid = 'public.applications'::regclass and c.contype = 'f'
      and c.conkey = array[(select attnum from pg_attribute
                            where attrelid = 'public.applications'::regclass and attname = 'user_id')]
  loop
    execute format('alter table public.applications drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.applications alter column user_id drop not null;  -- 운영은 이미 nullable, 방어용
alter table public.applications
  add constraint applications_user_id_fkey
  foreign key (user_id) references auth.users (id) on delete set null;

-- 2) 계정 연결이 없는 행은 제출 지원서만 허용 (draft가 남아 있으면 deleteUser가 실패하도록 하는 안전장치)
alter table public.applications drop constraint if exists applications_draft_requires_user;
alter table public.applications
  add constraint applications_draft_requires_user
  check (user_id is not null or coalesce(is_complete, false));

-- 3) 탈퇴 처리 로그 (개인정보 없음, service role만 접근)
create table if not exists public.account_withdrawal_logs (
  id uuid primary key default gen_random_uuid(),
  withdrawn_at timestamptz not null default now(),
  drafts_deleted int not null default 0 check (drafts_deleted >= 0),
  files_deleted int not null default 0 check (files_deleted >= 0),
  submitted_retained int not null default 0 check (submitted_retained >= 0),
  reason_code text check (reason_code in
    ('no_programs', 'done_applying', 'inconvenient', 'privacy', 'other_account', 'other'))
);
alter table public.account_withdrawal_logs enable row level security;
revoke all on public.account_withdrawal_logs from anon, authenticated;

commit;

-- 되돌리기
-- begin;
-- drop table if exists public.account_withdrawal_logs;
-- alter table public.applications drop constraint if exists applications_draft_requires_user;
-- alter table public.applications drop constraint if exists applications_user_id_fkey;
-- -- 원래 FK는 적용 전 부록 A 결과대로 다시 만든다
-- commit;
