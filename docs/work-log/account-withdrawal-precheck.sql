-- 회원 탈퇴 마이그레이션(supabase/migrations/20261205000000_account_withdrawal.sql) 적용 전 점검
-- ------------------------------------------------------------------------------------------
-- - 읽기 전용: SELECT와 카탈로그 조회만 있다. 쓰기·DDL 없음.
-- - 개인정보 출력 없음: 제약·트리거·정책 정의와 건수만 나온다 (id, 이메일, 경로 출력 안 함).
-- - 실행: Supabase 대시보드 SQL Editor에 이 파일 전체를 붙여넣고 한 번 실행한다.
--   SQL Editor는 마지막 결과 집합만 보여 주므로 하나의 UNION ALL 쿼리로 묶었다.
-- - 같은 쿼리를 적용 후에 다시 실행해 "적용 후 기대값"과 비교한다.
-- - 결과 전체를 docs/work-log/account-withdrawal.md 에 기록한다 (되돌리기 SQL의 원래 FK 복원 근거).
--
-- 섹션별 기대값 (적용 전 / 적용 후)과 다를 때의 의미
--
-- 01_app_user_fk  applications.user_id 에 걸린 FK 정의
--   적용 전 기대: 0행 또는 1행. 1행이면 이름·참조 대상·on delete 를 기록한다.
--     - '-> auth.users on delete SET NULL' 이면 1)단계는 사실상 같은 FK를 다시 만드는 것.
--     - CASCADE  : 지금 탈퇴(계정 삭제)하면 제출 지원서가 같이 사라진다. 반드시 적용 후 기능을 켠다.
--     - NO ACTION/RESTRICT : 지원서가 있는 사용자의 deleteUser 가 실패한다. 적용 필요.
--     - 참조 대상이 auth.users 가 아님(public.profiles 등) : 마이그레이션 1)단계는 참조 대상과
--       상관없이 user_id 단일 컬럼 FK를 모두 지우고 auth.users 로 다시 만든다. 그 FK에 기대는
--       조인(PostgREST 임베드 등)이 있으면 깨질 수 있으므로 적용을 멈추고 메인/사용자 판단.
--     - 2행 이상 : 중복 FK. 1)단계가 모두 지우므로 동작은 되지만 이름을 전부 기록해 둔다.
--     - 복합 FK (pg_get_constraintdef 가 'FOREIGN KEY (user_id, ...)' 처럼 컬럼이 2개 이상) : 1)단계는
--       user_id 단일 컬럼 FK만 지우므로 이 FK는 남는다. 적용 후에도 01 이 2행 이상이 되고 그 FK의
--       on delete 가 그대로 동작하므로 적용을 멈추고 메인/사용자 판단.
--   적용 후 기대: 정확히 1행 'applications_user_id_fkey -> auth.users on delete SET NULL validated=true'
--
-- 02_app_user_col  applications.user_id / is_complete 컬럼
--   기대: user_id uuid nullable=YES (명세 2절). NO 이면 마이그레이션이 drop not null 하므로 문제는 없으나
--         명세 현황과 다르므로 기록.
--
-- 03_orphan_user_id  auth.users 에 없는 user_id 를 가진 지원서 수
--   기대: 0.  0이 아니면 1)단계의 FK 추가가 기존 행 검증에서 실패하고 트랜잭션 전체가 롤백된다.
--         적용 전에 그 행들을 어떻게 할지(보존이면 user_id null + 제출 여부 확인) 따로 결정해야 한다.
--
-- 04_check_violation  CHECK applications_draft_requires_user 위반 예정 행 수
--   (user_id is null 이고 is_complete 가 true 가 아닌 행)
--   기대: 0.  0이 아니면 2)단계 CHECK 추가가 실패하고 트랜잭션 전체가 롤백된다.
--         03 고아 행 중 draft 가 있다면 FK SET NULL 로 바꾼 뒤에도 같은 문제가 된다.
-- 04_counts  지원서 건수 (draft / 제출 / user_null) - 명세 2절 현황(제출 2, null 0)과 비교용
--
-- 05_storage_fk  storage.objects 의 FK 전체
--   기대: auth.users 를 가리키는 행이 없다 (현재 Supabase Storage 는 owner FK 를 두지 않는다).
--         'owner -> auth.users' 행이 있고 NO ACTION/RESTRICT 면, 첨부를 올린 적 있는 사용자의
--         deleteUser 가 "Database error deleting user" 로 실패한다 (명세 R2).
--         이 경우 마이그레이션에 그 FK 처리(SET NULL 로 교체 등)를 추가한 뒤 적용해야 한다.
-- 05_storage_col  storage.objects 의 owner / owner_id 컬럼 타입 (owner_id 는 text, FK 없음이 정상)
--
-- 06_fk_auth_users  auth 스키마 밖에서 auth.users 를 참조하는 모든 FK
--   기대: user_consents.user_id CASCADE, review_results.reviewer_id SET NULL,
--         applications.user_id (01 과 같은 값). org_members / organizations 등은 기록만.
--         NO ACTION/RESTRICT 인 행이 있으면 그 테이블에 행이 있는 사용자는 deleteUser 가 실패한다.
--         (운영기관 구성원은 앱이 먼저 차단하므로 org_members 는 영향 없음)
--
-- 07_fk_applications  public.applications 를 참조하는 자식 FK
--   (application_files, review_results, 그리고 있다면 notifications, review_assignments, review_scores 등)
--   기대: CASCADE. 앱은 draft 첨부 행을 먼저 지우고 draft 지원서를 지운다.
--         NO ACTION/RESTRICT 인 자식 테이블에 draft 를 가리키는 행이 생길 수 있으면 draft 삭제가 실패한다
--         (안전 쪽 실패 - 계정은 삭제되지 않음). 이름이 명세에 없는 테이블이 나오면 기록하고 보고.
--
-- 08_trigger  auth.users / public.applications 의 사용자 정의 트리거
--   기대: applications 에 마감 확인 트리거(20261021000000)가 있고, FK 동작·service_role 은 통과시킨다.
--         auth.users 에 삭제 시 동작하는 트리거가 있으면 정의를 기록하고 보고.
--
-- 09_policy  applications / storage.objects RLS 정책
--   기대: 운영기관 열람 정책이 program·org 기준 (user_id null 이 되어도 운영기관은 계속 볼 수 있음).
--
-- 10_logs_table  account_withdrawal_logs 존재 여부와 상태
--   적용 전 기대: 'exists=false' 한 행만.
--   적용 후 기대: exists=true, rls=true, anon/authenticated 권한 모두 false, service_role insert=true,
--                 reason_code CHECK 에 6개 값.
--                 (service_role insert=true 는 Supabase public 스키마 기본 권한(default privileges)에서 온다.
--                  false 면 앱의 로그 insert 가 실패한다 - 탈퇴 자체는 성공하지만 로그가 남지 않음)
--                 (PostgreSQL 18 이상이면 10_logs_constraint 에 '..._not_null' 행도 나온다. 정상)
--   적용 전인데 exists=true 면 누군가 일부를 먼저 만들었다는 뜻. create table if not exists 는
--   기존 정의를 고치지 않으므로 10_logs_constraint 의 정의가 마이그레이션과 같은지 확인.
--
-- 11_state  마이그레이션 적용 여부 판별 (3개 표시)
--   fk_set_null   : applications_user_id_fkey 가 auth.users 를 SET NULL 로 참조
--   check_exists  : applications_draft_requires_user 존재
--   logs_table    : account_withdrawal_logs 존재
--   적용 전 기대: fk_set_null 은 01 결과에 따라 true/false, check_exists=false, logs_table=false
--   적용 후 기대: 셋 다 true
--   check_exists 와 logs_table 이 서로 다르면 단일 트랜잭션 밖에서 일부만 수동 실행된 상태.
--   (참고) 이 프로젝트는 SQL Editor 로 적용해 왔으므로 supabase_migrations.schema_migrations 에는
--   기록이 없는 것이 보통이다. 그래서 판별은 실제 객체 존재로 한다.
-- ------------------------------------------------------------------------------------------

with fk as (
  select c.oid, c.conname, c.conrelid, c.confrelid, c.confdeltype, c.convalidated, c.conkey,
         case c.confdeltype when 'a' then 'NO ACTION' when 'r' then 'RESTRICT'
                            when 'c' then 'CASCADE'   when 'n' then 'SET NULL'
                            when 'd' then 'SET DEFAULT' end as on_delete
  from pg_constraint c
  where c.contype = 'f'
),
fk_cols as (
  select fk.*, a.attname
  from fk
  join lateral unnest(fk.conkey) as k(attnum) on true
  join pg_attribute a on a.attrelid = fk.conrelid and a.attnum = k.attnum
),
logs as (
  select c.oid, c.relrowsecurity
  from pg_class c
  where c.oid = to_regclass('public.account_withdrawal_logs')
)
select section, item, detail from (

  -- 01. applications.user_id FK 정의 (user_id 가 포함된 모든 FK)
  select '01_app_user_fk'::text as section,
         conname::text as item,
         ('-> ' || confrelid::regclass::text || ' on delete ' || on_delete
          || ' validated=' || convalidated || ' | ' || pg_get_constraintdef(oid))::text as detail
  from fk_cols
  where conrelid = 'public.applications'::regclass and attname = 'user_id'
  union all
  select '01_app_user_fk', '_count', count(*)::text
  from fk_cols
  where conrelid = 'public.applications'::regclass and attname = 'user_id'

  union all
  -- 02. applications 컬럼 상태
  select '02_app_user_col', column_name::text,
         (data_type || ' nullable=' || is_nullable || ' default=' || coalesce(column_default, '-'))::text
  from information_schema.columns
  where table_schema = 'public' and table_name = 'applications'
    and column_name in ('user_id', 'is_complete')

  union all
  -- 03. 고아 user_id (FK 추가 시 검증 실패 원인)
  select '03_orphan_user_id', 'count',
         (select count(*) from public.applications a
           where a.user_id is not null
             and not exists (select 1 from auth.users u where u.id = a.user_id))::text

  union all
  -- 04. CHECK applications_draft_requires_user 위반 예정 행
  select '04_check_violation', 'count',
         (select count(*) from public.applications
           where not (user_id is not null or coalesce(is_complete, false)))::text
  union all
  select '04_counts', 'applications',
         ('draft=' || count(*) filter (where not coalesce(is_complete, false))
          || ' submitted=' || count(*) filter (where is_complete)
          || ' user_null=' || count(*) filter (where user_id is null)
          || ' total=' || count(*))::text
  from public.applications

  union all
  -- 05. storage.objects FK 와 owner 컬럼
  select '05_storage_fk', (attname || ' (' || conname || ')')::text,
         ('-> ' || confrelid::regclass::text || ' on delete ' || on_delete)::text
  from fk_cols
  where conrelid = 'storage.objects'::regclass
  union all
  select '05_storage_fk', '_count_to_auth_users', count(*)::text
  from fk
  where conrelid = 'storage.objects'::regclass and confrelid = 'auth.users'::regclass
  union all
  select '05_storage_col', column_name::text,
         (data_type || ' nullable=' || is_nullable)::text
  from information_schema.columns
  where table_schema = 'storage' and table_name = 'objects'
    and column_name in ('owner', 'owner_id')

  union all
  -- 06. auth.users 를 참조하는 FK (auth 스키마 내부 제외)
  select '06_fk_auth_users', (conrelid::regclass::text || '.' || attname)::text,
         (on_delete || ' (' || conname || ')')::text
  from fk_cols
  where confrelid = 'auth.users'::regclass
    and conrelid not in (select oid from pg_class where relnamespace = 'auth'::regnamespace)

  union all
  -- 07. public.applications 를 참조하는 자식 FK
  select '07_fk_applications', (conrelid::regclass::text || '.' || attname)::text,
         (on_delete || ' (' || conname || ')')::text
  from fk_cols
  where confrelid = 'public.applications'::regclass

  union all
  -- 08. 사용자 정의 트리거
  select '08_trigger', (t.tgrelid::regclass::text || ' ' || t.tgname)::text,
         pg_get_triggerdef(t.oid)::text
  from pg_trigger t
  where t.tgrelid in ('auth.users'::regclass, 'public.applications'::regclass)
    and not t.tgisinternal

  union all
  -- 09. RLS 정책
  select '09_policy', (schemaname || '.' || tablename || ' ' || policyname)::text,
         ('[' || cmd || '] roles=' || array_to_string(roles, ',')
          || ' using=' || coalesce(qual, '-') || ' check=' || coalesce(with_check, '-'))::text
  from pg_policies
  where (schemaname = 'public' and tablename = 'applications')
     or (schemaname = 'storage' and tablename = 'objects')

  union all
  -- 10. account_withdrawal_logs 존재·RLS·권한·제약
  select '10_logs_table', 'exists',
         (to_regclass('public.account_withdrawal_logs') is not null)::text
  union all
  select '10_logs_table', 'rls', relrowsecurity::text from logs
  union all
  select '10_logs_table', 'privileges',
         ('anon_select=' || has_table_privilege('anon', oid, 'SELECT')
          || ' anon_insert=' || has_table_privilege('anon', oid, 'INSERT')
          || ' auth_select=' || has_table_privilege('authenticated', oid, 'SELECT')
          || ' auth_insert=' || has_table_privilege('authenticated', oid, 'INSERT')
          || ' service_insert=' || has_table_privilege('service_role', oid, 'INSERT'))::text
  from logs
  union all
  select '10_logs_constraint', c.conname::text, pg_get_constraintdef(c.oid)::text
  from pg_constraint c join logs on c.conrelid = logs.oid

  union all
  -- 11. 적용 여부 판별
  select '11_state', 'fk_set_null',
         (exists (select 1 from fk
                   where conrelid = 'public.applications'::regclass
                     and conname = 'applications_user_id_fkey'
                     and confrelid = 'auth.users'::regclass
                     and confdeltype = 'n'))::text
  union all
  select '11_state', 'check_exists',
         (exists (select 1 from pg_constraint
                   where conrelid = 'public.applications'::regclass
                     and conname = 'applications_draft_requires_user'))::text
  union all
  select '11_state', 'logs_table',
         (to_regclass('public.account_withdrawal_logs') is not null)::text
) q
order by section, item, detail;
