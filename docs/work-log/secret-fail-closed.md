# 비밀 키 미설정 시 인증 통과(fail-open) 차단

- 날짜: 2026-12-03
- 요청: 크론이 비밀 키가 없으면 인증 없이 통과되는 부분을 ChatFutsal과 같은 방식으로 막기. `cron/sync/logs`도 함께 막기(사용자 결정).
- 참고 구현: `chatfutsal/src/app/api/cron/close-expired-posts/route.ts:11-14` (읽기 전용 참고, 사용자 허용)

```ts
if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
  return NextResponse.json({ error: "unauthorized" }, { status: 401 });
}
```

## 수정 전 취약 경로

| 경로 | 수정 전 코드 |
|---|---|
| `src/app/api/cron/sync/route.ts:36` | `if (!adminKey) return true;` |
| `src/app/api/cron/news/route.ts:19` | `if (!adminKey) return true;` |
| `src/app/api/dart/sync/route.ts:26` | `if (!adminKey) return true;` |
| `src/app/api/dart/search/route.ts:20` (POST) | `if (!adminKey) return true;` |
| `src/app/api/admin/seed-investments/route.ts:15` | `if (!adminKey) return true;` |
| `src/app/api/admin/sync-news/route.ts:17-19` | development + 키 없음이면 통과 |
| `src/app/api/cron/sync/logs/route.ts` | 인증 없음 |

## 역할별 결과

### ui-builder: 변경 없음
- 화면에서 크론·관리자·DART 라우트를 호출하는 곳이 없다(grep `api/cron|CRON_SECRET|sync-news|/api/admin|sync_logs`).
- 호출 주체는 `vercel.json` crons(`/api/cron/sync`, `/api/cron/news`)와 `src/scripts/bulk-sync.ts`뿐이다.

### logic-builder
- 신규 `src/lib/auth/bearerSecret.ts`
  - 함수: `isBearerAuthorized`, `getCronSecret`(CRON_SECRET || DART_SYNC_SECRET), `getAdminSecret`(DART_SYNC_SECRET), `requireBearerSecret`, `unauthorizedResponse`
  - 같은 검사가 7곳이라 판정을 헬퍼 하나로 모아 fail-open이 다시 생기지 않게 했다. ChatFutsal은 라우트가 하나라 인라인으로 썼다.
  - 판정 규칙은 ChatFutsal과 같고, 공백 키도 추가로 거부한다.
- 7개 라우트 핸들러가 모두 첫 문장에서 `requireBearerSecret`를 호출한다. 응답은 `{ error: "unauthorized" }` 401로 통일했다.
- 키 이름은 바꾸지 않았다. 크론 라우트는 기존처럼 DART_SYNC_SECRET으로 대체할 수 있다. 둘 다 없으면 401이다.
- `src/scripts/bulk-sync.ts`
  - 헤더 없이 `POST /api/dart/search`를 호출하고 있었다(fail-open이라 동작하던 것).
  - `Authorization: Bearer ${DART_SYNC_SECRET}`를 추가하고, 키가 없으면 실행 전에 종료한다.
- 테스트 51개 추가
  - `src/__tests__/lib/auth/bearerSecret.test.ts`
  - `src/__tests__/app/api/secretAuthRoutes.test.ts`

### debugger: 문제 없음, 수정 없음
- 인증이 DB·외부 호출보다 먼저 실행된다.
- `grep -rnE "return true|NODE_ENV.*development" src/app/api` 결과는 0건이다.
- 검증 결과
  - tsc: 통과
  - lint: 0 errors, 기존 경고 1개(`src/lib/naver/sync.ts:221`)
  - test: 22 suites, 366 tests 통과
  - build: 통과

## 결정 사항 (2026-12-03, 사용자 확정)

| 항목 | 결정 | 이유 |
|---|---|---|
| 운영 환경변수 | `CRON_SECRET`만 둔다. `DART_SYNC_SECRET`은 등록하지 않는다 | 지금은 운영에서 수동 동기화나 시드를 할 일이 없다 |
| 관리자·DART 라우트 4개 | 운영에서 닫아 둔다(항상 401) | 필요 없는 쓰기 경로를 열어 둘 이유가 없다. 변경 전에는 키가 없으면 누구나 호출할 수 있었을 가능성이 크다 |
| `GET /api/dart/search` | 인증 없이 연다 | 비로그인 사용자도 검색할 수 있게 하려는 의도다. DB 쓰기는 없다 |
| `cron/sync/logs` 키 | 지금 구조(`CRON_SECRET` 우선, 없으면 `DART_SYNC_SECRET`)를 유지한다 | 운영에는 `CRON_SECRET`이 있어 DART 키는 거부된다. 운영에서 동작 차이가 없다 |
| 관리자 라우트를 `CRON_SECRET`으로 여는 방식 | 쓰지 않는다 | 크론 키와 관리자 키를 일부러 분리했고, 테스트도 분리를 확인한다 |

### 운영 동작 (`CRON_SECRET`만 있는 상태)

| 라우트 | 사용하는 키 | 운영 결과 |
|---|---|---|
| `GET /api/cron/sync`, `GET /api/cron/news` | CRON_SECRET (Vercel이 자동으로 붙임) | 정상 동작 |
| `GET /api/cron/sync/logs` | CRON_SECRET | Bearer 키가 있어야 조회된다. 호출하는 곳은 없다 |
| `POST /api/admin/sync-news`, `POST /api/admin/seed-investments`, `POST /api/dart/sync`, `POST /api/dart/search` | DART_SYNC_SECRET | 항상 401 |
| `GET /api/dart/search` | 없음 | 공개 |

### 나중에 운영에서 수동 동기화가 필요해지면 (기업 추가, 데이터 확장 단계)
1. Vercel Production에 `DART_SYNC_SECRET`을 등록한다. `CRON_SECRET`과 다른 값을 쓴다.
2. 다시 배포한다. 환경변수는 다음 배포부터 적용된다.
3. 호출할 때 헤더를 `Authorization: Bearer <DART_SYNC_SECRET>`로 붙인다.
4. 코드는 바꾸지 않아도 된다.

## 남은 일
1. 커밋·PR, 배포 후 크론이 정상인지 확인한다(다음날 `sync_logs`나 Vercel 로그로 확인).
2. 비교에 `===`를 쓰므로 timing-safe가 아니다. ChatFutsal과 같은 수준이고 위험은 낮다.
3. 로컬 개발에서도 키 없이는 401이다. bulk-sync는 `DART_SYNC_SECRET=... npx tsx src/scripts/bulk-sync.ts`로 실행한다.
