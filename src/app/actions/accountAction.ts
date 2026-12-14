'use server';

// 회원 탈퇴 (docs/기능명세서-회원탈퇴.md 5·6절)
// - 대상 uid는 오직 auth.getUser() 결과에서 가져온다. 폼·인자의 userId는 읽지 않는다.
// - 각 단계는 다시 실행해도 결과가 같다. 되돌릴 수 없는 계정 삭제(deleteUser)는 맨 마지막에 둔다.
// - 기능 플래그(ACCOUNT_WITHDRAWAL_ENABLED)가 꺼져 있으면 두 함수 모두 거부한다.

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/src/lib/supabase/server';
import { createAdminClient } from '@/src/lib/supabase/admin';
import { isAccountWithdrawalEnabled } from '@/src/lib/account/flags';
import {
  chunk,
  planWithdrawal,
  validateWithdrawalInput,
  withdrawalBlockReason,
  withdrawFailure,
  WITHDRAWAL_ERROR,
  type PlanFile,
  type WithdrawalReason,
  type WithdrawState,
} from '@/src/lib/account/withdrawal';
import { latestRetainUntilKst } from '@/src/lib/retention/policy';
import { pickEmbeddedProgram } from '@/src/lib/application/deadline';

type ActionResult<T = null> =
  | { success: true; data: T }
  | { success: false; error: string };

export type WithdrawalPreview =
  | {
      status: 'ok';
      draftCount: number;
      submittedCount: number;
      lastRetainUntil: string | null; // KST 'YYYY-MM-DD'
    }
  | { status: 'blocked'; reason: 'org_member'; orgName: string };

// 타입·초기 상태는 클라이언트도 import하는 withdrawal.ts에 둔다('use server' 파일은 async 함수만 export 가능)
export type { WithdrawState, WithdrawalErrorCode } from '@/src/lib/account/withdrawal';

const BUCKET_NAME = 'applications';
const REMOVE_CHUNK_SIZE = 100;
const LIST_PAGE_SIZE = 1000;
// `${uid}/` → `${uid}/{applicationId}/` → `${uid}/{applicationId}/{fieldKey}/` 3단
// (업로드 경로: `${user.id}/${applicationId}/${safeFieldKey}/${timestamp}_${name}`)
const LIST_MAX_DEPTH = 3;
const ORG_NAME_FALLBACK = '소속 기관';
const PREVIEW_LOAD_ERROR =
  '탈퇴 정보를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.';

/** 재인증 전용 anon 클라이언트. 쿠키·저장소를 건드리지 않는다 */
function createReauthClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error('Supabase 환경변수가 설정되지 않았습니다.');
  }
  return createSupabaseClient(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

/**
 * 재인증으로 생긴 세션을 정리한다 (실패·차단 경로용)
 * - signInWithPassword가 auth.sessions에 새 세션(refresh token)을 만든다. 탈퇴가 끝나지 않으면
 *   이 세션이 남으므로 그 세션만 폐기한다.
 * - scope는 반드시 'local'. 기본값 'global'은 사용자의 모든 세션(쿠키 로그인 포함)을 끊는다.
 * - 이 클라이언트는 persistSession:false라 쿠키·저장소에 영향이 없다. 정리 실패는 무시한다.
 */
async function discardReauthSession(reauth: SupabaseClient): Promise<void> {
  try {
    const { error } = await reauth.auth.signOut({ scope: 'local' });
    if (error) console.warn('[withdrawAccount] reauth signOut', error.status);
  } catch (e) {
    console.warn('[withdrawAccount] reauth signOut', e);
  }
}

/**
 * 재인증 오류 분류
 * - invalid_credentials만 비밀번호 불일치로 본다(400이어도 다른 코드면 일반 오류)
 * - 429(over_request_rate_limit 등)는 요청 과다
 */
function classifyReauthError(err: unknown): 'password_mismatch' | 'rate_limited' | 'generic' {
  const { status, code } = (err ?? {}) as { status?: number; code?: string };
  if (code === 'invalid_credentials') return 'password_mismatch';
  if (status === 429) return 'rate_limited';
  return 'generic';
}

/** 운영기관 소속 확인 (RLS에 기대지 않게 admin 클라이언트로 조회) */
async function fetchOrgMemberships(
  admin: SupabaseClient,
  userId: string,
): Promise<{ data: Array<{ org_id: string }> } | { error: unknown }> {
  const { data, error } = await admin
    .from('org_members')
    .select('org_id')
    .eq('user_id', userId);
  if (error) return { error };
  return { data: (data ?? []) as Array<{ org_id: string }> };
}

/** applications 버킷 `${userId}/` 아래 객체 경로 전체 (3단 재귀, 페이지 단위) */
async function listUserObjects(
  admin: SupabaseClient,
  userId: string,
): Promise<string[]> {
  const bucket = admin.storage.from(BUCKET_NAME);
  const paths: string[] = [];

  async function walk(prefix: string, depth: number): Promise<void> {
    for (let offset = 0; ; offset += LIST_PAGE_SIZE) {
      const { data, error } = await bucket.list(prefix, {
        limit: LIST_PAGE_SIZE,
        offset,
      });
      if (error) throw error;
      const entries = data ?? [];
      for (const entry of entries) {
        const path = `${prefix}/${entry.name}`;
        // Storage list에서 폴더는 id가 null
        if (entry.id === null || entry.id === undefined) {
          if (depth < LIST_MAX_DEPTH) await walk(path, depth + 1);
          else console.warn('[withdrawAccount] 예상보다 깊은 폴더는 건너뜀', depth);
        } else {
          paths.push(path);
        }
      }
      if (entries.length < LIST_PAGE_SIZE) break;
    }
  }

  await walk(userId, 1);
  return paths;
}

/**
 * 탈퇴 화면 안내용 미리보기
 * - 운영기관 구성원이면 blocked
 * - 아니면 작성 중/제출 지원서 건수와 가장 늦은 보관 만료일
 */
export async function getWithdrawalPreview(): Promise<
  ActionResult<WithdrawalPreview>
> {
  if (!isAccountWithdrawalEnabled()) {
    return { success: false, error: WITHDRAWAL_ERROR.disabled };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { success: false, error: WITHDRAWAL_ERROR.session_expired };
  }

  try {
    const admin = createAdminClient();

    const memberships = await fetchOrgMemberships(admin, user.id);
    if ('error' in memberships) {
      console.error('[getWithdrawalPreview] org_members', memberships.error);
      return { success: false, error: PREVIEW_LOAD_ERROR };
    }
    if (withdrawalBlockReason(memberships.data) === 'org_member') {
      const { data: org, error: orgError } = await admin
        .from('organizations')
        .select('name')
        .eq('id', memberships.data[0].org_id)
        .maybeSingle();
      if (orgError) console.error('[getWithdrawalPreview] organizations', orgError);
      const orgName =
        typeof org?.name === 'string' && org.name.trim()
          ? org.name
          : ORG_NAME_FALLBACK;
      return {
        success: true,
        data: { status: 'blocked', reason: 'org_member', orgName },
      };
    }

    // programs RLS(공개 여부)에 따라 마감일이 빠지지 않도록 admin으로 조회하고 user_id로 한정한다
    const { data: apps, error: appsError } = await admin
      .from('applications')
      .select('id, is_complete, programs(deadline)')
      .eq('user_id', user.id);
    if (appsError) {
      console.error('[getWithdrawalPreview] applications', appsError);
      return { success: false, error: PREVIEW_LOAD_ERROR };
    }

    type Row = {
      id: string;
      is_complete: boolean | null;
      programs: { deadline: string | null } | { deadline: string | null }[] | null;
    };
    const rows = (apps ?? []) as Row[];
    const submitted = rows.filter((r) => r.is_complete === true);

    return {
      success: true,
      data: {
        status: 'ok',
        draftCount: rows.length - submitted.length,
        submittedCount: submitted.length,
        lastRetainUntil: latestRetainUntilKst(
          submitted.map((r) => pickEmbeddedProgram(r.programs)?.deadline ?? null),
        ),
      },
    };
  } catch (e) {
    console.error('[getWithdrawalPreview]', e);
    return { success: false, error: PREVIEW_LOAD_ERROR };
  }
}

/**
 * 회원 탈퇴 (useActionState용)
 * FormData: password, confirm_ack("on"), reason(선택, WITHDRAWAL_REASONS 중 하나 또는 빈 값)
 * 성공하면 쿠키 세션을 지우고 { ok: true } 반환. 이동은 클라이언트가 window.location.replace('/withdrawn')로 한다.
 */
export async function withdrawAccount(
  _prev: WithdrawState,
  formData: FormData,
): Promise<WithdrawState> {
  const fail = withdrawFailure;

  if (!isAccountWithdrawalEnabled()) {
    return fail('disabled');
  }

  // 1. 로그인 확인 (대상 uid의 유일한 출처)
  const supabase = await createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError || !user) {
    return fail('session_expired');
  }
  const uid = user.id;

  // 2. 입력 검증
  const input = validateWithdrawalInput(formData);
  if (!input.ok) return fail(input.code);

  // 비밀번호로 재인증할 수 없는 계정(이메일 없음)
  if (!user.email) {
    console.error('[withdrawAccount] 이메일 없는 계정은 비밀번호 재인증 불가');
    return fail('generic');
  }

  // 3. 재인증 - 쿠키를 건드리지 않는 별도 클라이언트
  let reauth: SupabaseClient;
  let reauthUserId: string | undefined;
  try {
    reauth = createReauthClient();
    const { data: signIn, error: signInError } =
      await reauth.auth.signInWithPassword({
        email: user.email,
        password: input.password,
      });
    if (signInError) {
      // 실패한 로그인은 세션을 만들지 않으므로 정리할 것이 없다
      const kind = classifyReauthError(signInError);
      if (kind !== 'password_mismatch') {
        const { status, code } = signInError as { status?: number; code?: string };
        console.error('[withdrawAccount] reauth', status, code);
      }
      return fail(kind);
    }
    reauthUserId = signIn?.user?.id;
  } catch (e) {
    console.error('[withdrawAccount] reauth', e);
    return fail('generic');
  }

  // 4~10. 실패·차단으로 끝나면 재인증 세션을 폐기한다.
  // 성공하면 deleteUser가 그 사용자의 세션을 모두 지우므로 따로 정리하지 않는다.
  const result =
    reauthUserId === uid
      ? await runWithdrawal(uid, input.reason)
      : (console.error('[withdrawAccount] reauth user mismatch'), fail('generic'));
  if (!result.ok) {
    await discardReauthSession(reauth);
    return result;
  }

  // 11. 쿠키 세션 정리. 사용자가 이미 없어 서버가 거부해도 무시한다
  try {
    await supabase.auth.signOut({ scope: 'local' });
  } catch (e) {
    console.error('[withdrawAccount] signOut', e);
  }

  // 12. 이동은 클라이언트가 하드 내비게이션으로 한다
  return { ok: true, error: '', code: null };
}

/** 재인증 확인 뒤의 차단 확인·수집·삭제·계정 삭제·로그 (withdrawAccount 내부용) */
async function runWithdrawal(
  uid: string,
  reason: WithdrawalReason | null,
): Promise<WithdrawState> {
  const fail = withdrawFailure;
  try {
    const admin = createAdminClient();

    // 4. 차단 조건 (운영기관 구성원)
    const memberships = await fetchOrgMemberships(admin, uid);
    if ('error' in memberships) {
      console.error('[withdrawAccount] org_members', memberships.error);
      return fail('generic');
    }
    if (withdrawalBlockReason(memberships.data) !== null) {
      return fail('blocked');
    }

    // 5. 수집
    const { data: apps, error: appsError } = await admin
      .from('applications')
      .select('id, is_complete')
      .eq('user_id', uid);
    if (appsError) {
      console.error('[withdrawAccount] applications', appsError);
      return fail('generic');
    }
    const applications = (apps ?? []) as Array<{
      id: string;
      is_complete: boolean | null;
    }>;

    let files: PlanFile[] = [];
    if (applications.length > 0) {
      const { data: fileRows, error: filesError } = await admin
        .from('application_files')
        .select('id, application_id, storage_path')
        .in(
          'application_id',
          applications.map((a) => a.id),
        );
      if (filesError) {
        console.error('[withdrawAccount] application_files', filesError);
        return fail('generic');
      }
      files = (fileRows ?? []) as PlanFile[];
    }

    let storageObjects: string[];
    try {
      storageObjects = await listUserObjects(admin, uid);
    } catch (e) {
      console.error('[withdrawAccount] storage list', e);
      return fail('generic');
    }

    // 6. 삭제 계획
    const plan = planWithdrawal({
      userId: uid,
      applications,
      files,
      storageObjects,
    });

    // 6-1. 삭제 직전 재확인: 그 uid의 지원서 전체를 다시 읽는다 (경합 1).
    // 수집(5) 뒤 Storage list 전에 다른 탭에서 새 지원서를 만들고 첨부를 올리면 그 첨부는
    // storageObjects에만 있고 protectedPaths에는 없다. 그래서 draft id만 다시 보면 놓친다.
    // - 처음 수집 때 없던 지원서가 생겼으면(draft든 제출이든) 중단한다.
    //   새 draft도 중단하는 이유: 그 첨부가 이미 삭제 후보이고, 아래 Storage 삭제 전에 제출될 수
    //   있으며, 남겨 두면 deleteUser가 applications_draft_requires_user에 막혀 첨부만 지워진
    //   반쪽 상태가 된다. 재시도하면 새 계획이 제출본을 보호한다.
    // - draft였던 것이 제출로 바뀌었으면 중단한다.
    // - 그 사이 사라진 draft는 이미 없으므로 대상에서만 뺀다.
    // 경합 2(범위 밖): 이 재확인 이후 Storage remove 사이에 draft가 제출되면 여전히 그 첨부를
    // 지울 수 있다. 앱 쪽 조회로는 닫을 수 없고 DB 잠금(행 잠금·advisory lock)이나
    // 제출 경로의 탈퇴 진행 표시 확인이 필요하다.
    const { data: current, error: recheckError } = await admin
      .from('applications')
      .select('id, is_complete')
      .eq('user_id', uid);
    if (recheckError) {
      console.error('[withdrawAccount] applications recheck', recheckError);
      return fail('generic');
    }
    const currentApps = (current ?? []) as Array<{
      id: string;
      is_complete: boolean | null;
    }>;
    const collectedIds = new Set(applications.map((a) => a.id));
    const planDraftSet = new Set(plan.draftAppIds);
    if (currentApps.some((r) => !collectedIds.has(r.id))) {
      console.error('[withdrawAccount] 수집 뒤 새 지원서가 생김, 중단');
      return fail('generic');
    }
    if (currentApps.some((r) => planDraftSet.has(r.id) && r.is_complete === true)) {
      console.error('[withdrawAccount] draft가 수집 뒤 제출됨, 중단');
      return fail('generic');
    }
    const draftAppIds = currentApps
      .filter((r) => planDraftSet.has(r.id))
      .map((r) => r.id);
    const draftAppSet = new Set(draftAppIds);
    const draftFileIds = files
      .filter((f) => draftAppSet.has(f.application_id))
      .map((f) => f.id);

    // 7. Storage 삭제 (100개 단위). 오류면 여기서 멈춘다 - DB와 계정은 그대로
    for (const batch of chunk(plan.pathsToRemove, REMOVE_CHUNK_SIZE)) {
      const { error: removeError } = await admin.storage
        .from(BUCKET_NAME)
        .remove(batch);
      if (removeError) {
        console.error('[withdrawAccount] storage remove', removeError);
        return fail('generic');
      }
    }

    // 8. draft 삭제: 첨부 행 → 지원서 행.
    // 첨부 행은 재확인한 draft 지원서에 속한 것만 지운다(제출 지원서 첨부 행은 보존).
    // 지원서 행은 조건(is_complete가 true 아님)을 다시 걸어 그 사이 제출된 지원서를 보호한다
    if (draftFileIds.length > 0) {
      const { error: fileDeleteError } = await admin
        .from('application_files')
        .delete()
        .in('id', draftFileIds)
        .in('application_id', draftAppIds);
      if (fileDeleteError) {
        console.error('[withdrawAccount] application_files delete', fileDeleteError);
        return fail('generic');
      }
    }
    if (draftAppIds.length > 0) {
      const { error: appDeleteError } = await admin
        .from('applications')
        .delete()
        .in('id', draftAppIds)
        .eq('user_id', uid)
        // is_complete가 null인 draft도 지운다(planWithdrawal·CHECK 제약과 같은 기준).
        // eq(false)면 null 행이 남아 deleteUser가 applications_draft_requires_user에 막힌다
        .not('is_complete', 'is', true);
      if (appDeleteError) {
        console.error('[withdrawAccount] applications delete', appDeleteError);
        return fail('generic');
      }
    }

    // 9. 계정 하드 삭제 (user_consents CASCADE, applications.user_id·reviewer_id SET NULL)
    const { error: deleteUserError } = await admin.auth.admin.deleteUser(
      uid,
      false,
    );
    if (deleteUserError) {
      console.error('[withdrawAccount] deleteUser', deleteUserError);
      return fail('generic');
    }

    // 10. 탈퇴 로그 (개인정보 없음). 실패해도 탈퇴는 성공
    try {
      const { error: logError } = await admin
        .from('account_withdrawal_logs')
        .insert({
          drafts_deleted: draftAppIds.length,
          files_deleted: plan.pathsToRemove.length,
          submitted_retained: plan.submittedRetained,
          reason_code: reason,
        });
      if (logError) console.error('[withdrawAccount] log', logError);
    } catch (e) {
      console.error('[withdrawAccount] log', e);
    }
  } catch (e) {
    console.error('[withdrawAccount]', e);
    return fail('generic');
  }

  return { ok: true, error: '', code: null };
}
