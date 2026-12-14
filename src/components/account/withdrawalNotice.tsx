import Link from "next/link";
import { formatLegalDate } from "@/src/components/legal/legalDoc";

// 회원 탈퇴 ① 삭제·보관 안내 (기능명세서-회원탈퇴 6절). 문구는 명세 그대로 둔다.

interface WithdrawalNoticeProps {
  draftCount: number;
  submittedCount: number;
  /** 가장 늦은 파기 예정일 'YYYY-MM-DD'(KST). 없으면 null */
  lastRetainUntil: string | null;
}

const CARD_CLASS =
  "rounded-xl border border-(--card-border) bg-(--card-bg) p-4 sm:p-5";
const H2_CLASS = "text-sm sm:text-[15px] font-semibold text-(--text-primary)";
const LIST_CLASS =
  "mt-2 list-disc space-y-1 pl-5 text-xs sm:text-[13px] leading-relaxed text-(--text-secondary) marker:text-(--text-muted)";
const INLINE_LINK_CLASS =
  "font-medium text-(--brand-500) underline underline-offset-2 hover:text-(--brand-100) focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--brand-500)";

export function WithdrawalNotice({
  draftCount,
  submittedCount,
  lastRetainUntil,
}: WithdrawalNoticeProps) {
  const showRetainUntil = submittedCount > 0 && lastRetainUntil !== null;

  return (
    <div className="space-y-3">
      <section aria-labelledby="withdraw-delete-now" className={CARD_CLASS}>
        <h2 id="withdraw-delete-now" className={H2_CLASS}>
          바로 삭제되는 정보
        </h2>
        <ul className={LIST_CLASS}>
          <li>계정 정보(이메일, 이름, 비밀번호)</li>
          <li>
            작성 중인 지원서(임시저장 포함){" "}
            <strong className="font-semibold text-(--text-primary)">
              {draftCount}건
            </strong>
            과 첨부파일
          </li>
          <li>약관 동의 기록</li>
        </ul>
      </section>

      <section aria-labelledby="withdraw-retain" className={CARD_CLASS}>
        <h2 id="withdraw-retain" className={H2_CLASS}>
          일정 기간 보관한 뒤 파기하는 정보
        </h2>
        <ul className={LIST_CLASS}>
          <li>
            제출한 지원서{" "}
            <strong className="font-semibold text-(--text-primary)">
              {submittedCount}건
            </strong>
            과 첨부파일
          </li>
          <li>해당 공고의 모집 마감일로부터 6개월 동안 보관한 뒤 파기합니다.</li>
          <li>
            이 기간에는 운영기관이 심사와 결과 안내를 위해 열람할 수 있습니다.
          </li>
          {showRetainUntil && (
            <li>
              파기 예정일: 가장 늦은 날{" "}
              <strong className="font-semibold text-(--text-primary)">
                {formatLegalDate(lastRetainUntil)}
              </strong>
            </li>
          )}
        </ul>
      </section>

      <section
        aria-labelledby="withdraw-caution"
        className="rounded-xl border border-(--accent-rose)/30 bg-(--accent-rose)/8 p-4 sm:p-5"
      >
        <h2 id="withdraw-caution" className={H2_CLASS}>
          알아두세요
        </h2>
        <ul className={LIST_CLASS}>
          <li>탈퇴는 되돌릴 수 없습니다.</li>
          <li>같은 이메일로 다시 가입해도 이전 지원서를 불러올 수 없습니다.</li>
          <li>제출한 지원서는 탈퇴해도 지원이 철회되지 않습니다.</li>
          <li>
            보관 기간 중 삭제를 원하시면{" "}
            <Link href="/privacy#officer" className={INLINE_LINK_CLASS}>
              개인정보 보호책임자
            </Link>
            에게 이메일로 요청해주세요.
          </li>
        </ul>
      </section>
    </div>
  );
}
