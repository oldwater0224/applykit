-- 운영기관 첨부 열람 정책 마이그레이션 적용 전·후 점검 (읽기 전용)
--   대상: supabase/migrations/20261210000000_operator_files_policy.sql   (storage.objects 정책 + 판정 함수 + 인덱스)
--         supabase/migrations/20261211000000_operator_files_rows_select_only.sql (application_files operator_files SELECT 전용)
-- ------------------------------------------------------------------------------------------
-- - 읽기 전용: SELECT 와 카탈로그 조회만 있다. 쓰기·DDL·DO 블록 없음.
--   (10 섹션만 query_to_xml 로 동적 SELECT 를 돌린다. 테이블이 없을 때 쿼리 전체가 실패하지 않게 하려는 것이고,
--    실행되는 문장은 schema_migrations 에 대한 SELECT 하나뿐이다)
-- - 개인정보 출력 없음: 정책·함수 정의, 플래그, 건수만 나온다 (id, 이메일, 파일 경로 출력 안 함).
-- - 실행: Supabase SQL Editor(postgres)에 이 파일 전체를 붙여넣고 한 번 실행한다. psql 에서도 그대로 된다.
--   SQL Editor 는 마지막 결과 집합만 보여 주므로 하나의 UNION ALL 쿼리로 묶었다. 결과 열: section, item, detail
-- - 적용 전에 한 번, 두 마이그레이션 적용 직후 한 번 실행하고 결과를 docs/work-log/account-withdrawal.md 에 기록한다.
--
-- 표기: "전" = 적용 전 기대값, "후" = 20261210·20261211 둘 다 적용한 뒤 기대값.
--       한쪽만 적용한 상태는 01_state 로 구분한다.
--
-- 01_state  적용 여부 판별
--   fn_exists             전 false / 후 true    판정 함수 public.can_operator_read_application_object(text)
--   idx_exists            전 false / 후 true    application_files_storage_path_idx
--   storage_policy_uses_fn 전 false / 후 true   operators_read_program_files 의 USING 이 판정 함수를 부름
--   operator_files_cmd    전 ALL   / 후 SELECT  (20261211 적용 여부)
--   fn 만 true 이고 storage_policy_uses_fn 이 false 면 20261210 이 일부만 실행된 상태(단일 트랜잭션이라 정상 경로로는 생기지 않음).
--
-- 02_policy_storage  storage.objects 정책 전체
--   전: operators_read_program_files [SELECT] roles=public
--         using = bucket_id='applications' AND exists(applications a join programs join org_members
--                 where m.user_id = auth.uid() and a.user_id::text = (storage.foldername(objects.name))[1])
--       users_delete_own / users_read_own / users_upload_own (auth.uid()::text = foldername[1])
--       (account-withdrawal.md "운영 점검 SQL 결과" 09_policy 와 같아야 한다. 다르면 되돌리기 SQL 도 다시 맞춰야 함)
--   후: operators_read_program_files [SELECT] roles=authenticated
--         using = ((bucket_id = 'applications'::text) AND [public.]can_operator_read_application_object(name))  check=-
--       users_* 3개는 전과 글자 하나까지 같다.
--
-- 03_policy_files  public.application_files 정책 전체
--   전: operator_files [ALL] roles=public using=(application_id IN (select a.id from applications a join programs p ... m.user_id = auth.uid())) check=-
--       지원자 정책 SELECT / INSERT / DELETE (roles=authenticated, 본인 applications). UPDATE 정책 없음.
--   후: operator_files [SELECT] roles=authenticated, using 은 전과 같은 식, check=-
--       지원자 정책 3개는 전과 같다. 정책 총 4개.
-- 03_files_write_by_org  application_files 에서 SELECT 가 아닌 정책 중 org_members 조건을 쓰는 것의 수 (F4)
--   전: 1 (operator_files) / 후: 0
--
-- 04_function  판정 함수와 관련 함수
--   can_operator_read_application_object
--     전: 'missing' 한 행
--     후: owner=postgres secdef=true volatile=s(stable) lang=sql config={search_path=""}
--         is_complete_guard=true   ← draft 첨부 열람 차단 조건(2026-12-14 사용자 결정으로 유지). false 면 다른 정의가 들어간 것
--         path_guard=true          ← 둘째 폴더 = application_id 비교(위조 방어). false 면 적용 중단·보고
--         exec: anon=false authenticated=true public=false
--         owner_bypassrls / owner_superuser 는 기록만 (05_rls 와 함께 판단)
--   storage.foldername          전·후 exists=true (되돌리기 SQL 이 사용)
--   enforce_application_write / enforce_application_file_write  전·후 exists=true, 변화 없음 (트리거 함수)
--   assert_program_accepting_applications  전·후 exists=true, secdef=false (security invoker)
--
-- 05_rls  판정 함수가 읽는 4개 테이블의 RLS 상태 (전·후 같아야 함)
--   public.application_files / applications / programs / org_members
--   rls=true force=false owner=postgres 가 기대값.
--   security definer 함수가 호출자 RLS 와 무관하게 판정하려면 다음 중 하나가 성립해야 한다.
--     (a) 함수 owner 가 bypassrls 또는 superuser  (04 의 owner_bypassrls/owner_superuser)
--     (b) 함수 owner = 테이블 owner 이고 force=false
--   둘 다 아니면 함수 안 조회가 RLS 에 걸려 운영자가 첨부를 못 받는다(안전 쪽 실패지만 F1 미해소). 적용 후 실제 다운로드로 확인.
--
-- 06_index  application_files_storage_path_idx 정의
--   전: 0행 (count=0) / 후: btree (storage_path) 1행
--
-- 07_path  첨부 행(application_files)의 경로 규칙 점검. 경로 규칙 {user_id}/{application_id}/{field}/{ts}_{name}
--   detail 은 'draft=X submitted=Y' (지원서 is_complete 기준). 전·후 같은 값이 나와야 한다(데이터는 안 바뀜).
--   rows_total            첨부 행 수
--   storage_path_null     기대 0
--   bad_format            uuid/uuid/... 형식이 아닌 행. 기대 0
--   second_folder_mismatch 둘째 폴더 ≠ application_id. 기대 0. submitted 가 0 이 아니면 그 첨부는 적용 후 운영기관이 못 연다
--   first_folder_mismatch  user_id 가 있는데 첫 폴더 ≠ applications.user_id. 기대 0. 위와 같은 의미
--   user_null             탈퇴 지원서의 첨부(첫 폴더 비교 생략 대상). 기록만. draft 는 0 이어야 함(CHECK)
--   duplicate_path        같은 storage_path 를 가진 행이 2개 이상인 경로 수. 기대 0
--   row_without_object    storage.objects(bucket applications)에 객체가 없는 행. 기대 0 (있으면 다운로드 실패, 정책과 무관)
--   operator_readable_after 함수 조건 중 기관 멤버 조건을 뺀 나머지를 만족하는 행 = 적용 후 운영기관이 열 수 있는 첨부
--                         기대: draft=0 submitted=(rows_total 의 submitted 와 같음)
--                         submitted 가 rows_total 보다 작으면 위 mismatch 행 때문. 적용 전 원인 확인
-- 07_objects  bucket applications 의 storage 객체
--   objects_total          객체 수
--   object_without_row     첨부 행이 없는 객체 수(업로드 후 행 insert 실패 잔여물 등). 적용 후 운영기관은 못 연다
--                          (지원자 본인은 users_read_own 으로 계속 열 수 있음). 기록만, 0 이 이상적
--   cross_org_exposed      F2 실제 노출 규모: 같은 사용자가 다른 기관 공고에도 지원해서, 기존 정책으로는
--                          이 객체의 기관이 아닌 다른 기관 운영자도 읽을 수 있는 객체 수. 전·후 같은 값(데이터 기준 계산).
--                          후에는 이 수와 상관없이 노출이 없어진다(정책이 객체의 지원서 기관만 본다)
--
-- 08_counts  지원서·첨부 현황
--   applications  'draft=… submitted=… user_null=… total=…'  (2026-12-13 기록: draft=0 submitted=2 user_null=0 total=2)
--   attachments   'draft=… submitted=…'  ← draft 가 0 보다 크면 적용 즉시 운영기관 화면에서 그 첨부가 열리지 않는다
--                 (2026-12-14 결정상 의도된 동작이지만 적용 기록에 수를 남긴다)
--
-- 10_schema_migrations  supabase_migrations.schema_migrations (있을 때만)
--   exists   true/false. false 면 나머지 항목은 나오지 않는다 (to_regclass 로 확인해 쿼리 전체는 실패하지 않음)
--   count / versions / has_20261210 / has_20261211
--   이 프로젝트는 SQL Editor 로 적용해 왔으므로 2026121x 버전은 전·후 모두 false 인 것이 보통이다.
--   적용 판별은 01_state(실제 객체) 기준으로 한다.
-- ------------------------------------------------------------------------------------------

with
fn as (
  select p.oid, p.proname, p.proowner, p.prosecdef, p.provolatile, p.proconfig, p.prosrc,
         l.lanname, r.rolname as owner, r.rolbypassrls, r.rolsuper
  from pg_proc p
  join pg_language l on l.oid = p.prolang
  join pg_roles r on r.oid = p.proowner
  where p.oid = to_regprocedure('public.can_operator_read_application_object(text)')
),
storage_pol as (
  select policyname, cmd, roles, qual, with_check
  from pg_policies
  where schemaname = 'storage' and tablename = 'objects'
),
files_pol as (
  select policyname, cmd, roles, qual, with_check
  from pg_policies
  where schemaname = 'public' and tablename = 'application_files'
),
files_base as (
  select f.application_id,
         f.storage_path,
         a.user_id,
         coalesce(a.is_complete, false) as submitted,
         f.storage_path ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/.+'
           as format_ok,
         split_part(f.storage_path, '/', 2) = f.application_id::text as second_ok,
         (a.user_id is null or split_part(f.storage_path, '/', 1) = a.user_id::text) as first_ok,
         exists (select 1 from storage.objects o
                  where o.bucket_id = 'applications' and o.name = f.storage_path) as has_object
  from public.application_files f
  join public.applications a on a.id = f.application_id
),
files as (
  -- 판정 함수 조건에서 기관 멤버 조건만 뺀 것 (= 적용 후 해당 기관 운영자가 열 수 있는 첨부)
  select fb.*, (fb.submitted and coalesce(fb.second_ok, false) and coalesce(fb.first_ok, false)) as readable_after
  from files_base fb
),
objs as (
  select o.name
  from storage.objects o
  where o.bucket_id = 'applications'
),
mig as (
  -- 테이블이 없으면 'select null' 을 실행한다. 있으면 version 을 쉼표로 이은 한 줄
  select (xpath('/row/v/text()',
            query_to_xml(
              case when to_regclass('supabase_migrations.schema_migrations') is not null
                   then $q$select string_agg(version::text, ',' order by version::text) as v
                           from supabase_migrations.schema_migrations$q$
                   else $q$select null::text as v$q$
              end, false, true, '')))[1]::text as versions
)
select section, item, detail from (

  -- 01. 적용 여부 판별
  select '01_state'::text as section, 'fn_exists'::text as item,
         (to_regprocedure('public.can_operator_read_application_object(text)') is not null)::text as detail
  union all
  select '01_state', 'idx_exists',
         (to_regclass('public.application_files_storage_path_idx') is not null)::text
  union all
  select '01_state', 'storage_policy_uses_fn',
         (exists (select 1 from storage_pol
                   where policyname = 'operators_read_program_files'
                     and qual ilike '%can_operator_read_application_object%'))::text
  union all
  select '01_state', 'operator_files_cmd',
         coalesce((select string_agg(cmd, ',') from files_pol where policyname = 'operator_files'), '(missing)')

  union all
  -- 02. storage.objects 정책
  select '02_policy_storage', policyname::text,
         ('[' || cmd || '] roles=' || array_to_string(roles, ',')
          || ' using=' || coalesce(qual, '-') || ' check=' || coalesce(with_check, '-'))::text
  from storage_pol

  union all
  -- 03. application_files 정책
  select '03_policy_files', policyname::text,
         ('[' || cmd || '] roles=' || array_to_string(roles, ',')
          || ' using=' || coalesce(qual, '-') || ' check=' || coalesce(with_check, '-'))::text
  from files_pol
  union all
  select '03_files_write_by_org', 'count',
         count(*)::text
  from files_pol
  where cmd <> 'SELECT'
    and (coalesce(qual, '') ilike '%org_members%' or coalesce(with_check, '') ilike '%org_members%')

  union all
  -- 04. 판정 함수
  select '04_function', 'can_operator_read_application_object', 'missing'
  where not exists (select 1 from fn)
  union all
  select '04_function', 'can_operator_read_application_object',
         ('owner=' || owner
          || ' secdef=' || prosecdef
          || ' volatile=' || provolatile::text
          || ' lang=' || lanname
          || ' config=' || coalesce(array_to_string(proconfig, ';'), '-')
          || ' is_complete_guard=' || (prosrc ilike '%a.is_complete%')
          || ' path_guard=' || (prosrc ilike '%split_part(p_name, ''/'', 2) = f.application_id::text%')
          || ' owner_bypassrls=' || rolbypassrls
          || ' owner_superuser=' || rolsuper)::text
  from fn
  union all
  select '04_function', 'can_operator_read_application_object exec',
         ('anon=' || has_function_privilege('anon', oid, 'EXECUTE')
          || ' authenticated=' || has_function_privilege('authenticated', oid, 'EXECUTE')
          || ' public=' || has_function_privilege('public', oid, 'EXECUTE'))::text
  from fn
  union all
  -- 관련 함수 (존재·소유자·security definer)
  select '04_function', (x.nsp || '.' || x.fname)::text,
         coalesce((select 'exists=true owner=' || pg_get_userbyid(p.proowner) || ' secdef=' || p.prosecdef
                   from pg_proc p
                   where p.pronamespace = n.oid and p.proname = x.fname
                   order by p.oid limit 1),
                  'exists=false')
  from (values ('storage', 'foldername'),
               ('public', 'enforce_application_write'),
               ('public', 'enforce_application_file_write'),
               ('public', 'assert_program_accepting_applications')) as x(nsp, fname)
  left join pg_namespace n on n.nspname = x.nsp

  union all
  -- 05. 판정 함수가 읽는 테이블의 RLS 상태
  select '05_rls', c.oid::regclass::text,
         ('rls=' || c.relrowsecurity || ' force=' || c.relforcerowsecurity
          || ' owner=' || pg_get_userbyid(c.relowner))::text
  from pg_class c
  where c.oid in (to_regclass('public.application_files'), to_regclass('public.applications'),
                  to_regclass('public.programs'), to_regclass('public.org_members'))

  union all
  -- 06. storage_path 인덱스
  select '06_index', indexname::text, indexdef::text
  from pg_indexes
  where schemaname = 'public' and tablename = 'application_files'
    and indexname = 'application_files_storage_path_idx'
  union all
  select '06_index', '_count', count(*)::text
  from pg_indexes
  where schemaname = 'public' and tablename = 'application_files'
    and indexname = 'application_files_storage_path_idx'

  union all
  -- 07. 경로 규칙 점검 (건수만)
  select '07_path', 'rows_total',
         ('draft=' || count(*) filter (where not submitted)
          || ' submitted=' || count(*) filter (where submitted))::text
  from files
  union all
  select '07_path', 'storage_path_null',
         ('draft=' || count(*) filter (where not submitted and storage_path is null)
          || ' submitted=' || count(*) filter (where submitted and storage_path is null))::text
  from files
  union all
  select '07_path', 'bad_format',
         ('draft=' || count(*) filter (where not submitted and not coalesce(format_ok, false))
          || ' submitted=' || count(*) filter (where submitted and not coalesce(format_ok, false)))::text
  from files
  union all
  select '07_path', 'second_folder_mismatch',
         ('draft=' || count(*) filter (where not submitted and not coalesce(second_ok, false))
          || ' submitted=' || count(*) filter (where submitted and not coalesce(second_ok, false)))::text
  from files
  union all
  select '07_path', 'first_folder_mismatch',
         ('draft=' || count(*) filter (where not submitted and not coalesce(first_ok, false))
          || ' submitted=' || count(*) filter (where submitted and not coalesce(first_ok, false)))::text
  from files
  union all
  select '07_path', 'user_null',
         ('draft=' || count(*) filter (where not submitted and user_id is null)
          || ' submitted=' || count(*) filter (where submitted and user_id is null))::text
  from files
  union all
  select '07_path', 'duplicate_path',
         (select count(*) from (
            select storage_path from public.application_files
            where storage_path is not null
            group by storage_path having count(*) > 1) d)::text
  union all
  select '07_path', 'row_without_object',
         ('draft=' || count(*) filter (where not submitted and not has_object)
          || ' submitted=' || count(*) filter (where submitted and not has_object))::text
  from files
  union all
  select '07_path', 'operator_readable_after',
         ('draft=' || count(*) filter (where not submitted and readable_after)
          || ' submitted=' || count(*) filter (where submitted and readable_after))::text
  from files

  union all
  -- 07. storage 객체 쪽
  select '07_objects', 'objects_total', count(*)::text from objs
  union all
  select '07_objects', 'object_without_row',
         count(*)::text
  from objs o
  where not exists (select 1 from public.application_files f where f.storage_path = o.name)
  union all
  select '07_objects', 'cross_org_exposed',
         count(*)::text
  from objs o
  where exists (
    select 1
    from public.application_files f
    join public.applications a on a.id = f.application_id
    join public.programs p on p.id = a.program_id
    -- 같은 사용자(경로 첫 폴더)의 다른 지원서가 다른 기관 공고에 있다
    join public.applications a2 on a2.user_id::text = split_part(o.name, '/', 1) and a2.id <> a.id
    join public.programs p2 on p2.id = a2.program_id
    where f.storage_path = o.name
      and p2.org_id is distinct from p.org_id
  )

  union all
  -- 08. 지원서·첨부 현황
  select '08_counts', 'applications',
         ('draft=' || count(*) filter (where not coalesce(is_complete, false))
          || ' submitted=' || count(*) filter (where is_complete)
          || ' user_null=' || count(*) filter (where user_id is null)
          || ' total=' || count(*))::text
  from public.applications
  union all
  select '08_counts', 'attachments',
         ('draft=' || count(*) filter (where not submitted)
          || ' submitted=' || count(*) filter (where submitted))::text
  from files

  union all
  -- 10. supabase_migrations.schema_migrations (없어도 실패하지 않음)
  select '10_schema_migrations', 'exists',
         (to_regclass('supabase_migrations.schema_migrations') is not null)::text
  union all
  select '10_schema_migrations', 'count',
         coalesce(array_length(string_to_array(versions, ','), 1), 0)::text
  from mig
  where to_regclass('supabase_migrations.schema_migrations') is not null
  union all
  select '10_schema_migrations', 'versions', coalesce(versions, '(empty)')
  from mig
  where to_regclass('supabase_migrations.schema_migrations') is not null
  union all
  select '10_schema_migrations', 'has_20261210',
         ('20261210000000' = any (string_to_array(coalesce(versions, ''), ',')))::text
  from mig
  where to_regclass('supabase_migrations.schema_migrations') is not null
  union all
  select '10_schema_migrations', 'has_20261211',
         ('20261211000000' = any (string_to_array(coalesce(versions, ''), ',')))::text
  from mig
  where to_regclass('supabase_migrations.schema_migrations') is not null
) q
order by section, item, detail;
