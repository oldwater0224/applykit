# #73 제출 지원서·첨부파일 보유기간 자동 파기

## 1단계: 현황 조사 (2026-12-04, 읽기 전용)

### 운영 데이터 (logic-builder, service role로 SELECT와 Storage list만 실행, 쓰기 0건)
| 항목 | 값 |
|---|---|
| 공고 | 2건, 둘 다 closed. 마감일 없는 공고 0 |
| 제출 지원서 | 2건(submitted / is_complete=true). 제출자 user_id 2개 |
| 만료 대상(오늘 기준) | 0건 |
| 공고 A (마감 2026-06-18 KST) | 제출 2건 → **만료일 2026-12-18** |
| 공고 B (마감 2026-11-26 KST) | 제출 0건, 만료일 2027-05-26 |
| draft, 마감 후 남은 draft | 0 / 0 |
| application_files / review_results | 2 / 2 |
| Storage 버킷 `applications` | private, 객체 2개(약 356KB). 고아 파일 0, 객체 없는 행 0 |
| storage_deletion_queue, data_destruction_logs | 없음 |
| vercel.json 크론 | 2개(sync, news) |

- 경로 규칙 `user_id/application_id/field/timestamp_name`을 2/2 지킨다.
- 저장소에는 applications·application_files의 기초 스키마 마이그레이션이 없다.

### 코드 검증 (debugger)
- `deleteApplication`(applicationAction.ts:238), `deleteProgram`(programActions.ts:188)은 Storage를 지우지 않는다. 이슈 내용이 맞다.
- 마감 트리거(20261021000000)는 service_role·postgres·cascade를 통과시킨다. 트리거를 바꿀 필요가 없다.
- `src/lib/supabase/admin.ts`가 없다. private `getSupabaseAdmin` 복사본이 8곳에 있다.
- `kst.ts`에 월 더하기 함수가 없어 새로 작성해야 한다(월말 클램프, 경계값 테스트 케이스 준비됨).
- 크론 인증은 `requireBearerSecret(request, getCronSecret())`를 그대로 쓴다(PR #75).

### 화면·문구 (ui-builder)
- 보유기간 문구 4곳
  - privacyPolicyContent.tsx:131, :171
  - termsContent.tsx:230
  - consentCheckboxes.tsx:163
- "보호책임자 확인을 거쳐 파기": privacyPolicyContent.tsx:299
- 파기 후 깨지는 화면은 없다. 보완할 점:
  - 상세 화면 2곳에 돌아가기 링크가 없다
  - 다운로드 실패를 알리지 않는다
  - 빈 상태 문구가 "아직 ~없습니다"다
- draft 삭제 UI가 없다(`useDeleteApplication` 미사용).

### 구현 위험
1. 대기열 적재 트리거는 `security definer` + `set search_path`로 만들어야 한다. 그렇지 않으면 사용자의 파일·draft 삭제가 RLS에 막혀 실패한다.
2. 운영 FK on delete 규칙을 확인하지 못했다. 이 규칙에 따라 purge 순서가 정해진다.
3. Storage `remove`는 실패해도 조용할 수 있다. 성공 여부를 data 길이로 판정하고 멱등으로 처리한다.
4. 판정 기준은 status가 아니라 `is_complete=true`다.
5. Vercel Hobby 크론 개수 한도를 확인하지 못했다.

### 사용자 실행 필요 SELECT (SQL Editor)
기대값:
- `3_bucket`: objects=2
- `3_orphan`: 0
- `3_missing`: 0
- `3_expiry`: submitted=2 expired=0 no_deadline=0

```sql
-- 이슈 #73 운영 DB 읽기 전용 확인 (SELECT만, Supabase SQL Editor에서 한 번에 실행)
-- SQL Editor는 마지막 결과만 보여 주므로 하나의 UNION ALL 쿼리로 묶었다.
-- 개인정보(이메일, 이름, 지원서 내용, 파일 경로)는 출력하지 않는다. 건수·정의만 나온다.
select section, item, detail from (
  -- 1. applications / application_files / review_results 관련 FK와 on delete 규칙
  select '1_fk'::text as section,
         (c.conrelid::regclass::text || '.' || a.attname)::text as item,
         ('-> ' || c.confrelid::regclass::text || ' on delete ' ||
          case c.confdeltype when 'a' then 'NO ACTION' when 'r' then 'RESTRICT'
                             when 'c' then 'CASCADE' when 'n' then 'SET NULL'
                             when 'd' then 'SET DEFAULT' end ||
          ' (' || c.conname || ')')::text as detail
  from pg_constraint c
  join lateral unnest(c.conkey) as k(attnum) on true
  join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
  where c.contype = 'f'
    and (c.conrelid in ('public.applications'::regclass, 'public.application_files'::regclass,
                        'public.review_results'::regclass)
         or c.confrelid in ('public.applications'::regclass, 'public.application_files'::regclass))

  union all
  -- 1b. PK / UNIQUE / CHECK 제약 (status 허용값 확인)
  select '1_constraint', conrelid::regclass::text,
         (conname || ': ' || pg_get_constraintdef(oid))::text
  from pg_constraint
  where conrelid in ('public.applications'::regclass, 'public.application_files'::regclass)
    and contype in ('p', 'u', 'c')

  union all
  -- 1c. 컬럼 정의 (nullable, default)
  select '1_column', (table_name || '.' || column_name)::text,
         (data_type || ' nullable=' || is_nullable || ' default=' || coalesce(column_default, '-'))::text
  from information_schema.columns
  where table_schema = 'public' and table_name in ('applications', 'application_files')

  union all
  -- 2a. RLS 활성 여부
  select '2_rls', (n.nspname || '.' || c.relname)::text,
         ('rls=' || c.relrowsecurity || ' force=' || c.relforcerowsecurity)::text
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where (n.nspname = 'storage' and c.relname in ('objects', 'buckets'))
     or (n.nspname = 'public' and c.relname in ('applications', 'application_files', 'review_results', 'programs'))

  union all
  -- 2b. RLS 정책 (storage.objects 포함)
  select '2_policy', (schemaname || '.' || tablename)::text,
         (policyname || ' [' || cmd || '] roles=' || array_to_string(roles, ',') ||
          ' using=' || coalesce(qual, '-') || ' check=' || coalesce(with_check, '-'))::text
  from pg_policies
  where (schemaname = 'storage' and tablename in ('objects', 'buckets'))
     or (schemaname = 'public' and tablename in ('applications', 'application_files', 'review_results'))

  union all
  -- 2c. 트리거 (storage.objects 포함, 내부 FK 트리거 제외)
  select '2_trigger', t.tgrelid::regclass::text,
         (t.tgname || ' enabled=' || t.tgenabled::text || ' : ' || pg_get_triggerdef(t.oid))::text
  from pg_trigger t
  where not t.tgisinternal
    and t.tgrelid in ('storage.objects'::regclass, 'storage.buckets'::regclass,
                      'public.applications'::regclass, 'public.application_files'::regclass,
                      'public.programs'::regclass, 'public.review_results'::regclass)

  union all
  -- 3a. 버킷별 객체 수·용량
  select '3_bucket', b.id::text,
         ('public=' || b.public ||
          ' objects=' || (select count(*) from storage.objects o where o.bucket_id = b.id) ||
          ' bytes=' || coalesce((select sum((o.metadata->>'size')::bigint) from storage.objects o where o.bucket_id = b.id), 0))::text
  from storage.buckets b

  union all
  -- 3b. 고아 파일: application_files 행이 없는 Storage 객체
  select '3_orphan', 'storage.objects(applications)',
         ('objects_without_file_row=' || count(*))::text
  from storage.objects o
  where o.bucket_id = 'applications'
    and not exists (select 1 from public.application_files f where f.storage_path = o.name)

  union all
  -- 3c. 반대 방향: 객체가 없는 application_files 행
  select '3_missing', 'public.application_files',
         ('file_rows_without_object=' || count(*))::text
  from public.application_files f
  where not exists (select 1 from storage.objects o where o.bucket_id = 'applications' and o.name = f.storage_path)

  union all
  -- 3d. 만료 대상 교차 확인 (마감일 KST 달력 + 6개월 <= 오늘 KST, PostgreSQL interval은 월말 클램프)
  select '3_expiry', 'applications(is_complete)',
         ('submitted=' || count(*) ||
          ' expired=' || count(*) filter (where p.deadline is not null
              and ((p.deadline at time zone 'Asia/Seoul')::date + interval '6 months')::date
                  <= (now() at time zone 'Asia/Seoul')::date) ||
          ' no_deadline=' || count(*) filter (where p.deadline is null))::text
  from public.applications ap join public.programs p on p.id = ap.program_id
  where ap.is_complete

  union all
  -- 4. 크론 대안용 확장 설치 여부
  select '4_extension', extname::text, extversion::text
  from pg_extension
  where extname in ('pg_cron', 'pg_net', 'http')

  union all
  -- 4b. sync_logs 제약 (sync_type 허용값 확인, 크론 요약 기록용)
  select '4_sync_logs', conrelid::regclass::text,
         (conname || ': ' || pg_get_constraintdef(oid))::text
  from pg_constraint
  where conrelid = 'public.sync_logs'::regclass and contype in ('c', 'u')
) q
order by section, item, detail;
```
