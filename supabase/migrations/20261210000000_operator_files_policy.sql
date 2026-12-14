-- 운영기관 첨부 열람 정책: applications.user_id 대신 application_files 행으로 판정 (초안)
--
-- 배경 (docs/work-log/account-withdrawal.md "운영 점검 SQL 결과 — 적용 전")
-- - 기존 storage.objects 정책 operators_read_program_files 는 경로 첫 폴더와 applications.user_id 를 조인한다.
--   탈퇴로 user_id 가 NULL 이 되면 운영기관이 보관 중인 제출 첨부의 서명 URL을 만들지 못한다.
-- - 기존 정책은 "그 사용자가 우리 기관 공고에 지원서가 하나라도 있으면 그 사용자 폴더 전체"를 열어 준다.
--   같은 사용자가 다른 기관에 낸 첨부도 읽힌다(기관 간 노출). 이 파일이 함께 막는다.
--
-- 새 판정 (객체 하나 = application_files 행 하나)
-- - application_files.storage_path = objects.name 인 행이 있고
-- - 경로 둘째 폴더 = 그 행의 application_id (경로 규칙 {user_id}/{application_id}/{field}/{ts}_{name})
-- - 지원자 계정이 남아 있으면 경로 첫 폴더 = applications.user_id (기존과 같은 묶음 유지)
--   탈퇴로 user_id 가 NULL 이면 첫 폴더 비교는 건너뛴다 (NULL 은 제출 지원서만 가능: applications_draft_requires_user)
-- - 그 지원서의 공고가 호출자가 속한 기관의 공고
-- - 제출된 지원서(a.is_complete = true)의 첨부만 연다. 작성 중(draft, is_complete false/null) 첨부는 운영기관이 열람하지 못한다.
--   [의도된 동작 — 2026-12-14 사용자 결정] draft 첨부 열람 차단은 의도다. 아래 함수의 `and a.is_complete` 조건은
--   빠뜨리거나 실수로 넣은 것이 아니며 유지한다. 운영기관은 제출된 지원서의 첨부만 볼 수 있어야 한다.
--   (2026-12-10 작업 기록의 "draft 첨부 열람은 현행 유지" 안은 이 결정으로 대체됐다. docs/work-log/account-withdrawal.md)
--   기존 정책은 is_complete 를 보지 않아 draft 첨부도 열렸다(동작 변경). 결정 시점 운영 draft 지원서는 0건이라
--   적용 직후 화면에서 사라지는 첨부는 없다(적용 직전 docs/work-log/operator-files-policy-check.sql 의 draft 첨부 수로 재확인).
--   제출 → draft 되돌리기는 enforce_application_write 트리거(20261021000000)가 막으므로, 한 번 열린 첨부가 다시 닫히는 일은 없다.
--   이 조건을 빼면 F2 차단·탈퇴 대응(F1)은 그대로지만 운영기관이 작성 중 첨부를 보게 된다. 바꾸려면 사용자 결정이 다시 필요하다.
--
-- 함수를 security definer 로 둔 이유
-- - 정책 안 서브쿼리는 호출자 RLS를 따른다. 운영 pg_policies 조회 결과 application_files 의 운영기관 정책
--   operator_files 는 cmd=ALL, roles={public}, with_check=null 이다(운영기관이 첨부 행을 쓸 수 있음, F4).
--   20261211000000_operator_files_rows_select_only.sql 에서 SELECT to authenticated 로 축소한다.
--   이 판정이 그 정책 상태에 좌우되지 않도록 정의자 권한 + search_path 고정('')으로 호출자 RLS와 무관하게 위 조건만으로 판정한다.
-- - F4 가 열려 있는 동안(20261211 적용 전) 운영자가 storage_path 를 다른 기관 객체 경로로 바꾸거나 넣어도
--   아래 "둘째 폴더 = application_id" 비교 때문에 기관 간 열람은 되지 않는다.
-- - 함수는 auth.uid() 기준 boolean 만 돌려준다. 다른 사람 기준으로 물어볼 인자가 없다.
--
-- 적용: Supabase SQL Editor(postgres). 운영 DB 쓰기이므로 사용자 승인 후 적용. 탈퇴 플래그(ACCOUNT_WITHDRAWAL_ENABLED)를 켜기 전에 적용한다.
--       탈퇴 기능과 독립적이라 먼저 단독 적용해도 된다(기관 간 노출 F2 차단 + draft 첨부 차단).
--       user_id 는 계정 삭제(ON DELETE SET NULL) 때만 NULL 이 되므로, 탈퇴 기능을 켜기 전에는 첫 폴더 비교가 사실상 항상 적용된다.
-- 적용 전·후 확인 (읽기 전용): docs/work-log/operator-files-policy-check.sql 전체를 SQL Editor 에서 실행하고
--   파일 머리의 기대값과 비교한다. 간단히 정책만 볼 때:
--   select policyname, cmd, roles, qual from pg_policies
--   where (schemaname = 'storage' and tablename = 'objects')
--      or (schemaname = 'public' and tablename = 'application_files');
-- 재실행 안전: create or replace / if not exists / drop policy if exists.

begin;
set local lock_timeout = '5s';

-- 1) 판정 함수
create or replace function public.can_operator_read_application_object(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.application_files f
    join public.applications a on a.id = f.application_id
    join public.programs p on p.id = a.program_id
    join public.org_members m on m.org_id = p.org_id
    where f.storage_path = p_name
      -- storage_path 위조 방어 핵심, 삭제 금지: 행의 storage_path 를 다른 지원서(다른 기관) 객체 경로로 바꿔도 여기서 걸린다
      and split_part(p_name, '/', 2) = f.application_id::text
      and (a.user_id is null or split_part(p_name, '/', 1) = a.user_id::text)
      and a.is_complete
      and m.user_id = auth.uid()
  );
$$;

revoke all on function public.can_operator_read_application_object(text) from public, anon;
grant execute on function public.can_operator_read_application_object(text) to authenticated;

-- 2) storage_path 조회 인덱스 (정책은 객체마다 평가된다)
create index if not exists application_files_storage_path_idx
  on public.application_files (storage_path);

-- 3) 정책 교체 (이름 유지, 대상 role 을 public -> authenticated 로 좁힘)
drop policy if exists "operators_read_program_files" on storage.objects;
create policy "operators_read_program_files" on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'applications'
    and public.can_operator_read_application_object(name)
  );

commit;

-- ───────────────────────────────────────────────
-- 되돌리기 (필요할 때만, SQL Editor에서 실행) — 적용 전 정의(점검 결과 09_policy) 그대로 복원
-- ───────────────────────────────────────────────
-- begin;
-- set local lock_timeout = '5s';
-- drop policy if exists "operators_read_program_files" on storage.objects;
-- create policy "operators_read_program_files" on storage.objects
--   for select
--   to public
--   using (
--     (bucket_id = 'applications') and exists (
--       select 1
--       from applications a
--       join programs p on p.id = a.program_id
--       join org_members m on m.org_id = p.org_id
--       where m.user_id = auth.uid()
--         and a.user_id::text = (storage.foldername(objects.name))[1]
--     )
--   );
-- drop index if exists public.application_files_storage_path_idx;
-- drop function if exists public.can_operator_read_application_object(text);
-- commit;
