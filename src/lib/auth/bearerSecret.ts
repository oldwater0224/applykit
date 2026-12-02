// ============================================================
// 공유 비밀키 Bearer 인증 (크론·관리자 API 라우트용)
//
// fail-closed: 비밀키가 설정되지 않았으면 어떤 요청도 통과시키지 않는다.
// 예전 라우트는 "키가 없으면 개발 환경"으로 보고 통과시켰는데(fail-open),
// 배포 환경에서 환경변수가 빠지면 누구나 동기화·시드를 실행할 수 있었다.
//
// Vercel Cron은 CRON_SECRET이 설정돼 있으면
// `Authorization: Bearer <CRON_SECRET>` 헤더를 붙여 호출한다.
// ============================================================

import { NextResponse } from "next/server";

/** 비밀키가 있고 Authorization 헤더가 정확히 `Bearer <secret>`일 때만 true */
export function isBearerAuthorized(
  authHeader: string | null | undefined,
  secret: string | null | undefined
): boolean {
  if (!secret || secret.trim() === "") return false;
  return authHeader === `Bearer ${secret}`;
}

/** 크론 라우트용 비밀키. CRON_SECRET이 없으면 수동 실행용 DART_SYNC_SECRET을 쓴다. */
export function getCronSecret(): string | undefined {
  return process.env.CRON_SECRET || process.env.DART_SYNC_SECRET || undefined;
}

/** 관리자·DART 동기화 라우트용 비밀키 */
export function getAdminSecret(): string | undefined {
  return process.env.DART_SYNC_SECRET || undefined;
}

export function unauthorizedResponse() {
  return NextResponse.json({ error: "unauthorized" }, { status: 401 });
}

/**
 * 인증 실패면 401 응답을, 통과면 null을 반환한다.
 * 사용: `const denied = requireBearerSecret(request, getCronSecret()); if (denied) return denied;`
 */
export function requireBearerSecret(
  request: Request,
  secret: string | null | undefined
): NextResponse | null {
  if (!isBearerAuthorized(request.headers.get("authorization"), secret)) {
    return unauthorizedResponse();
  }
  return null;
}
