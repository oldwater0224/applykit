# 약관 푸터 하단 고정 (sticky footer)

- 날짜: 2026-12-03
- 증상: programs 목록이 0~2개일 때 약관 푸터가 화면 중간에 뜨고, 그 아래 공간까지 푸터처럼 보였다.
- 원인
  - 루트 레이아웃 `src/app/layout.tsx`의 body가 flex column이 아니었고, main에 flex-1이 없었다.
  - 푸터 배경(`--navy-900`)과 페이지 배경(`--page-bg`)이 같은 색 `#0f172a`라서 빈 공간이 푸터처럼 보였다.
- 언제 생겼나: 67f5e3d에서 푸터를 추가할 때 레이아웃 구조를 바꾸지 않았다.
- 다른 페이지에서 안 보인 이유: `min-h-screen`이나 `min-h-[60vh]` 래퍼 때문에 가려졌을 뿐이다. programs만의 결함은 아니다.

## 변경 (ui-builder)
`src/app/layout.tsx` 두 줄만 바꿨다.
- body: `h-full` → `flex min-h-full flex-col`. html의 `h-full`은 유지했다.
- `<main>` → `<main className="flex-1">`

이 방법을 고른 이유
- 루트에서 한 번 고치면 모든 공개 페이지에 적용된다.
- `min-h-screen`(100vh)는 모바일 주소창 때문에 높이가 어긋날 수 있다.
- grid로 나누면 GNB나 Footer가 null을 반환하는 경로에서 배치가 어긋날 수 있다.
- `position: fixed`는 본문을 가린다.

배경색은 그대로 둔다(사용자 결정).

## 확인
- logic-builder: 변경 없음. 레이아웃 DOM이나 클래스에 의존하는 로직과 테스트가 없다.
- debugger: 회귀 없음.
  - tsc 통과
  - lint 0 errors, 기존 경고 1개
  - test 366 통과
  - build 통과
  - 코드상 /dashboard 셸(h-screen)과 GNB sticky가 그대로 동작한다.

## 남은 일
- 브라우저 확인이 남았다.
  - /programs에 목록이 적을 때 푸터가 하단에 붙는지(모바일 Safari 포함)
  - /dashboard에 이중 스크롤이 생기지 않는지
  - 긴 페이지에서 GNB sticky가 유지되는지
- 기존 이슈(범위 밖): /dashboard에서 `<main>`이 중첩된다(랜드마크 중복).
