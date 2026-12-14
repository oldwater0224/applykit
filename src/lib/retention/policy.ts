// 제출 지원서 보유기간 정책 (회원 탈퇴 안내, #73 자동 파기에서 함께 쓴다)
// - 기준: 공고의 모집 마감일(programs.deadline)이 속한 KST 날짜 + 6개월
// - 월말 보정: 더한 달에 같은 날짜가 없으면 그 달의 마지막 날 (8/31 → 2/28, 윤년이면 2/29)
// - 실행 환경 TZ와 무관하다 (kst.ts 규칙: Date.UTC / getUTC*만 사용)

import { KST_OFFSET_MS, parseDeadlineMs } from '@/src/lib/datetime/kst';

export const SUBMITTED_RETENTION_MONTHS = 6;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function daysInMonth(year: number, month0: number): number {
  return new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
}

/**
 * 모집 마감일 → 보관 만료일(KST 'YYYY-MM-DD')
 * - 문자열 해석은 parseDeadlineMs 규칙과 같다
 *   ('YYYY-MM-DD'는 KST 그날, 오프셋 없는 일시는 KST, 오프셋/Z 있는 값은 그 시각)
 * - 해석할 수 없는 값이면 RangeError
 */
export function retainUntilKst(deadline: string | Date): string {
  const ms =
    deadline instanceof Date ? deadline.getTime() : parseDeadlineMs(deadline);
  if (ms === null || !Number.isFinite(ms)) {
    throw new RangeError('마감일을 해석할 수 없습니다.');
  }

  const kst = new Date(ms + KST_OFFSET_MS);
  const totalMonth0 = kst.getUTCMonth() + SUBMITTED_RETENTION_MONTHS;
  const year = kst.getUTCFullYear() + Math.floor(totalMonth0 / 12);
  const month0 = totalMonth0 % 12;
  const day = Math.min(kst.getUTCDate(), daysInMonth(year, month0));

  return `${year}-${pad2(month0 + 1)}-${pad2(day)}`;
}

/**
 * 여러 마감일 중 가장 늦은 보관 만료일. null·해석 불가 값은 건너뛴다. 없으면 null
 * ('YYYY-MM-DD'는 사전순 비교가 날짜순과 같다)
 */
export function latestRetainUntilKst(
  deadlines: ReadonlyArray<string | null | undefined>,
): string | null {
  let latest: string | null = null;
  for (const d of deadlines) {
    if (!d) continue;
    let value: string;
    try {
      value = retainUntilKst(d);
    } catch {
      continue;
    }
    if (latest === null || value > latest) latest = value;
  }
  return latest;
}
