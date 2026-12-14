import type { Metadata } from "next";
import Link from "next/link";
import { WithdrawnSignOut } from "@/src/components/account/withdrawnSignOut";
import { FocusHeading } from "./focusHeading";

// 회원 탈퇴 완료 (기능명세서-회원탈퇴 6절). 공개 경로이며 검색에 노출하지 않는다.
// 건수·이메일은 보여 주지 않고 쿼리 파라미터로도 받지 않는다.
// 경로를 /account 아래에 두지 않는 이유: proxy의 보호 경로 판정이 startsWith라서다.
// 페이지는 서버 컴포넌트로 두고, 브라우저 세션 정리만 작은 클라이언트 컴포넌트가 맡는다.
export const metadata: Metadata = {
  title: "탈퇴 완료 | ApplyKit",
  robots: { index: false, follow: false },
};

const BUTTON_BASE =
  "inline-flex h-10 items-center justify-center rounded-md px-4 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--brand-500)";

export default function WithdrawnPage() {
  return (
    <section
      aria-labelledby="withdrawn-title"
      className="flex min-h-[60vh] items-center justify-center px-4 py-10"
    >
      <WithdrawnSignOut />
      <div className="w-full max-w-2xl">
        <div className="rounded-xl border border-(--card-border) bg-(--card-bg) p-6 sm:p-8">
          <FocusHeading id="withdrawn-title">탈퇴가 완료되었습니다</FocusHeading>
          <p className="mt-3 text-center text-xs sm:text-[13px] leading-relaxed text-(--text-secondary)">
            계정과 작성 중인 지원서는 삭제되었습니다. 제출하신 지원서는 모집
            마감일로부터 6개월 뒤 파기됩니다.
          </p>

          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-center">
            <Link
              href="/privacy"
              className={`${BUTTON_BASE} border border-(--card-border) text-(--text-secondary) hover:bg-(--navy-800) hover:text-(--text-primary)`}
            >
              개인정보 처리방침
            </Link>
            <Link
              href="/"
              className={`${BUTTON_BASE} bg-(--brand-600) text-white hover:bg-(--brand-700)`}
            >
              홈으로
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
