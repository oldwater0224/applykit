"use client";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import type { WithdrawalErrorCode } from "@/src/lib/account/withdrawal";
import { WithdrawErrorAlert } from "./withdrawErrorAlert";

// 회원 탈퇴 ④ 최종 확인 (기능명세서-회원탈퇴 6절)
// - 기본 포커스는 [취소]. Radix AlertDialog가 열릴 때 Cancel에 포커스를 준다.
// - [탈퇴하기]는 AlertDialogAction이 아닌 일반 버튼이다. Action은 누르는 즉시 닫혀서
//   처리 중 표시와 실패 오류를 다이얼로그 안에 보여 줄 수 없기 때문이다.
// - 처리 중에는 닫을 수 없다(취소·ESC·바깥 클릭 무시).
// - 처리 중 버튼은 disabled 대신 aria-disabled로 막는다. disabled로 바꾸면 누른 버튼에 있던
//   포커스가 body로 빠져서, 실패 후 다시 시도하려면 처음부터 탭을 옮겨야 한다.
//   aria-disabled는 포커스를 그대로 두므로 실패하면 같은 버튼에서 바로 다시 시도할 수 있다.

interface WithdrawConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  draftCount: number;
  /** 서버 액션 처리 중 */
  pending: boolean;
  /** 탈퇴 성공 후 /withdrawn 으로 이동하는 중 */
  done: boolean;
  /** 이번 시도의 오류 문구. 없으면 빈 문자열 */
  error: string;
  /** 이번 시도의 오류 코드. 오류 아래 붙는 행동(로그인·새로고침)을 고른다 */
  errorCode: WithdrawalErrorCode | null;
  onConfirm: () => void;
  /** 닫힐 때 포커스를 어디로 돌릴지 정한다 (트리거가 없어 기본 동작은 body로 빠진다) */
  onCloseAutoFocus?: (event: Event) => void;
}

const BUTTON_BASE =
  "inline-flex h-10 w-full items-center justify-center rounded-md px-4 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 sm:w-auto";

export function WithdrawConfirmDialog({
  open,
  onOpenChange,
  draftCount,
  pending,
  done,
  error,
  errorCode,
  onConfirm,
  onCloseAutoFocus,
}: WithdrawConfirmDialogProps) {
  const busy = pending || done;

  function handleOpenChange(next: boolean) {
    if (!next && busy) return;
    onOpenChange(next);
  }

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent
        onEscapeKeyDown={(e) => {
          if (busy) e.preventDefault();
        }}
        onCloseAutoFocus={onCloseAutoFocus}
        className="max-w-[calc(100%-2rem)] border-(--card-border) bg-(--navy-900) p-5 text-(--text-primary) sm:max-w-md sm:p-6"
      >
        <AlertDialogHeader className="text-left">
          <AlertDialogTitle className="text-base sm:text-lg font-semibold text-(--text-primary)">
            정말 탈퇴하시겠어요?
          </AlertDialogTitle>
          <AlertDialogDescription className="text-xs sm:text-[13px] leading-relaxed text-(--text-secondary)">
            계정과 작성 중인 지원서 {draftCount}건이 바로 삭제됩니다. 이 작업은
            되돌릴 수 없습니다.
          </AlertDialogDescription>
        </AlertDialogHeader>

        {error && !busy && (
          <WithdrawErrorAlert
            id="withdraw-dialog-error"
            message={error}
            code={errorCode}
          />
        )}

        {/* 상태 알림 영역은 항상 두고 내용만 바꿔야 스크린리더가 읽는다 */}
        <p
          role="status"
          className={cn(
            "text-xs sm:text-[13px] text-(--text-muted)",
            !busy && "sr-only",
          )}
        >
          {done
            ? "탈퇴가 처리되었습니다. 이동하고 있습니다."
            : pending
              ? "탈퇴를 처리하고 있습니다. 창을 닫지 말아주세요."
              : ""}
        </p>

        <AlertDialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <AlertDialogCancel
            aria-disabled={busy || undefined}
            onClick={(e) => {
              // 처리 중에는 닫지 않는다 (handleOpenChange에서도 한 번 더 막는다)
              if (busy) e.preventDefault();
            }}
            className={cn(
              BUTTON_BASE,
              "border border-(--card-border) bg-transparent text-(--text-secondary) hover:bg-(--navy-800) hover:text-(--text-primary) focus-visible:outline-(--brand-500) aria-disabled:hover:bg-transparent aria-disabled:hover:text-(--text-secondary)",
            )}
          >
            취소
          </AlertDialogCancel>
          <button
            type="button"
            onClick={() => {
              if (busy) return;
              onConfirm();
            }}
            aria-disabled={busy || undefined}
            className={cn(
              BUTTON_BASE,
              "bg-(--accent-rose) text-white hover:bg-(--accent-rose)/85 focus-visible:outline-(--accent-rose) aria-disabled:hover:bg-(--accent-rose)",
            )}
          >
            {busy ? "처리 중..." : "탈퇴하기"}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
