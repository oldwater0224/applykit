import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageTitle } from "@/src/components/layout/pageTitle";
import { WithdrawalNotice } from "@/src/components/account/withdrawalNotice";
import { WithdrawBlocked } from "@/src/components/account/withdrawBlocked";
import { isAccountWithdrawalEnabled } from "@/src/lib/account/flags";
import { getWithdrawalPreview } from "@/src/app/actions/accountAction";
import { WithdrawForm } from "./withdrawForm";

// 회원 탈퇴 (기능명세서-회원탈퇴 6절). 로그인 확인은 proxy가 맡고, 재동의 게이트에서는 빠진다.
// 기능 플래그가 꺼져 있으면 경로 자체가 없는 것처럼 404를 돌려준다.
export const metadata: Metadata = {
  title: "회원 탈퇴 | ApplyKit",
  robots: { index: false, follow: false },
};

// 플래그 판정이 쿠키 읽기보다 먼저라서, 빌드 때 플래그가 꺼져 있으면 404가 정적으로 굳을 수 있다.
// 요청마다 플래그와 건수를 다시 읽도록 동적 렌더링을 강제한다.
export const dynamic = "force-dynamic";

export default async function WithdrawPage() {
  if (!isAccountWithdrawalEnabled()) notFound();

  const preview = await getWithdrawalPreview();

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
      <PageTitle
        title="회원 탈퇴"
        description="탈퇴하기 전에 삭제되는 정보와 보관되는 정보를 확인해주세요."
      />

      <div className="mt-6">
        {!preview.success ? (
          <div
            role="alert"
            className="rounded-xl border border-(--accent-rose)/30 bg-(--accent-rose)/12 p-4 text-xs sm:text-[13px] leading-relaxed text-(--dash-negative-text)"
          >
            <p>{preview.error}</p>
            <Link
              href="/account"
              className="mt-2 inline-block font-medium text-(--text-primary) underline underline-offset-2 focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--brand-500)"
            >
              내 계정으로 돌아가기
            </Link>
          </div>
        ) : preview.data.status === "blocked" ? (
          <WithdrawBlocked orgName={preview.data.orgName} />
        ) : (
          <div className="space-y-3">
            <WithdrawalNotice
              draftCount={preview.data.draftCount}
              submittedCount={preview.data.submittedCount}
              lastRetainUntil={preview.data.lastRetainUntil}
            />
            <WithdrawForm draftCount={preview.data.draftCount} />
          </div>
        )}
      </div>
    </div>
  );
}
