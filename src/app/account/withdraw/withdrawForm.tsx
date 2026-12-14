"use client";

import Link from "next/link";
import {
  startTransition,
  useActionState,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { withdrawAccount } from "@/src/app/actions/accountAction";
import {
  initialWithdrawState,
  type WithdrawalReason,
  type WithdrawState,
} from "@/src/lib/account/withdrawal";
import { WithdrawConfirmDialog } from "@/src/components/account/withdrawConfirmDialog";
import { WithdrawErrorAlert } from "@/src/components/account/withdrawErrorAlert";
import { cn } from "@/lib/utils";

// 회원 탈퇴 ② 사유(선택) + ③ 비밀번호·확인 체크 + ④ 최종 확인 다이얼로그 (기능명세서-회원탈퇴 6절)
// - [탈퇴하기]는 확인 체크와 비밀번호 입력 전에는 비활성
// - 폼 제출(Enter 포함)은 바로 서버로 가지 않고 먼저 다이얼로그를 연다.
//   다이얼로그에서 확인하면 form.requestSubmit()으로 다시 제출해 액션을 호출한다.
// - form action 대신 onSubmit + startTransition으로 호출한다. React 19의 form action은
//   끝나면 폼을 초기화해서, 비밀번호 오류 뒤 체크·사유 선택까지 지워지기 때문이다.
// - 실패하면 다이얼로그 안에 오류를 보여 준다. 단 비밀번호 오류는 다이얼로그 안에서 고칠 수 없으므로
//   다이얼로그를 닫고(파생 상태) 비밀번호 입력란에 aria-invalid를 걸고 포커스를 옮긴다.

const ERROR_ID = "withdraw-error";

// 화면 선택지와 사유 코드는 1:1 (명세 10절). Record로 두어 코드가 늘면 tsc가 잡는다.
const REASON_LABEL: Record<WithdrawalReason, string> = {
  no_programs: "지원할 공고가 없어요",
  done_applying: "지원을 마쳤어요",
  inconvenient: "사용하기 불편해요",
  privacy: "개인정보가 걱정돼요",
  other_account: "다른 계정으로 이용할게요",
  other: "기타",
};
const REASON_CODES = Object.keys(REASON_LABEL) as WithdrawalReason[];

const CARD_CLASS =
  "rounded-xl border border-(--card-border) bg-(--card-bg) p-4 sm:p-5";
const H2_CLASS = "text-sm sm:text-[15px] font-semibold text-(--text-primary)";
const HELP_CLASS = "mt-1 text-xs sm:text-[12px] text-(--text-muted)";
const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--brand-500)";

export function WithdrawForm({ draftCount }: { draftCount: number }) {
  const [state, formAction, pending] = useActionState(
    withdrawAccount,
    initialWithdrawState,
  );
  const formRef = useRef<HTMLFormElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const openButtonRef = useRef<HTMLButtonElement>(null);
  const [password, setPassword] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  // 다이얼로그를 열 때의 state. 이 값과 같으면 지난 시도의 오류이므로 숨긴다(파생 상태).
  const [seenState, setSeenState] = useState<WithdrawState>(initialWithdrawState);
  // 비밀번호 오류 뒤 사용자가 다시 입력하기 시작한 시점의 state. 같으면 aria-invalid를 푼다.
  const [passwordEditedFor, setPasswordEditedFor] =
    useState<WithdrawState | null>(null);

  const done = state.ok;
  const isNewResult = !done && state !== seenState;
  const error = isNewResult ? state.error : "";
  const errorCode = isNewResult ? state.code : null;
  const passwordMismatch = errorCode === "password_mismatch";
  const passwordInvalid = passwordMismatch && passwordEditedFor !== state;
  // 비밀번호 오류면 다이얼로그를 닫는다. effect에서 setState하지 않고 파생 값으로 처리한다.
  const dialogOpen = confirmOpen && !passwordMismatch;
  const canSubmit = acknowledged && password.length > 0 && !pending && !done;

  // 성공하면 하드 내비게이션으로 react-query·zustand·Supabase 세션을 모두 비운다
  useEffect(() => {
    if (state.ok) window.location.replace("/withdrawn");
  }, [state.ok]);

  function openConfirm() {
    if (!canSubmit) return;
    setSeenState(state);
    setConfirmOpen(true);
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // Enter 키 제출도 다이얼로그를 거친다
    if (!dialogOpen) {
      openConfirm();
      return;
    }
    if (pending || done) return;
    const formData = new FormData(e.currentTarget);
    startTransition(() => formAction(formData));
  }

  // 다이얼로그에는 트리거가 없어서 Radix 기본 동작으로는 닫힐 때 포커스가 body로 빠진다.
  // 비밀번호 오류면 비밀번호 입력란으로, 그 밖에는 다이얼로그를 연 [탈퇴하기]로 돌려준다.
  function handleDialogCloseAutoFocus(event: Event) {
    if (done) return;
    event.preventDefault();
    if (passwordMismatch) {
      passwordRef.current?.focus();
      passwordRef.current?.select();
      return;
    }
    openButtonRef.current?.focus();
  }

  return (
    <>
      <form
        ref={formRef}
        onSubmit={handleSubmit}
        noValidate
        aria-label="회원 탈퇴"
        className="space-y-3"
      >
        <section aria-labelledby="withdraw-reason-title" className={CARD_CLASS}>
          <fieldset>
            <legend id="withdraw-reason-title" className={H2_CLASS}>
              탈퇴 사유 <span className="font-normal text-(--text-muted)">(선택)</span>
            </legend>
            <p className={HELP_CLASS}>
              응답은 서비스 개선에만 쓰며 계정 정보와 연결하지 않습니다.
            </p>
            <div className="mt-3 grid gap-1 sm:grid-cols-2">
              {REASON_CODES.map((code) => (
                <label
                  key={code}
                  className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-md px-2 text-xs sm:text-[13px] text-(--text-secondary) transition-colors hover:bg-(--navy-800) has-checked:text-(--text-primary)"
                >
                  <input
                    type="radio"
                    name="reason"
                    value={code}
                    className="size-4 shrink-0 accent-(--brand-500)"
                  />
                  {REASON_LABEL[code]}
                </label>
              ))}
            </div>
          </fieldset>
        </section>

        <section aria-labelledby="withdraw-confirm-title" className={CARD_CLASS}>
          <h2 id="withdraw-confirm-title" className={H2_CLASS}>
            본인 확인
          </h2>

          <div className="mt-3">
            <label
              htmlFor="withdraw-password"
              className="block text-xs sm:text-[13px] font-medium text-(--text-secondary)"
            >
              비밀번호
            </label>
            <input
              ref={passwordRef}
              id="withdraw-password"
              type="password"
              name="password"
              autoComplete="current-password"
              required
              aria-required="true"
              aria-invalid={passwordInvalid || undefined}
              aria-describedby={passwordInvalid ? ERROR_ID : undefined}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (passwordMismatch) setPasswordEditedFor(state);
              }}
              className="mt-1.5 h-10 w-full rounded-md border border-(--navy-700) aria-invalid:border-(--accent-rose) bg-(--navy-800) px-3 text-sm text-(--text-primary) outline-none placeholder:text-(--text-muted) focus-visible:border-(--brand-500) focus-visible:ring-2 focus-visible:ring-(--brand-500)/30"
            />
          </div>

          <label className="mt-4 flex cursor-pointer items-start gap-2.5 text-xs sm:text-[13px] leading-relaxed text-(--text-secondary)">
            <input
              type="checkbox"
              name="confirm_ack"
              required
              aria-required="true"
              checked={acknowledged}
              onChange={(e) => setAcknowledged(e.target.checked)}
              className="mt-0.5 size-4 shrink-0 accent-(--accent-rose)"
            />
            <span>
              위 안내를 확인했으며, 탈퇴하면 계정과 작성 중인 지원서가 바로
              삭제되고 복구할 수 없다는 것에 동의합니다.
            </span>
          </label>
        </section>

        {error && !dialogOpen && (
          <WithdrawErrorAlert id={ERROR_ID} message={error} code={errorCode} />
        )}

        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
          <Link
            href="/account"
            className={cn(
              "inline-flex h-10 items-center justify-center rounded-md border border-(--card-border) px-4 text-sm font-medium text-(--text-secondary) transition-colors hover:bg-(--navy-800) hover:text-(--text-primary)",
              FOCUS_RING,
            )}
          >
            취소
          </Link>
          <button
            ref={openButtonRef}
            type="button"
            onClick={openConfirm}
            disabled={!canSubmit}
            className="inline-flex h-10 items-center justify-center rounded-md bg-(--accent-rose) px-4 text-sm font-medium text-white transition-colors hover:bg-(--accent-rose)/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent-rose) disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-(--accent-rose)"
          >
            탈퇴하기
          </button>
        </div>
        {!canSubmit && !pending && !done && (
          <p className="text-right text-xs sm:text-[12px] text-(--text-muted)">
            비밀번호를 입력하고 확인 항목에 체크하면 탈퇴할 수 있습니다.
          </p>
        )}
      </form>

      <WithdrawConfirmDialog
        open={dialogOpen}
        onOpenChange={setConfirmOpen}
        draftCount={draftCount}
        pending={pending}
        done={done}
        error={error}
        errorCode={errorCode}
        onConfirm={() => formRef.current?.requestSubmit()}
        onCloseAutoFocus={handleDialogCloseAutoFocus}
      />
    </>
  );
}
