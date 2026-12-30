"use client";

import { useRef } from "react";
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
import { useDeleteApplication } from "@/src/hooks/useApplication";

// 접수가 끝난 작성 중 지원서 삭제 확인 (#73 결정 7)
// - 구조는 회원 탈퇴 확인(withdrawConfirmDialog)과 같다: 기본 포커스는 [취소],
//   처리 중에는 닫히지 않고, 버튼은 포커스를 잃지 않도록 disabled 대신 aria-disabled로 막는다.
// - 카드(li) 밖에서 렌더링해야 한다. 포털이어도 React 이벤트는 부모로 올라가
//   대화상자 안의 클릭이 카드 이동을 일으킨다.

interface DeleteDraftDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  applicationId: string;
  /** 공고를 볼 수 없으면(비공개로 바뀐 경우 등) null */
  programTitle: string | null;
  /** 삭제 성공. 닫기는 이 컴포넌트가 onOpenChange(false)로 요청한다 */
  onDeleted: (applicationId: string) => void;
  /** 닫힐 때 포커스를 어디로 돌릴지 정한다 (트리거가 없어 기본 동작은 body로 빠진다) */
  onCloseAutoFocus: (event: Event) => void;
}

const BUTTON_BASE =
  "inline-flex h-10 w-full items-center justify-center rounded-md px-4 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 sm:w-auto";

export function DeleteDraftDialog({
  open,
  onOpenChange,
  applicationId,
  programTitle,
  onDeleted,
  onCloseAutoFocus,
}: DeleteDraftDialogProps) {
  const deleteApplication = useDeleteApplication();
  const pending = deleteApplication.isPending;
  // isPending은 다음 렌더에야 바뀌므로 빠른 두 번 클릭은 ref로 막는다
  const inFlight = useRef(false);

  function handleOpenChange(next: boolean) {
    if (!next && inFlight.current) return;
    // 지난 시도의 오류가 다음에 열 때 남지 않게 한다
    if (!next) deleteApplication.reset();
    onOpenChange(next);
  }

  async function handleDelete() {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      await deleteApplication.mutateAsync(applicationId);
      onDeleted(applicationId);
      onOpenChange(false);
    } catch (error) {
      // 화면 표시는 deleteApplication.error로 한다
      console.error("지원서 삭제 실패:", error);
    } finally {
      inFlight.current = false;
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent
        onCloseAutoFocus={onCloseAutoFocus}
        className="border-(--card-border) bg-(--navy-900) p-5 text-(--text-primary) sm:max-w-md sm:p-6"
      >
        <AlertDialogHeader className="text-left">
          <AlertDialogTitle className="text-base sm:text-lg font-semibold text-(--text-primary)">
            작성 중인 지원서를 삭제할까요?
          </AlertDialogTitle>
          <AlertDialogDescription className="text-xs sm:text-[13px] leading-relaxed break-words text-(--text-secondary)">
            {programTitle ? (
              <>
                <span className="font-medium text-(--text-primary)">{programTitle}</span>{" "}
                공고에
              </>
            ) : (
              "이 지원서에"
            )}{" "}
            작성하던 내용과 첨부 파일이 함께 삭제됩니다. 이 작업은 되돌릴 수
            없습니다.
          </AlertDialogDescription>
        </AlertDialogHeader>

        {deleteApplication.error && !pending && (
          <div
            role="alert"
            className="rounded-md border border-(--accent-rose)/30 bg-(--accent-rose)/12 p-3 text-xs sm:text-[13px] leading-relaxed text-(--dash-negative-text)"
          >
            삭제하지 못했습니다. {deleteApplication.error.message}
          </div>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel
            aria-disabled={pending || undefined}
            className={cn(
              BUTTON_BASE,
              "border border-(--card-border) bg-transparent text-(--text-secondary) hover:bg-(--navy-800) hover:text-(--text-primary) focus-visible:outline-(--brand-500)",
            )}
          >
            취소
          </AlertDialogCancel>
          <button
            type="button"
            onClick={handleDelete}
            aria-disabled={pending || undefined}
            className={cn(
              BUTTON_BASE,
              "bg-(--accent-rose) text-white hover:bg-(--accent-rose)/85 focus-visible:outline-(--accent-rose)",
            )}
          >
            {pending ? "삭제 중..." : "삭제"}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
