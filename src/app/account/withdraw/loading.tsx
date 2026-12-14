// 회원 탈퇴 화면 로딩 (미리보기 조회 중). page.tsx와 같은 폭·여백으로 자리만 잡는다.
const BLOCK = "animate-pulse rounded bg-(--navy-800)";
const CARD_CLASS =
  "rounded-xl border border-(--card-border) bg-(--card-bg) p-4 sm:p-5";

export default function WithdrawLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6 sm:py-12"
    >
      <span className="sr-only">불러오는 중</span>
      <div aria-hidden="true">
        <div className={`${BLOCK} h-7 w-32`} />
        <div className={`${BLOCK} mt-2 h-4 w-64 max-w-full`} />

        <div className="mt-6 space-y-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className={CARD_CLASS}>
              <div className={`${BLOCK} h-4 w-28`} />
              <div className={`${BLOCK} mt-3 h-3.5 w-full`} />
              <div className={`${BLOCK} mt-2 h-3.5 w-5/6`} />
              <div className={`${BLOCK} mt-2 h-3.5 w-2/3`} />
            </div>
          ))}
        </div>

        <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <div className={`${BLOCK} h-10 w-full rounded-md sm:w-20`} />
          <div className={`${BLOCK} h-10 w-full rounded-md sm:w-24`} />
        </div>
      </div>
    </div>
  );
}
