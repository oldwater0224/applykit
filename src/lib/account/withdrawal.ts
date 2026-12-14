// 회원 탈퇴 순수 함수 (docs/기능명세서-회원탈퇴.md 5절)
// - 입력 검증, 삭제 계획 수립, 차단 판정, 화면과 공유하는 오류 코드·상태 타입
// - DB·Storage 호출 없음. accountAction.ts가 수집한 데이터를 받아 계산만 한다.
// - 클라이언트 컴포넌트도 import한다. 서버 전용 모듈(server-only, supabase admin 등)을 import하지 않는다.

export const WITHDRAWAL_REASONS = [
  'no_programs',
  'done_applying',
  'inconvenient',
  'privacy',
  'other_account',
  'other',
] as const;

export type WithdrawalReason = (typeof WITHDRAWAL_REASONS)[number];

// 화면과 액션이 같은 문구를 쓰도록 여기 둔다 (명세 6절 "오류" 표)
export const WITHDRAWAL_ERROR = {
  disabled: '현재 회원 탈퇴를 이용할 수 없습니다.',
  password_mismatch: '비밀번호가 올바르지 않습니다. 다시 입력해주세요.',
  rate_limited: '요청이 너무 많습니다. 잠시 후 다시 시도해주세요.',
  confirm_required: '탈퇴 안내 확인에 동의해주세요.',
  blocked: '지금은 탈퇴할 수 없습니다. 화면을 새로고침해 안내를 확인해주세요.',
  session_expired: '로그인이 만료되었습니다. 다시 로그인한 뒤 시도해주세요.',
  generic:
    '탈퇴를 처리하지 못했습니다. 잠시 후 다시 시도하거나 개인정보 보호책임자에게 이메일로 문의해주세요.',
  // 명세 표에 없는 입력 오류 (화면에서 버튼 비활성으로 대부분 막힌다)
  password_required: '비밀번호를 입력해주세요.',
  invalid_reason: '탈퇴 사유를 다시 선택해주세요.',
} as const;

/** 화면 분기용 오류 코드. WITHDRAWAL_ERROR의 키와 1:1 */
export type WithdrawalErrorCode = keyof typeof WITHDRAWAL_ERROR;

/** withdrawAccount(useActionState) 상태. error는 화면 문구(하위 호환), code는 분기용 */
export type WithdrawState = {
  ok: boolean;
  error: string;
  code: WithdrawalErrorCode | null;
};

/** useActionState 초기 상태 (클라이언트에서 import 가능) */
export const initialWithdrawState: WithdrawState = {
  ok: false,
  error: '',
  code: null,
};

/** 코드로 실패 상태를 만든다 (문구는 WITHDRAWAL_ERROR에서) */
export function withdrawFailure(code: WithdrawalErrorCode): WithdrawState {
  return { ok: false, error: WITHDRAWAL_ERROR[code], code };
}

export function isWithdrawalReason(value: unknown): value is WithdrawalReason {
  return (
    typeof value === 'string' &&
    (WITHDRAWAL_REASONS as readonly string[]).includes(value)
  );
}

// FormData와 같은 모양의 입력 (테스트에서 Map 등으로 대체 가능)
export interface FormLike {
  get(name: string): FormDataEntryValue | null;
}

export type WithdrawalInputResult =
  | { ok: true; password: string; reason: WithdrawalReason | null }
  | {
      ok: false;
      error: string;
      code: 'confirm_required' | 'password_required' | 'invalid_reason';
    };

/**
 * 탈퇴 폼 입력 검증
 * - confirm_ack 는 체크박스 값 "on" 이어야 한다
 * - password 는 비어 있지 않은 문자열 (앞뒤 공백도 비밀번호 일부일 수 있어 trim하지 않는다)
 * - reason 은 비어 있거나 WITHDRAWAL_REASONS 중 하나
 * - userId 같은 다른 필드는 읽지 않는다 (대상 uid는 오직 getUser 결과)
 */
export function validateWithdrawalInput(form: FormLike): WithdrawalInputResult {
  if (form.get('confirm_ack') !== 'on') {
    return {
      ok: false,
      error: WITHDRAWAL_ERROR.confirm_required,
      code: 'confirm_required',
    };
  }

  const password = form.get('password');
  if (typeof password !== 'string' || password.length === 0) {
    return {
      ok: false,
      error: WITHDRAWAL_ERROR.password_required,
      code: 'password_required',
    };
  }

  const rawReason = form.get('reason');
  if (rawReason === null || rawReason === '') {
    return { ok: true, password, reason: null };
  }
  if (!isWithdrawalReason(rawReason)) {
    return {
      ok: false,
      error: WITHDRAWAL_ERROR.invalid_reason,
      code: 'invalid_reason',
    };
  }
  return { ok: true, password, reason: rawReason };
}

export interface PlanApplication {
  id: string;
  is_complete: boolean | null;
}

export interface PlanFile {
  id: string;
  application_id: string;
  storage_path: string;
}

export interface WithdrawalPlanInput {
  userId: string;
  // 본인(user_id = userId) 지원서만 넘긴다
  applications: PlanApplication[];
  // 위 지원서들의 application_files
  files: PlanFile[];
  // Storage applications 버킷의 `${userId}/` 아래 객체 전체 경로
  storageObjects: string[];
}

export interface WithdrawalPlan {
  draftAppIds: string[];
  draftFileIds: string[];
  pathsToRemove: string[];
  submittedRetained: number;
}

// `${userId}/` 아래의 정상 경로인지 (상위 경로 이동·빈 세그먼트 거부)
function isOwnedPath(path: string, prefix: string): boolean {
  if (!path.startsWith(prefix) || path.length === prefix.length) return false;
  return path
    .slice(prefix.length)
    .split('/')
    .every((seg) => seg !== '' && seg !== '.' && seg !== '..');
}

/**
 * 삭제 계획
 * - 판정 기준은 is_complete (status 아님). null은 작성 중으로 본다
 * - pathsToRemove = (draft 첨부 경로 ∪ `${userId}/` 아래 Storage 객체) − 제출 지원서 첨부 경로
 * - `${userId}/`로 시작하지 않는 경로는 어떤 경우에도 넣지 않는다
 */
export function planWithdrawal(input: WithdrawalPlanInput): WithdrawalPlan {
  const { userId } = input;
  if (typeof userId !== 'string' || userId.trim() === '' || userId.includes('/')) {
    throw new Error('잘못된 사용자 ID입니다.');
  }
  const prefix = `${userId}/`;

  const draftAppIds: string[] = [];
  const submittedAppIds = new Set<string>();
  for (const app of input.applications) {
    if (app.is_complete === true) submittedAppIds.add(app.id);
    else draftAppIds.push(app.id);
  }
  const draftSet = new Set(draftAppIds);

  const draftFileIds: string[] = [];
  const candidates = new Set<string>();
  const protectedPaths = new Set<string>();

  for (const file of input.files) {
    if (submittedAppIds.has(file.application_id)) {
      protectedPaths.add(file.storage_path);
    } else if (draftSet.has(file.application_id)) {
      draftFileIds.push(file.id);
      candidates.add(file.storage_path);
    }
    // 목록에 없는 지원서의 파일은 건드리지 않는다
  }

  for (const path of input.storageObjects) candidates.add(path);

  const pathsToRemove = [...candidates]
    .filter((p) => isOwnedPath(p, prefix) && !protectedPaths.has(p))
    .sort();

  return {
    draftAppIds,
    draftFileIds,
    pathsToRemove,
    submittedRetained: submittedAppIds.size,
  };
}

export type WithdrawalBlockReason = 'org_member';

/**
 * 셀프 탈퇴 차단 판정 (1차: 운영기관 구성원이면 admin·member 모두 차단, 결정 D2)
 */
export function withdrawalBlockReason(
  orgMemberships: ReadonlyArray<unknown> | null | undefined,
): WithdrawalBlockReason | null {
  return orgMemberships && orgMemberships.length > 0 ? 'org_member' : null;
}

/** 배열을 size개씩 나눈다 (Storage remove 100개 단위) */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  if (!Number.isInteger(size) || size <= 0) throw new RangeError('size must be > 0');
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
