'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/src/lib/supabase/server';
import type {
  CreateApplicationInput,
  UpdateApplicationInput,
  ApplicationStatus,
  Application,
  ApplicationWithProgram,
} from '@/src/types/applications';
import {
  checkProgramAcceptingApplications,
  dbRuleViolationMessage,
  pickEmbeddedProgram,
  PROGRAM_AVAILABILITY_ERROR,
} from '@/src/lib/application/deadline';
import { selectDraftFilePaths } from '@/src/lib/application/draftFiles';

// Server Action의 공통 응답 타입
// 디스크리미네이티드 유니온으로 success 플래그에 따라 타입이 좁혀짐
// 호출부에서 if (result.success)면 data 접근, else면 error 접근이 타입 안전
type ActionResult<T = null> =
  | { success: true; data: T }
  | { success: false; error: string };

// 첨부 Storage 버킷 이름 (applicationFileAction.ts와 동일)
const BUCKET_NAME = 'applications';

/**
 * 지원서 생성 (임시저장 포함)
 * - is_complete=false면 임시저장, true면 즉시 제출
 * - user_id는 반드시 서버에서 auth로 주입 (클라이언트 값 신뢰 X)
 * - 같은 프로그램에 중복 지원 방지
 */
export async function createApplication(
  input: CreateApplicationInput
): Promise<ActionResult<{ id: string }>> {
  const supabase = await createClient();

  // 1. 인증 확인 - 로그인하지 않은 사용자는 생성 불가
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: '로그인이 필요합니다.' };
  }

  // 2. 대상 공고 + 내 기존 지원서를 한 번에 조회
  // - 공고의 status/deadline은 마감 판정용 (클라이언트 판정은 신뢰하지 않음)
  // - applications 임베드는 user_id로 필터해 "내 지원서"만 가져옴 (중복 지원 확인용)
  //   임베드 필터라 지원서가 없어도 공고 row는 그대로 반환됨
  const { data: program, error: programError } = await supabase
    .from('programs')
    .select('id, status, deadline, applications(id)')
    .eq('id', input.program_id)
    .eq('applications.user_id', user.id)
    .maybeSingle();

  if (programError || !program) {
    if (programError) console.error('[createApplication] program', programError);
    return { success: false, error: PROGRAM_AVAILABILITY_ERROR.not_found };
  }

  // 3. 중복 지원 방지 - 같은 프로그램에 이미 지원서가 있으면 차단
  // (임시저장 중인 것도 포함. 기존 것을 수정해야 함)
  // 주의: 앱 레벨 체크라 동시 요청 race condition 가능 -
  // 나중에 DB에 UNIQUE(program_id, user_id) 제약 추가 권장
  const existing = Array.isArray(program.applications)
    ? program.applications
    : [];

  if (existing.length > 0) {
    return {
      success: false,
      error: '이미 해당 공고에 작성 중인 지원서가 있습니다.',
    };
  }

  // 4. 마감/모집 상태 확인 - 임시저장(is_complete=false)도 거부
  const availability = checkProgramAcceptingApplications(program, new Date());
  if (!availability.ok) {
    return {
      success: false,
      error: PROGRAM_AVAILABILITY_ERROR[availability.reason],
    };
  }

  // 5. 실제 insert
  // is_complete=true면 submitted_at과 status를 원자적으로 함께 세팅
  // 임시저장이면 status=draft, submitted_at=null 유지
  const isSubmitting = input.is_complete === true;
  const { data, error } = await supabase
    .from('applications')
    .insert({
      program_id: input.program_id,
      user_id: user.id,
      form_data: input.form_data,
      is_complete: isSubmitting,
      status: isSubmitting ? 'submitted' : 'draft',
      submitted_at: isSubmitting ? new Date().toISOString() : null,
    })
    .select('id')
    .single();

  if (error) {
    // DB 에러는 사용자에게 그대로 노출하지 않고 일반 메시지로 변환
    // 실제 에러는 서버 로그에만 남김 (디버깅용)
    console.error('[createApplication]', error);
    // 동시 요청으로 중복 확인을 지나친 경우 UNIQUE(program_id, user_id)가 막음
    if (error.code === '23505') {
      return {
        success: false,
        error: '이미 해당 공고에 작성 중인 지원서가 있습니다.',
      };
    }
    return {
      success: false,
      error: dbRuleViolationMessage(error) ?? '지원서 생성에 실패했습니다.',
    };
  }

  // 6. 캐시 무효화 - 목록 페이지와 프로그램 상세 페이지 모두 갱신 필요
  revalidatePath('/applications');
  revalidatePath(`/programs/${input.program_id}`);

  return { success: true, data: { id: data.id } };
}

/**
 * 지원서 수정 (임시저장/최종 제출 모두 처리)
 * - 본인 지원서만 수정 가능 (RLS + 앱 레벨 이중 체크)
 * - 이미 제출된(is_complete=true) 지원서는 수정 불가
 */
export async function updateApplication(
  id: string,
  input: UpdateApplicationInput
): Promise<ActionResult> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: '로그인이 필요합니다.' };
  }

  // 기존 지원서 조회 - 소유권/상태 확인용
  // program_id는 revalidatePath에서 필요해서 함께 가져옴
  // 공고 status/deadline은 마감 판정용 - 임베드로 같은 쿼리에서 가져옴
  const { data: existing, error: fetchError } = await supabase
    .from('applications')
    .select('id, user_id, is_complete, program_id, programs(status, deadline)')
    .eq('id', id)
    .single();

  if (fetchError || !existing) {
    return { success: false, error: '지원서를 찾을 수 없습니다.' };
  }

  // 소유권 검증 - 다른 사용자의 지원서 수정 차단
  // RLS가 이미 막지만, 앱 레벨에서도 체크
  if (existing.user_id !== user.id) {
    return { success: false, error: '수정 권한이 없습니다.' };
  }

  // 제출 완료된 지원서는 수정 금지
  // (비즈니스 요구사항에 따라 변경 가능 - 현재는 엄격하게 차단)
  if (existing.is_complete) {
    return { success: false, error: '제출된 지원서는 수정할 수 없습니다.' };
  }

  // 마감/모집 상태 확인 - 임시저장과 최종 제출 모두 거부
  // (인증 → 소유권 → 제출 여부 → 마감 순서. 앞선 검증의 에러 메시지는 그대로 유지)
  const availability = checkProgramAcceptingApplications(
    pickEmbeddedProgram(existing.programs),
    new Date(),
  );
  if (!availability.ok) {
    return {
      success: false,
      error: PROGRAM_AVAILABILITY_ERROR[availability.reason],
    };
  }

  // 업데이트 페이로드 구성
  // 전달된 필드만 반영하는 partial update 패턴
  const updatePayload: {
    form_data?: UpdateApplicationInput['form_data'];
    is_complete?: boolean;
    status?: ApplicationStatus;
    submitted_at?: string;
  } = {};

  if (input.form_data !== undefined) {
    updatePayload.form_data = input.form_data;
  }

  if (input.is_complete === true) {
    // 제출 처리 - 상태 전환과 제출 시각 기록을 원자적으로 묶음
    updatePayload.is_complete = true;
    updatePayload.status = 'submitted';
    updatePayload.submitted_at = new Date().toISOString();
  } else if (input.is_complete === false) {
    updatePayload.is_complete = false;
  }

  // status만 별도로 넘어온 경우 (예: 관리자 검토 상태 변경)
  // is_complete 처리 뒤에 와야 위의 status 세팅을 덮어쓸 수 있음
  if (input.status !== undefined && input.is_complete === undefined) {
    updatePayload.status = input.status;
  }

  const { error } = await supabase
    .from('applications')
    .update(updatePayload)
    .eq('id', id);

  if (error) {
    console.error('[updateApplication]', error);
    return {
      success: false,
      error: dbRuleViolationMessage(error) ?? '지원서 수정에 실패했습니다.',
    };
  }

  revalidatePath('/applications');
  revalidatePath(`/applications/${id}`);
  revalidatePath(`/programs/${existing.program_id}`);

  return { success: true, data: null };
}

// Storage 오류에서 로그용 코드만 추출 (message에는 경로가 들어갈 수 있어 쓰지 않음)
function storageErrorCode(error: unknown): string | null {
  if (!error) return null;
  const { statusCode, name } = error as { statusCode?: unknown; name?: unknown };
  return String(statusCode ?? name ?? 'unknown');
}

/**
 * 지원서 삭제
 * - 본인 지원서만 삭제 가능
 * - 제출된 지원서는 삭제 불가 (감사 추적 목적)
 * - 첨부 파일도 Storage에서 정리. 순서는 경로 확보 → DB 삭제 확인 → Storage 삭제
 *   (확인과 삭제 사이에 제출된 지원서의 파일을 지우지 않기 위해)
 * - 필요시 soft delete(cancelled 상태)로 전환 고려
 */
export async function deleteApplication(
  id: string
): Promise<ActionResult> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: '로그인이 필요합니다.' };
  }

  // 삭제 전 소유권/상태 확인
  const { data: existing, error: fetchError } = await supabase
    .from('applications')
    .select('id, user_id, is_complete, program_id')
    .eq('id', id)
    .single();

  if (fetchError || !existing) {
    return { success: false, error: '지원서를 찾을 수 없습니다.' };
  }

  if (existing.user_id !== user.id) {
    return { success: false, error: '삭제 권한이 없습니다.' };
  }

  // 제출 완료된 지원서는 물리 삭제 금지
  // 감사 추적을 위해 제출 이력은 보존해야 함
  // 작성 중(draft) 지원서는 공고 마감·종료 후에도 삭제 허용 - 지원자의 정리 동작이라 마감 확인 안 함 (#58 S6)
  if (existing.is_complete) {
    return {
      success: false,
      error: '제출된 지원서는 삭제할 수 없습니다.',
    };
  }

  // 1. 첨부 경로 확보 - 지원서를 지우면 application_files 행도 cascade로 사라짐
  // 조회에 실패하면 고아 파일이 남으므로 아무것도 지우지 않고 중단 (다시 시도 가능)
  const { data: files, error: filesError } = await supabase
    .from('application_files')
    .select('storage_path')
    .eq('application_id', id);

  if (filesError) {
    console.error('[deleteApplication] files', filesError.code);
    return { success: false, error: '지원서 삭제에 실패했습니다.' };
  }

  // 2. 본인의 작성 중 지원서일 때만 삭제하고, 실제로 지워진 행을 확인
  // is_complete는 nullable이고 null은 작성 중으로 본다 (accountAction의 탈퇴 처리와 같은 기준)
  const { data: deleted, error } = await supabase
    .from('applications')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id)
    .not('is_complete', 'is', true)
    .select('id');

  if (error) {
    console.error('[deleteApplication]', error);
    return {
      success: false,
      error: dbRuleViolationMessage(error) ?? '지원서 삭제에 실패했습니다.',
    };
  }

  // 위 확인 이후 제출됐거나 이미 지워진 경우 - Storage는 건드리지 않음
  if (deleted?.length !== 1) {
    return {
      success: false,
      error: '이미 제출되었거나 삭제된 지원서입니다.',
    };
  }

  // 3. Storage 정리 - 지원서는 이미 지워졌으므로 실패해도 성공으로 처리하고 로그만 남김
  // 오류 메시지에 경로가 들어갈 수 있어 코드와 건수만 기록
  // 인자 id는 대소문자가 다를 수 있어(uuid 비교는 통과) 경로 비교에는 DB의 id를 쓴다
  const paths = selectDraftFilePaths(
    (files ?? []).map((file) => file.storage_path),
    user.id,
    existing.id
  );
  if (paths.length > 0) {
    try {
      const { data: removed, error: storageError } = await supabase.storage
        .from(BUCKET_NAME)
        .remove(paths);
      // remove는 일부만 지워져도 에러가 없을 수 있어 건수로도 확인
      const removedCount = removed?.length ?? 0;
      if (storageError || removedCount < paths.length) {
        console.error('[deleteApplication] storage remove', {
          code: storageErrorCode(storageError),
          requested: paths.length,
          removed: removedCount,
        });
      }
    } catch (e) {
      console.error('[deleteApplication] storage remove', {
        code: storageErrorCode(e),
        requested: paths.length,
        removed: 0,
      });
    }
  }

  revalidatePath('/applications');
  revalidatePath(`/programs/${existing.program_id}`);

  return { success: true, data: null };
}
/**
 * 특정 프로그램의 지원서 목록 조회 (운영기관용)
 * - 운영기관이 자기 프로그램에 들어온 지원서를 모두 봄
 * - 본인 프로그램(같은 org_id)인지 검증 후 조회
 * - 지원자 정보(이메일, 이름)도 함께 가져와야 하지만,
 *   auth.users는 직접 join 불가 - 일단 user_id만 반환하고 표시 단계에서 처리
 */
export async function getProgramApplications(
  programId: string
): Promise<ActionResult<Application[]>> {
  const supabase = await createClient();

  // 1. 인증 확인
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: '로그인이 필요합니다.' };
  }

  // 2. 프로그램 소유권 확인 - 운영기관이 자기 프로그램인지
  // - programs.org_id를 가져와서 현재 사용자의 org_members와 비교
  // - 다른 기관 프로그램의 지원서를 보려는 시도 차단
  const { data: program, error: programError } = await supabase
    .from('programs')
    .select('id, org_id')
    .eq('id', programId)
    .single();

  if (programError || !program) {
    return { success: false, error: '프로그램을 찾을 수 없습니다.' };
  }

  // 현재 사용자가 해당 org에 속해 있는지 확인
  // org_members 테이블에 (user_id, org_id) 조합이 있어야 함
  const { data: membership } = await supabase
    .from('org_members')
    .select('role')
    .eq('user_id', user.id)
    .eq('org_id', program.org_id)
    .maybeSingle();

  if (!membership) {
    return { success: false, error: '권한이 없습니다.' };
  }

  // 3. 지원서 목록 조회
  // - 모든 지원서 (draft + submitted 모두) - 미완성 건수 표시 위해
  // - 최신 순 정렬
  const { data, error } = await supabase
    .from('applications')
    .select('*')
    .eq('program_id', programId)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('[getProgramApplications]', error);
    return { success: false, error: '지원서 목록 조회에 실패했습니다.' };
  }

  return { success: true, data: data || [] };
}
/**
 * 운영기관용 지원서 단건 조회 (상세 페이지)
 * - 운영기관이 자기 프로그램의 지원서를 상세 조회
 * - 권한 검증: applications.program_id가 자기 기관 프로그램인지
 * - 프로그램 정보 조인 (form_schema 포함) - 양식 렌더링에 필요
 *
 * useApplication(지원자용)과 구분되는 이유:
 * - 지원자 훅은 user_id 필터가 RLS에 의해 적용됨 (본인 것만 조회)
 * - 운영기관은 남의 지원서를 봄 - 멤버십 체크 방식이 다름
 * - 에러 메시지도 달라야 함 (운영기관에게 "권한 없음" 명시)
 */
export async function getApplicationForOperator(
  applicationId: string,
): Promise<ActionResult<ApplicationWithProgram>> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { success: false, error: '로그인이 필요합니다.' };
  }

  // 1. 지원서 + 프로그램 조인 조회
  // form_schema 포함 - 양식 렌더링에 필수
  const { data: application, error } = await supabase
    .from('applications')
    .select(
      `
      *,
      programs (
        id,
        title,
        deadline,
        org_id,
        form_schema
      )
      `,
    )
    .eq('id', applicationId)
    .single();

  if (error || !application) {
    return { success: false, error: '지원서를 찾을 수 없습니다.' };
  }

  // 2. 프로그램 참조 확인 - programs가 null이면 삭제된 공고
  const program = Array.isArray(application.programs)
    ? application.programs[0]
    : application.programs;

  if (!program) {
    return { success: false, error: '지원서가 속한 공고를 찾을 수 없습니다.' };
  }

  // 3. 운영기관 멤버십 검증 - 자기 기관 프로그램인지
  const { data: membership } = await supabase
    .from('org_members')
    .select('role')
    .eq('user_id', user.id)
    .eq('org_id', program.org_id)
    .maybeSingle();

  if (!membership) {
    return { success: false, error: '권한이 없습니다.' };
  }

  return { success: true, data: application as ApplicationWithProgram };
}