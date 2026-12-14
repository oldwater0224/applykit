import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PageTitle } from "@/src/components/layout/pageTitle";
import { createClient } from "@/src/lib/supabase/server";
import { isAccountWithdrawalEnabled } from "@/src/lib/account/flags";

// 내 계정 (기능명세서-회원탈퇴 6절). 로그인 확인은 proxy가 맡는다.
// "회원 탈퇴" 영역: 기능 플래그가 켜져 있으면 탈퇴 화면으로 가는 버튼을, 꺼져 있으면
// 개인정보 보호책임자에게 이메일로 요청하는 방법을 안내한다(처리방침 "개인정보 보호책임자" 항목과 같은 경로).
export const metadata: Metadata = {
  title: "내 계정 | ApplyKit",
  robots: { index: false, follow: false },
};

const CARD_CLASS =
  "rounded-xl border border-(--card-border) bg-(--card-bg) p-4 sm:p-5";
const H2_CLASS = "text-sm sm:text-[15px] font-semibold text-(--text-primary)";
const INLINE_LINK_CLASS =
  "font-medium text-(--brand-500) underline underline-offset-2 hover:text-(--brand-100) focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--brand-500)";

export default async function AccountPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // proxy가 먼저 막지만, 세션이 그 사이 끊긴 경우를 대비한다
  if (!user) redirect("/login?redirect=/account");

  const rawName: unknown = user.user_metadata?.name;
  const name =
    typeof rawName === "string" && rawName.trim() ? rawName.trim() : null;
  const withdrawalEnabled = isAccountWithdrawalEnabled();

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
      <PageTitle title="내 계정" />

      <div className="mt-6 space-y-3">
        <section aria-labelledby="account-info-title" className={CARD_CLASS}>
          <h2 id="account-info-title" className={H2_CLASS}>
            계정 정보
          </h2>
          <dl className="mt-3 divide-y divide-(--card-border) text-xs sm:text-[13px]">
            <div className="flex flex-col gap-0.5 py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:gap-4">
              <dt className="shrink-0 text-(--text-muted) sm:w-20">이메일</dt>
              <dd className="min-w-0 break-all text-(--text-primary)">
                {user.email ?? "-"}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5 py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:gap-4">
              <dt className="shrink-0 text-(--text-muted) sm:w-20">이름</dt>
              <dd className="min-w-0 break-all text-(--text-primary)">
                {name ?? "-"}
              </dd>
            </div>
          </dl>
        </section>

        <nav aria-label="내 계정 바로가기" className={CARD_CLASS}>
          <ul className="text-xs sm:text-[13px]">
            <li>
              <Link
                href="/applications"
                className="flex h-10 items-center justify-between rounded-md px-2 -mx-2 font-medium text-(--text-secondary) transition-colors hover:bg-(--navy-800) hover:text-(--text-primary) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--brand-500)"
              >
                내 지원서
                <span aria-hidden="true" className="text-(--text-muted)">
                  &rsaquo;
                </span>
              </Link>
            </li>
          </ul>
        </nav>

        <section
          aria-labelledby="account-withdraw-title"
          className={CARD_CLASS}
        >
          <h2 id="account-withdraw-title" className={H2_CLASS}>
            회원 탈퇴
          </h2>
          {withdrawalEnabled ? (
            <>
              <p className="mt-1 text-xs sm:text-[13px] leading-relaxed text-(--text-secondary)">
                탈퇴하면 계정과 작성 중인 지원서가 바로 삭제되며 되돌릴 수
                없습니다. 제출한 지원서는 모집 마감일로부터 6개월 동안 보관한 뒤
                파기합니다.
              </p>
              <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Link
                  href="/account/withdraw"
                  className="inline-flex h-10 items-center justify-center rounded-md border border-(--accent-rose)/40 px-4 text-sm font-medium text-(--dash-negative-text) transition-colors hover:bg-(--accent-rose)/12 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent-rose)"
                >
                  회원 탈퇴
                </Link>
              </div>
            </>
          ) : (
            <p className="mt-1 text-xs sm:text-[13px] leading-relaxed text-(--text-secondary)">
              회원 탈퇴는{" "}
              <Link href="/privacy#officer" className={INLINE_LINK_CLASS}>
                개인정보 보호책임자
              </Link>
              에게 이메일로 요청할 수 있습니다.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
