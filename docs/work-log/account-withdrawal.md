# 회원탈퇴 기능 구현

- 날짜: 2026-12-06
- 브랜치: `feat/account-withdrawal` (develop 397142e에서 분기)
- 명세: `docs/기능명세서-회원탈퇴.md`
- 상태: 코드 완료, 플래그 `ACCOUNT_WITHDRAWAL_ENABLED` 기본 꺼짐. 마이그레이션은 파일만 있고 운영에 적용하지 않았다.
- 사용자 결정 D1~D10이 확정되지 않아 명세 11절의 권장안으로 구현했다.

## 역할별 결과

### logic-builder
- 신규 파일
  - `supabase/migrations/20261205000000_account_withdrawal.sql`: 명세 4절의 SQL과 적용 전 주의 주석
  - `src/lib/supabase/admin.ts`: `createAdminClient()`. env가 없으면 throw한다(fail-closed). #73과 공유한다.
  - `src/lib/account/flags.ts`: `isAccountWithdrawalEnabled()`. 값이 정확히 `'true'`일 때만 켜진다.
  - `src/lib/retention/policy.ts`: `retainUntilKst`, `latestRetainUntilKst` (`programs.deadline`의 KST 날짜 + 6개월, 월말 보정). #73과 공유한다.
  - `src/lib/account/withdrawal.ts`: 순수 함수와 오류 문구 상수
  - `src/app/actions/accountAction.ts`: `getWithdrawalPreview`, `withdrawAccount`
- 수정
  - 타입 `user_id: string | null`. 로직 파일은 `!== user.id` 비교뿐이라 고칠 곳이 없었다.
  - `src/proxy.ts`: `/account` 보호, `/account/withdraw` 재동의 게이트 제외
- 설계 판단
  - 로그인 확인 이후의 조회와 삭제는 admin 클라이언트로 한다. RLS가 org 멤버 행을 숨기면 운영기관 계정이 차단을 피할 수 있기 때문이다.
  - 재인증은 쿠키를 쓰지 않는 별도 클라이언트로 하고, 재인증 uid가 getUser uid와 다르면 거부한다.
  - 재인증 오류 문구를 나눴다. 429는 비밀번호 오류로 안내하지 않는다.
  - 경로 필터는 `${uid}/` 접두어 경로만 허용하고, 빈 세그먼트와 `.`, `..`는 거부한다.
- 명세에 없던 처리
  - 오류 문구 3개를 추가했다: 비밀번호 빈 값, 사유 오류, 미리보기 실패.
  - 기관명이 없으면 "소속 기관"으로 표시한다.
  - `files_deleted`에는 실제로 지운 Storage 객체 수를 기록한다.
  - 소셜 로그인 계정은 재인증할 수 없어 막힌다. 운영에는 0명이다.
  - Storage는 3단 깊이까지만 탐색한다.

### ui-builder
- 신규 파일
  - `components/ui/alert-dialog.tsx`: shadcn 템플릿을 손으로 작성했다. 패키지는 추가하지 않았다.
  - `/account`, `/account/withdraw`(force-dynamic), `withdrawForm`, `/withdrawn`(+ `focusHeading`), `components/account/*` 3개
- 수정
  - `applicationsTable.tsx`: `user_id?.slice`, "탈퇴한 지원자" 라벨, 테스트 5개
  - gnb: 데스크톱에 "내 계정", 모바일 메뉴에 내 지원서·내 계정·로그아웃(비로그인 상태면 로그인)
  - sidebar: "내 계정"
  - `/consent`: "동의하지 않고 탈퇴하기"(플래그가 켜졌을 때만)
- 설계 판단
  - 다이얼로그의 [탈퇴하기]는 일반 버튼이다. 처리 중 상태와 오류를 다이얼로그 안에 보여 주기 위해서다.
  - 폼은 onSubmit + startTransition으로 보낸다. React 19 폼 리셋 때문에 비밀번호 오류가 나면 체크가 지워지는 것을 막고, Enter로 다이얼로그를 건너뛰는 것도 막는다.
- 약관·처리방침 본문은 고치지 않았다. D7이 미정이고, 문구는 기능을 켜는 배포와 같이 게시해야 하기 때문이다.

### debugger
- 수정 1건: draft 삭제 조건 `.eq('is_complete', false)` → `.not('is_complete', 'is', true)`
  - `is_complete`가 null인 행이 남으면 CHECK 제약 때문에 deleteUser가 매번 실패해 영구히 탈퇴할 수 없다. 회귀 테스트를 추가했다. 명세 5절 문구도 같이 고쳤다.
- 검증
  - tsc 0, lint 0 errors(기존 경고 1개)
  - test 28 suites / 458 통과, `TZ=America/Los_Angeles`에서도 같음
  - build 성공: `ƒ /account`, `ƒ /account/withdraw`, `○ /withdrawn`
- `next start` + curl(비로그인)
  - `/account`, `/account/withdraw`: 307 → 로그인
  - `/withdrawn`: 200 noindex
  - 기존 경로 회귀 없음
- 후속: 새 링크의 `text-[Npx]` 모바일 규칙 위반 → ui-builder가 새로 추가한 5곳만 수정(gnb.tsx:360,502,523,535, sidebar.tsx:153). 기존 줄의 위반(gnb 13곳, sidebar 4곳)은 범위 밖으로 남겼다. 재검증: tsc 0, lint 0 errors, 컴포넌트 테스트 42 통과

## 남은 위험
- FK 미확인: `storage.objects.owner`, `applications.user_id`, 자식 FK. 부록 A로 확인해야 한다.
- CHECK 제약 추가 전에 `user_id is null and not coalesce(is_complete,false)` 행이 0건인지 확인해야 한다.
- 탈퇴 처리 중 다른 탭에서 draft를 제출하면 그 첨부가 지워질 수 있다. 가능성이 낮아 받아들였다.
- 재인증 후 중간에 실패하면 세션이 남는다. 영향은 작다.
- `server-only`를 쓰지 않아서 admin.ts가 클라이언트에서 import되어도 빌드가 막지 않는다.
- 운영 Vercel에 `SUPABASE_SERVICE_ROLE_KEY`가 있는지 확인되지 않았다. 없으면 탈퇴가 실패한다.
- 브라우저 확인과 로컬 Supabase 실동작 확인이 남았다.

## 미완성 점검 (2026-12-10)

ui-builder·logic-builder·debugger 조사만 진행, 코드 변경 없음.

### 검증
- tsc 0 errors, lint 0 errors(기존 `src/lib/naver/sync.ts:221` 경고 1), test 28 suites/458 통과(TZ=America/Los_Angeles 포함), build 성공
- curl(dev, 비로그인): `/account`·`/account/withdraw` 307→login, `/withdrawn` 200 + noindex

### 필수 (기능 켜기 전)
1. [운영DB] 부록 A SELECT + 고아 user_id 확인 SELECT 실행 → 승인 → `20261205000000_account_withdrawal.sql` 적용
   - 추가 확인 쿼리: `select count(*) from applications a where a.user_id is not null and not exists (select 1 from auth.users u where u.id = a.user_id);` (FK 재생성 시 기존 행 검증으로 실패 가능)
   - CHECK `applications_draft_requires_user` 위반 행 0건 재확인, `storage.objects.owner` FK 동작 확인
2. #73 파기 크론 미구현. 첫 만료일 2026-12-18. 파기 대상에 `user_id is null` 제출 지원서와 삭제된 uid 경로 Storage 객체 포함
3. [환경변수] Vercel Production `SUPABASE_SERVICE_ROLE_KEY` 존재 확인(이름만). 리허설 후 `ACCOUNT_WITHDRAWAL_ENABLED=true`
4. D7 결정 → 약관 T1~T5, 처리방침 P2~P8, C1, K1 문구 + (버전 올리면) legal_documents 마이그레이션·`consent/policy.ts` 상수
5. 로그인 상태 브라우저 확인 (다이얼로그 포커스, 처리 중 ESC 차단, 비밀번호 오류 재시도, 모바일 메뉴, /withdrawn GNB 상태)
6. 실제 Supabase 동작 리허설 (deleteUser, SET NULL, 운영기관의 탈퇴자 첨부 다운로드 RLS, 재가입)

### 권장
- 로직: `admin.ts`에 `server-only`, 재인증 400 오류 분류를 `invalid_credentials`로 한정(`accountAction.ts:239`), 실패 경로 재인증 세션 정리, 첨부 행 삭제 시 draft 재확인(`:321-325`), README에 `ACCOUNT_WITHDRAWAL_ENABLED`
- 화면: 처리 중 버튼 disabled로 포커스 유실 → 실패 시 포커스 복귀, 비밀번호 오류 시 `aria-invalid`·포커스, 세션 만료 오류에 로그인 링크·blocked 전환 오류에 새로고침, `/account/withdraw/loading.tsx`, 플래그 off 시 `/account`에 이메일 탈퇴 안내, `/withdrawn`에서 방어적 클라이언트 signOut, sidebar 링크 outline-offset
- 테스트: Storage list 1000개 초과 페이지네이션, withdrawForm·withdrawConfirmDialog 컴포넌트 테스트, 400 비밀번호 외 오류
- 문서: 명세 9절 `is_complete=false` → `not is true`

## 권장 정리 (2026-12-10)

순서: logic-builder → ui-builder → debugger. 기능 플래그는 계속 off.

### logic-builder
- `admin.ts`에 `import 'server-only'` (패키지 설치, Jest는 next/jest 내장 매핑 사용)
- `classifyReauthError`: `invalid_credentials`만 password_mismatch, 429는 새 코드 rate_limited(이전엔 generic — 사용자 확인 대기), 그 외 generic
- 실패·차단 경로에서 재인증 세션 `signOut({scope:'local'})` 정리 (`runWithdrawal` 분리). global은 쿠키 로그인까지 끊으므로 금지
- Storage 삭제 직전 draft 재확인. 제출로 바뀐 행이 있으면 generic으로 중단, 첨부 행 삭제는 재확인된 draft로 한정
- `withdrawal.ts`: `WithdrawalErrorCode`, `WithdrawState{ok,error,code}`, `initialWithdrawState`, `withdrawFailure` (import 없는 순수 모듈, 클라이언트 import 가능)
- 테스트: 오류 분류, 세션 정리, draft 재확인, Storage list 페이지네이션. README 환경변수, 명세 9절 문구

### ui-builder
- 공용 `withdrawErrorAlert.tsx`: session_expired → "다시 로그인"(`/login?redirect=/account/withdraw`), blocked → "새로고침"(`router.refresh()`)
- password_mismatch: 다이얼로그 닫고 비밀번호에 aria-invalid·aria-describedby·포커스, 입력하면 해제
- 다이얼로그 버튼 `disabled` → `aria-disabled` + 클릭 가드 (포커스 유실 방지), 닫힐 때 포커스 복귀
- `account/withdraw/loading.tsx`, `/account` 플래그 off 안내(`/privacy#officer`), `/withdrawn`에 `withdrawnSignOut.tsx`
- sidebar 변경 없음 (다른 링크와 이미 동일)

### debugger
- 컴포넌트 테스트 21개 (`src/__tests__/components/account/`), mutation으로 실효성 확인
- tsc 0, lint 0 errors(기존 경고 1), test 31 suites/498 통과(LA TZ 포함), build 성공, `.next/static`에 서비스 키 관련 문자열 없음
- curl: `/account`·`/account/withdraw` 307→login, `/withdrawn` 200 noindex

### 남은 위험
- 경합 1: 수집 후 Storage list 전에 새 지원서 생성·첨부·제출 시 그 첨부가 삭제 대상. 재확인을 uid 전체로 넓혀 새 제출 행 발견 시 중단하면 해결 (작은 변경, 사용자 결정 대기)
- 경합 2: 재확인~Storage 삭제 사이 제출. DB 차원 대책 필요(트리거/잠금)
- blocked 새로고침 후 포커스가 body로 빠짐 (영향 작음)

## 경합 1 수정 · 운영 적용 준비 · 약관 개정 계획 (2026-12-10)

- 429 문구(rate_limited) 유지: 사용자 확인
- 경합 1 해결: 6-1 재확인을 `.eq('user_id', uid)` 전체로 넓힘. 처음 수집에 없던 지원서(draft·제출 모두)나 draft→제출 전환이 보이면 generic 중단(삭제·deleteUser 없음, 재인증 세션만 정리). 새 draft도 중단하는 이유: 그 첨부가 삭제 후보이고, 남겨 두면 CHECK 때문에 deleteUser가 막혀 반쪽 상태가 됨. 테스트 4개 추가
- 경합 2(재확인~Storage remove)는 주석으로만 남김. DB 잠금 등 설계 필요
- 검증(debugger): tsc 0, lint 0 errors(기존 경고 1), test 31 suites/502 통과, build 성공
- 운영 적용 준비: `docs/work-log/account-withdrawal-precheck.sql` (읽기 전용 단일 SELECT). libpg-query 파싱, PGlite 가짜 스키마로 적용 전/후 실행 확인
  - 이 환경에는 운영 DB 접속 수단 없음(CLI 미link, psql 없음) → 사용자가 SQL Editor에서 실행
  - 적용 조건: 03 고아=0, 04 CHECK 위반=0, 01 참조 대상 auth.users·복합 FK 없음, 05 storage→auth.users FK 0, 11 check_exists·logs_table=false
  - 적용 전 01 결과 반드시 기록(되돌리기 SQL이 원래 FK를 복원하지 않음)
  - 제안: 마이그레이션 `begin;` 다음에 `set local lock_timeout = '5s'` (사용자 결정 대기)
- 약관·처리방침 개정 계획(ui-builder): D7 권장 = 버전 올림 + 7일 전 공지 + 재동의. 공지 배포 → 7일(리허설) → 시행일에 플래그 on·개정 배포 promote 직후 legal_documents 전환. 공지일 12-11이면 시행일 12-18로 #73 첫 만료일과 겹침

## 운영 점검 SQL 결과 — 적용 전 (2026-12-10, 사용자가 SQL Editor에서 실행)

```
01_app_user_fk  _count=1, applications_user_id_fkey -> auth.users on delete SET NULL validated=true
02_app_user_col is_complete boolean nullable=YES default=false / user_id uuid nullable=YES
03_orphan_user_id 0
04_check_violation 0 / 04_counts draft=0 submitted=2 user_null=0 total=2
05_storage_col owner uuid, owner_id text / 05_storage_fk to_auth_users=0 (bucket_id -> storage.buckets NO ACTION)
06_fk_auth_users applications.user_id SET NULL, org_members.user_id CASCADE, organizations.owner_id SET NULL,
                 review_results.reviewer_id SET NULL, user_consents.user_id CASCADE
07_fk_applications application_files / notifications / review_assignments / review_results / review_scores 모두 CASCADE
08_trigger applications enforce_application_write (BEFORE INSERT OR DELETE OR UPDATE), auth.users on_auth_user_created_record_consents
09_policy applications applicant_own [ALL] auth.uid()=user_id, operator_read_apps [SELECT] program_id IN (org 멤버의 programs)
          storage.objects operators_read_program_files [SELECT] a.user_id::text = foldername(name)[1] 조인
          storage.objects users_delete_own / users_read_own / users_upload_own (auth.uid()::text = foldername[1])
10_logs_table exists=false
11_state fk_set_null=true, check_exists=false, logs_table=false
```

판정
- 적용 조건 모두 충족: 고아 0, CHECK 위반 0, FK 단일·auth.users, storage→auth.users FK 0, check·logs 미적용
- 원래 FK가 이미 `ON DELETE SET NULL`이다 → 마이그레이션 1)단계는 같은 정의로 다시 만드는 것뿐. 되돌리기 시 복원할 원래 FK도 SET NULL
- **새 문제**: storage 정책 `operators_read_program_files`가 `applications.user_id`와 파일 경로 첫 폴더를 조인한다. 탈퇴로 user_id가 NULL이 되면 운영기관이 보관 중인 제출 첨부를 읽지 못한다(6개월 보관 목적과 충돌). 플래그 켜기 전에 정책 수정 필요

## 점검 결과 판정 · Storage 정책 문제 (2026-12-10)

- debugger 독립 판정: `20261205000000_account_withdrawal.sql` 지금 적용 안전. FK는 원래부터 SET NULL로 추정(단일 트랜잭션인데 check·logs 둘 다 없음, 기본 FK 이름). RI SET NULL은 applications 소유자 권한으로 실행되어 `enforce_application_write` 조기 반환으로 통과. 플래그는 Storage 정책 수정 전 켜면 안 됨
- F1 [높음, 플래그 전 필수] `operators_read_program_files`가 `a.user_id::text = foldername[1]` → 탈퇴 후 운영기관이 보관 제출 첨부 다운로드 불가. 다운로드는 세션 클라이언트(RLS) 경로: `getFileSignedUrl` (`applicationFileAction.ts:315-353`). PGlite 재현
- F2 [보안, 현재 운영] 같은 정책이 지원자 폴더 전체를 열어 줌 → 한 지원자가 A·B 기관에 지원하면 A 운영자가 B 제출 첨부도 읽음. PGlite 재현
- 수정 초안: `supabase/migrations/20261210000000_operator_files_policy.sql` (미적용)
  - security definer 함수 `can_operator_read_application_object(name)`: `application_files.storage_path = name` + 경로 2번째 폴더 = application_id + (user_id null 또는 1번째 폴더 = user_id) + 공고 기관 멤버
  - `application_files(storage_path)` 인덱스, 정책 role public→authenticated, 되돌리기 SQL 주석
  - 기존 대비 계정 있는 지원자에 대해선 좁아지기만 함. draft 첨부 열람은 현행 유지(좁히려면 `and a.is_complete`)
- F3 확인 필요: `application_files` 운영기관 SELECT 정책 정의(저장소에 없음). 확인 SELECT는 초안 파일 머리 주석
- 화면(ui-builder): 다운로드 실패 시 무반응(console.error만), 대기 표시가 필드 내 모든 버튼 공유. 정책 수정 후 화면 변경 불필요. 실패 안내는 별도 개선 권장
- 명세 139행 "운영기관 열람 정책은 program 기준" 서술은 storage 정책에 대해 틀림 → 수정 필요

## lock_timeout 추가 · 적용 준비 완료 (2026-12-10)

- logic-builder: `20261205000000_account_withdrawal.sql`의 `begin;` 다음에 `set local lock_timeout = '5s';`와 주석 추가 (사용자 승인)
- ui-builder: 플래그 off에서 화면 영향 없음. applications insert는 `applicationAction.ts:92` 한 곳이고 user_id를 서버 auth 값으로 넣어 CHECK 위반 경로 없음
- debugger: libpg-query 파싱 OK(SET LOCAL이 BEGIN~COMMIT 안), PGlite에서 운영 초기 상태 재현 후 1회 실행·재실행 성공, 적용 후 점검 결과 기대값 일치, 중간 실패 시 전체 롤백 확인. 동시 세션 lock timeout 실측은 불가(PGlite 단일 백엔드, Docker 꺼짐)
- 주석 정정 필요(동작 무관): 기존 FK drop 때 auth.users에도 ACCESS EXCLUSIVE가 걸림. 주석은 SHARE ROW EXCLUSIVE로 적혀 있음
- 운영 적용은 사용자가 SQL Editor에서 실행 (이 환경엔 운영 DB 접속 수단 없음)

## 운영 적용 (2026-12-10)

- 사용자가 SQL Editor에서 `20261205000000_account_withdrawal.sql` 전체 실행 → `Success. No rows returned`
- 적용 후 점검(`account-withdrawal-precheck.sql` 재실행, 2026-12-13) → **기대값 전부 일치, 적용 완료 판정**
  - 01 FK 1개 SET NULL validated=true / 03·04_check_violation 0 / 04_counts draft=0 submitted=2 user_null=0 total=2
  - 10_logs_table exists·rls true, anon·auth select/insert false, service_insert true / 10_logs_constraint reason_code 6종 + drafts_deleted·files_deleted·submitted_retained `>= 0`
  - 11_state fk_set_null·check_exists·logs_table 모두 true / 05~09 적용 전과 동일(storage 정책 F1·F2 그대로 → 다음 단계)
- (참고) 당시 기대값: 기대값: 01 SET NULL validated=true 1행, 03·04_check_violation 0, 04_counts draft=0 submitted=2 user_null=0 total=2, 10_logs_table exists·rls true / anon·auth 권한 false / service_insert true, 10_logs_constraint reason_code 6종 + `>= 0` 3개, 11_state 모두 true, 05~09 적용 전과 동일
- 플래그 `ACCOUNT_WITHDRAWAL_ENABLED`는 계속 off. Storage 정책(`20261210000000_operator_files_policy.sql`) 적용 전 켜지 않음

## application_files 정책 확인(F3) · F4 발견 · 초안 검증 (2026-12-13)

운영 `public.application_files` 정책 (사용자 조회)
- operator_files: ALL, {public}, qual = application_id IN (applications→programs→org_members, m.user_id=auth.uid()), with_check null
- 지원자 SELECT / INSERT / DELETE {authenticated} (본인 applications). UPDATE 정책 없음

F4 [보안, 현재 운영] operator_files가 ALL이고 with_check가 null이라 USING이 WITH CHECK로도 쓰인다. 기관 멤버는 누구나 자기 기관 지원서의 첨부 행을 INSERT/UPDATE/DELETE할 수 있다. 제출본 첨부 삭제, storage_path·application_id 변조, 가짜 행 삽입이 가능하다. `enforce_application_file_write` 트리거는 소유자가 아닌 쓰기를 RLS에 맡겨 통과시킨다. PostgREST 직접 호출로 가능하다.

- logic-builder: application_files 쓰기 경로는 지원자 세션 INSERT(`applicationFileAction.ts:164-175`)·DELETE(`:245-248`)와 탈퇴 admin DELETE(`accountAction.ts:430-433`)뿐이다. 운영자 세션 쓰기 0건, UPDATE·upsert 0건. 수정 초안 `supabase/migrations/20261211000000_operator_files_rows_select_only.sql`(미적용): operator_files를 `for select to authenticated`로 다시 만들고 USING은 운영과 동일하게 둔다. 되돌리기·확인 SELECT를 주석으로 포함
- ui-builder: 운영자 화면의 첨부 동작은 목록(`getApplicationFiles`)과 다운로드(`getFileSignedUrl`)뿐이다. 지원자 교체는 삭제 후 업로드라 UPDATE가 없다. 변경 없음
- debugger: PGlite 74개 check, 실패 0
  - F1·F2·F4 적용 전 재현, 적용 후 해소
  - 지원자 본인 권한 유지, 탈퇴 지원서의 운영자 열람 유지, anon·무관 사용자 거부
  - storage_path 위조(F4 열린 상태)도 기관 간 열람으로 이어지지 않음. 적용 순서 10→11, 11→10 결과 동일
  - 재실행 안전, 중간 실패 시 전체 롤백. npm test 31 suites / 502 통과
  - 20261210 파일은 주석만 갱신: F3 확인 사실 반영, 둘째 폴더 비교에 "위조 방어 핵심, 삭제 금지" 주석
- applications 운영자 정책 `operator_read_apps`는 program_id 기준이라(점검 09) 탈퇴 지원서 행에도 20211 USING이 유지된다
- 남은 확인: 운영 storage 정책의 실제 security definer RLS 우회(postgres 소유) → 적용 후 실제 다운로드로 확인. 경로 규칙 위반 행 사전 점검
- 권장: 20261210과 20261211을 같은 세션에서 함께 적용. 20210만 적용하면 F4가 남아 자기 기관 첨부 무결성이 깨질 수 있음

## 잔여 작업 점검 · 커밋 (2026-12-14)

검증(debugger): tsc 0 / lint 0 errors(기존 경고 `src/lib/naver/sync.ts:221` 1건) / 31 suites·502 통과 / build 통과(`/account`, `/account/withdraw`, `/withdrawn`). `.gitignore`에 `.omc/` 추가(외부 도구 상태 파일)

로직(logic-builder) 확인 사항
- 20261210·20261211 운영 미적용. 플래그 켜기 전 필수(F1), 적용 시 F2·F4 해소
- 20261210 `:58 and a.is_complete`가 운영자 draft 첨부 열람을 막음. 위 기록("draft 첨부 열람은 현행 유지")과 불일치 → 결정 필요. 운영 draft 0건이라 현재 영향 작음
- #73 파기 크론 미구현. 첫 만료일 2026-12-18
- `files_deleted`는 실제 삭제 수가 아니라 계획 수(`plan.pathsToRemove.length`, `accountAction.ts:470`)
- 경합 2(재확인 :384 ~ Storage remove :415 사이 제출) 대책 없음, 주석만
- 명세 61행(`is_complete=false`)·139행(운영기관 열람) 문구 갱신 필요
- 실제 Supabase 리허설 미실시(deleteUser, SET NULL, security definer RLS 우회, 재가입)
- 빠진 테스트: preview의 admin 생성 실패·org_members 오류, files_deleted 실수, 경합 2, 마이그레이션 SQL 자동 테스트
- Vercel Production `SUPABASE_SERVICE_ROLE_KEY` 존재 미확인

화면(ui-builder) 확인 사항
- 명세 6절 화면 전부 구현. TODO·임시 문구 없음
- 미완: 약관 문구 T1~T5·P2~P8·C1, K1 시행일 문구(D7 대기), 로그인 상태 브라우저 확인
- 작은 정리: 모바일 메뉴·사이드바에서 새 링크만 12px(이웃 13px, `gnb.tsx:457,474`, `sidebar.tsx:118`), `gnb.tsx:21` 주석 오류, 미리보기 세션 만료 시 로그인 링크 없음(`withdraw/page.tsx:35-47`, preview 결과에 code 필요), blocked 새로고침 후 포커스 유실
- `components/ui/alert-dialog.tsx` 위치는 shadcn alias 기준으로 맞음

## 20261210·20261211 적용 준비 (2026-12-14)

결정: 20261210의 `and a.is_complete`(운영자 draft 첨부 열람 차단) **유지**. 2026-12-10의 "draft 첨부 열람은 현행 유지" 안을 대체한다.

- logic-builder: 두 마이그레이션은 주석만 바꿈(결정 사유와 점검 파일 안내). 새 파일 `docs/work-log/operator-files-policy-check.sql` 작성. 읽기 전용 SELECT 한 문장이고, 적용 전·후에 같은 쿼리를 쓴다. 01 상태 / 02·03 정책 / 03_files_write_by_org(F4) / 04 함수 / 05 RLS / 06 인덱스 / 07 경로 규칙 / 08 건수 / 10 schema_migrations. PGlite에서 잡은 `provolatile::text` 버그 수정
- ui-builder: 적용 후 운영자가 draft 상세에서 다운로드를 누르면 아무 반응이 없다(`applicationReadOnlyView.tsx:127-134` catch에서 console.error만, 첨부 목록은 `operator_files` 행 정책상 계속 보임). 필수 제안은 운영자 화면에서 `is_complete !== true`면 버튼 disabled + 안내 문구(`[appId]/page.tsx:116` → `ApplicationReadOnlyView` prop). 선택 A는 실패 시 role=alert, 선택 B는 공유 mutation과 Safari 팝업 차단, 선택 C는 상세 상단 안내
- debugger: 마이그레이션 본문 변경 0줄, 점검 SQL 읽기 전용(SelectStmt 1개, 동적 실행은 고정 SELECT 2개), 개인정보 미출력(건수만, 정책 식 원문은 출력됨), PGlite 전·후 기대값 일치, 재실행 안전
- 운영에서만 확인 가능한 것: postgres의 rolbypassrls, storage.objects SELECT 권한, 실제 정책 문자열

### 적용 전 점검 결과 (2026-12-14, Supabase MCP 읽기 전용)

`operator-files-policy-check.sql` 실행 결과 기대값과 모두 일치
- 01_state: fn_exists·idx_exists·storage_policy_uses_fn 모두 false, operator_files_cmd=ALL → 둘 다 미적용
- 02: operators_read_program_files [SELECT] roles=public, `a.user_id::text = foldername[1]` 조인(F2 형태). users_* 3개 정상
- 03: operator_files [ALL] roles=public check=- (F4). 03_files_write_by_org=1. 지원자 정책 SELECT·INSERT·DELETE
- 04: 판정 함수 missing. 관련 함수 4개 존재(storage.foldername owner=supabase_storage_admin)
- 05_rls: 4개 테이블 rls=true force=false owner=postgres
- 06_index: 0
- 07_path: rows_total draft=0 submitted=2, mismatch·bad_format·null·duplicate·row_without_object 모두 0, operator_readable_after draft=0 submitted=2
- 07_objects: objects_total=2, object_without_row=0, cross_org_exposed=0 (F2 실제 노출 건 없음)
- 08_counts: applications draft=0 submitted=2 user_null=0 total=2, attachments draft=0 submitted=2
- 10_schema_migrations: **exists=false** (마이그레이션 기록 테이블 없음 → CLI `db push` 금지, repair 먼저)
- 추가: postgres rolsuper=false **rolbypassrls=true** → security definer 판정 함수가 RLS를 우회해 정상 판정할 조건 충족

### Supabase CLI 연결 · 마이그레이션 기록 정리 (2026-12-14)

- CLI link(yhzogdvccdiqdefompwx). 운영에 `supabase_migrations.schema_migrations`가 없었음(SQL Editor로만 적용해 왔기 때문)
- MCP로 5개 마이그레이션의 대표 객체 존재 확인 후, 사용자 승인으로 `migration repair --status applied` 실행: 20260420161200, 20260915000000, 20261021000000, 20261118000000, 20261205000000
- `db push --dry-run` 대상: 20261210, 20261211 두 개만. `newOrg.sql`은 이름 규칙 밖이라 CLI가 건너뜀

### 20261210·20261211 운영 적용 (2026-12-14)

- 사용자 승인으로 `supabase db push --linked` 실행. 두 파일 모두 적용 성공
- 적용 후 점검(MCP, 같은 점검 SQL) 결과 기대값 전부 일치
  - 01_state: fn_exists·idx_exists·storage_policy_uses_fn true, operator_files_cmd=SELECT
  - 02: operators_read_program_files [SELECT] roles=authenticated using=`bucket_id='applications' AND can_operator_read_application_object(name)`. users_* 3개 변화 없음
  - 03: operator_files [SELECT] roles=authenticated(USING 동일), 03_files_write_by_org=0 → **F4 해소**
  - 04: owner=postgres secdef=true volatile=s lang=sql search_path="" is_complete_guard=true path_guard=true owner_bypassrls=true / exec anon=false authenticated=true public=false
  - 05 변화 없음, 06 btree(storage_path) 1개
  - 07·08 건수 적용 전과 같음, operator_readable_after draft=0 submitted=2
  - 10: schema_migrations 7개(20261210·20261211 포함)
- F1·F2 해소(정책상). **남은 확인: 운영자 계정으로 제출 첨부 실제 다운로드**(security definer 판정이 실제 요청에서 통과하는지)

### Vercel 환경변수 확인 (2026-12-14, 이름만 조회·값 미복호화)

- `SUPABASE_SERVICE_ROLE_KEY`: production·preview·development 모두 있음 → 4순위 충족
- `ACCOUNT_WITHDRAWAL_ENABLED`: 없음 → 운영 탈퇴 기능 off(의도)
- 참고: `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`이 Vercel에서 `readable-secret` 경고(type=encrypted). Sensitive 타입으로 바꾸면 대시보드에서 값을 다시 볼 수 없게 됨. 선택 사항

## 운영 리허설 (2026-12-14, 로컬 서버 + 운영 DB, 플래그는 로컬 실행 환경변수로만 on)

준비: 테스트 운영기관 계정, 리허설 전용 지원자 계정(새로 가입, 탈퇴로 삭제됨), 테스트 공고 2개(`[테스트] 탈퇴 리허설용`, `... 2`). 공고 1에 제출 1건, 공고 2에 임시저장 1건(각 첨부 1개)

운영자 첨부 열람 (20261210·20261211 적용 후 실제 요청)
- 제출 건 첨부 다운로드 성공(서명 URL 발급, PDF 열림) → 3순위 남은 확인 완료
- 임시저장 건 첨부 다운로드 차단(`getFileSignedUrl` → "URL 생성에 실패했습니다"). 화면은 무반응(console.error만) → ui-builder가 제안한 운영자 화면 수정 필요성 재확인

탈퇴 전 → 후 (MCP 조회)
- auth 사용자 1 → 0, 제출 지원서 1 → 1(user_id null), 임시저장 1 → 0
- 첨부 행 2 → 1, Storage 객체 2 → 1, 동의 3 → 0
- account_withdrawal_logs 0 → 1: reason=inconvenient, drafts_deleted=1, files_deleted=1, submitted_retained=1
- 탈퇴 후 운영자 화면: 목록에 "탈퇴한 지원자" 표시, 제출 첨부 다운로드 계속 성공
- `/withdrawn` 화면 정상(사용자 확인)

참고: 같은 Chrome 프로필에서 가입하면 운영자 세션이 교체됨. 그 상태의 공고 생성 실패(programs RLS 42501)는 버그 아님
- 정리(사용자 승인): `supabase storage rm`으로 Storage 파일 1개, `supabase db query` 단일 트랜잭션으로 첨부 행 1·지원서 1·테스트 공고 2·리허설 탈퇴 로그 1 삭제. 정리 후 운영 건수는 리허설 전과 같음(공고 2, 지원서 2, 첨부 2, Storage 객체 2, 탈퇴 로그 0)
- 리허설 후 남은 일: 운영자 화면 draft 첨부 버튼 비활성화+안내(ui-builder 제안), 같은 이메일 재가입 확인(미실시), 약관 개정(D7) 후 플래그 on

## 운영자 화면 draft 첨부 다운로드 비활성화 (2026-12-14)

리허설에서 확인한 "운영자 draft 첨부 다운로드 무반응"(#80 켜기 전 항목) 처리. 차단 자체는 20261210 Storage 정책이 하고, 이번 변경은 화면 안내다.

- ui-builder: `ApplicationReadOnlyView`에 `attachmentsDownloadable?: boolean`(기본 true) 추가 → `ReadOnlyField` → `FileFieldReadOnly`(`downloadable`). false면 버튼 disabled·aria-disabled, `aria-describedby`(useId)로 안내 연결, `handleDownload` 첫 줄 가드, 파일 목록 위에 "작성 중인 지원서의 첨부파일은 제출 후 열람할 수 있습니다"(text-xs sm:text-sm). 첨부 0개면 안내 없음. 운영자 상세 `dashboard/programs/[id]/applications/[appId]/page.tsx`에서 `application.is_complete === true` 전달. 지원자 본인 화면(`applications/[id]/page.tsx`)은 기본값이라 동작 같음
- logic-builder: 변경 없음. `getApplicationForOperator`가 `*`로 조회해 is_complete 포함. `getFileSignedUrl`은 사용자 세션 + RLS로 판정하고 draft는 `can_operator_read_application_object`의 `and a.is_complete`로 거부됨. `createSignedUrl` 사용처는 1곳뿐, service role 경로(탈퇴 처리)는 본인 폴더만 다루므로 우회 경로 없음
- debugger: 로직 오류 없음. 회귀 테스트 `src/__tests__/components/application/applicationReadOnlyView.test.tsx` 3개 추가(비활성+안내+요청 안 나감 / 기본값 안내 없음 / 첨부 0개 안내 없음). tsc·lint(기존 경고 1)·test 32 suites 505개·build 통과
- 남은 것(선택, 결정 필요): `operator_files` 행 정책에 is_complete 조건이 없어 draft 첨부 파일명·크기는 운영자에게 계속 보임(숨기려면 RLS 마이그레이션). 제출 건 다운로드 실패 시에도 화면 무반응(console.error만). 브라우저 시각 확인 미실시
