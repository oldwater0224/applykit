import Link from "next/link";

// 회원 탈퇴 불가 안내 (운영기관 구성원, 기능명세서-회원탈퇴 5·6절). 폼은 보여 주지 않는다.

const INLINE_LINK_CLASS =
  "font-medium text-(--brand-500) underline underline-offset-2 hover:text-(--brand-100) focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--brand-500)";

export function WithdrawBlocked({ orgName }: { orgName: string }) {
  return (
    <section
      aria-labelledby="withdraw-blocked-title"
      className="rounded-xl border border-(--card-border) bg-(--card-bg) p-4 sm:p-6"
    >
      <h2
        id="withdraw-blocked-title"
        className="text-sm sm:text-[15px] font-semibold text-(--text-primary)"
      >
        지금은 탈퇴할 수 없습니다
      </h2>
      <p className="mt-2 text-xs sm:text-[13px] leading-relaxed text-(--text-secondary)">
        {orgName} 운영기관 계정입니다. 운영기관 계정은{" "}
        <Link href="/privacy#officer" className={INLINE_LINK_CLASS}>
          개인정보 보호책임자
        </Link>
        에게 이메일로 탈퇴를 요청해주세요.
      </p>

      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Link
          href="/account"
          className="inline-flex h-10 items-center justify-center rounded-md border border-(--card-border) px-4 text-sm font-medium text-(--text-secondary) transition-colors hover:bg-(--navy-800) hover:text-(--text-primary) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--brand-500)"
        >
          내 계정으로 돌아가기
        </Link>
      </div>
    </section>
  );
}
