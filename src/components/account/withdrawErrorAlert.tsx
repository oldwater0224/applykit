"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { WithdrawalErrorCode } from "@/src/lib/account/withdrawal";
import { cn } from "@/lib/utils";

// 회원 탈퇴 오류 안내 (기능명세서-회원탈퇴 6절 "오류")
// - 문구는 서버가 돌려준 state.error를 그대로 쓰고, code에 따라 다음 행동을 붙인다.
//   session_expired → 로그인 링크, blocked → 새로고침 버튼. 나머지는 문구만.
// - 다이얼로그 안과 폼 아래에서 같은 모양으로 쓴다.

// proxy가 비로그인 사용자를 보낼 때와 같은 파라미터(redirect=경로)를 쓴다
export const WITHDRAW_LOGIN_HREF = "/login?redirect=/account/withdraw";

const ACTION_CLASS =
  "mt-2 inline-flex min-h-8 items-center font-medium text-(--text-primary) underline underline-offset-2 focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--brand-500)";

interface WithdrawErrorAlertProps {
  id?: string;
  message: string;
  code: WithdrawalErrorCode | null;
  className?: string;
}

export function WithdrawErrorAlert({
  id,
  message,
  code,
  className,
}: WithdrawErrorAlertProps) {
  const router = useRouter();

  return (
    <div
      id={id}
      role="alert"
      className={cn(
        "rounded-md border border-(--accent-rose)/30 bg-(--accent-rose)/12 p-3 text-xs sm:text-[13px] leading-relaxed text-(--dash-negative-text)",
        className,
      )}
    >
      <p>{message}</p>
      {code === "session_expired" && (
        <Link href={WITHDRAW_LOGIN_HREF} className={ACTION_CLASS}>
          다시 로그인
        </Link>
      )}
      {code === "blocked" && (
        // 서버 컴포넌트(page)가 미리보기를 다시 읽어 탈퇴 불가 안내로 바뀌게 한다
        <button
          type="button"
          onClick={() => router.refresh()}
          className={ACTION_CLASS}
        >
          새로고침
        </button>
      )}
    </div>
  );
}
