-- 운영기관 application_files 정책을 SELECT 전용으로 좁힘 (초안, F4)
--
-- 배경 (운영 pg_policies 조회 결과 F3)
-- - operator_files: cmd=ALL, roles={public}, with_check=null.
--   ALL 정책에서 WITH CHECK 가 없으면 USING 식이 WITH CHECK 로도 쓰인다.
--   그래서 운영기관 멤버가 자기 기관 공고 지원서의 첨부 행을 INSERT/UPDATE/DELETE 할 수 있다.
-- - enforce_application_file_write 트리거(20261021000000)는 지원서 소유자가 아니면 판단하지 않고 RLS에 맡긴다.
--   즉 운영자 쓰기는 제출 여부·마감과 무관하게 통과한다.
-- - 앱 코드에 운영자 세션으로 application_files 를 쓰는 경로는 없다.
--   쓰기는 지원자 세션(uploadApplicationFile, deleteApplicationFile)과 service role(withdrawAccount)뿐이다.
--   운영자는 목록(getApplicationFiles)·서명 URL(getFileSignedUrl)에서 SELECT 만 쓴다.
--
-- 변경
-- - operator_files 를 for select, to authenticated 로 다시 만든다. USING 식은 기존과 같다.
-- - 지원자 정책 3개(SELECT/INSERT/DELETE, authenticated)는 건드리지 않는다.
-- - UPDATE 정책은 이 변경 뒤 하나도 없다. 앱에 UPDATE 경로가 없으므로 영향 없음.
-- - 탈퇴(user_id NULL) 지원서의 첨부도 기존처럼 program_id -> org 기준으로 운영자가 계속 SELECT 한다.
--
-- 적용: Supabase SQL Editor(postgres). 운영 DB 쓰기이므로 사용자 승인 후 적용.
--       20261210000000_operator_files_policy.sql 과 순서 무관(서로 다른 테이블의 정책). 같이 적용해도 된다.
-- 재실행 안전: drop policy if exists + create policy.
-- 적용 전·후 종합 점검: docs/work-log/operator-files-policy-check.sql (03_policy_files, 03_files_write_by_org, 01_state)
--
-- 적용 전 확인 (읽기 전용): operator_files 가 cmd=ALL, roles={public}, with_check=null 인지 본다
--   select policyname, cmd, roles, qual, with_check
--   from pg_policies
--   where schemaname = 'public' and tablename = 'application_files'
--   order by policyname;
--
-- 적용 후 확인 (읽기 전용): operator_files 가 cmd=SELECT, roles={authenticated}, with_check=null,
-- qual 은 적용 전과 같은 식. 나머지 3개 정책은 변화 없음. cmd 가 ALL/INSERT/UPDATE/DELETE 인
-- 정책 중 운영기관(org_members) 조건을 쓰는 것이 없어야 한다:
--   select policyname, cmd, roles
--   from pg_policies
--   where schemaname = 'public' and tablename = 'application_files'
--     and cmd <> 'SELECT'
--     and (coalesce(qual, '') ilike '%org_members%' or coalesce(with_check, '') ilike '%org_members%');
--   -- 결과 0행이어야 한다

begin;
set local lock_timeout = '5s';

drop policy if exists "operator_files" on public.application_files;
create policy "operator_files" on public.application_files
  for select
  to authenticated
  using (
    application_id in (
      select a.id
      from public.applications a
      join public.programs p on p.id = a.program_id
      join public.org_members m on m.org_id = p.org_id
      where m.user_id = auth.uid()
    )
  );

commit;

-- ───────────────────────────────────────────────
-- 되돌리기 (필요할 때만, SQL Editor에서 실행) — 적용 전 정의(F3 조회 결과) 그대로 복원
-- 주의: 복원하면 운영기관 쓰기 권한(F4)도 되살아난다.
-- ───────────────────────────────────────────────
-- begin;
-- set local lock_timeout = '5s';
-- drop policy if exists "operator_files" on public.application_files;
-- create policy "operator_files" on public.application_files
--   for all
--   to public
--   using (
--     application_id in (
--       select a.id
--       from applications a
--       join programs p on p.id = a.program_id
--       join org_members m on m.org_id = p.org_id
--       where m.user_id = auth.uid()
--     )
--   );
-- commit;
