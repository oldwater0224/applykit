"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/src/lib/supabase/server";
import { normalizeDeadlineForStorage } from "@/src/lib/datetime/kst";
import type {
  Program,
  CreateProgramData,
  UpdateProgramData,
} from "@/src/types/program";

// applicationAction.ts와 동일한 응답 패턴
// 디스크리미네이티드 유니온으로 호출부에서 타입 좁히기 가능
type ActionResult<T = null> =
  | { success: true; data: T }
  | { success: false; error: string };

const DEADLINE_REQUIRED_ERROR = "마감일을 입력해주세요.";

// Server Action 인자는 타입과 다른 값(null 등)이 올 수 있어 런타임에서 확인
function isBlankDeadline(value: unknown): boolean {
  return typeof value !== "string" || value.trim() === "";
}

/**
 * 특정 조직의 프로그램 목록 조회
 * - 운영기관 대시보드에서 "내 프로그램 목록" 용도
 */
export async function getPrograms(
  orgId: string,
): Promise<ActionResult<Program[]>> {
  const supabase = await createClient();

  // 로그인 확인 - Server Action은 RLS가 막지만 명시적 체크로 에러 메시지 개선
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "로그인이 필요합니다." };
  }

  const { data, error } = await supabase
    .from("programs")
    .select("*")
    .eq("org_id", orgId)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("[getPrograms]", error);
    return { success: false, error: "프로그램 목록 조회에 실패했습니다." };
  }

  return { success: true, data: data || [] };
}

/**
 * 특정 프로그램 단건 조회
 * - 프로그램 상세, 폼 빌더, 지원서 작성 페이지 공통 사용
 */

export async function getProgram(id: string): Promise<ActionResult<Program>> {
  const supabase = await createClient();

  // organizations 중첩 조회 - 기관명 표시용

  const { data, error } = await supabase
    .from("programs")
    .select("*,organizations(id,name)")
    .eq("id", id)
    .single();

  if (error) {
    console.error("[getProgram]", error);
    return { success: false, error: "프로그램을 찾을 수 없습니다." };
  }

  return { success: true, data };
}

/**
 * 프로그램 생성
 * - form_schema는 선택적. 보통 생성 직후엔 비어있고
 *   이후 폼 빌더에서 별도 저장하는 흐름
 */
export async function createProgram(
  orgId: string,
  programData: CreateProgramData,
): Promise<ActionResult<Program>> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "로그인이 필요합니다." };
  }

  // 마감일 필수 (#73 결정 6) - 보유기간 6개월의 기준일이라 비워 둘 수 없음
  if (isBlankDeadline(programData.deadline)) {
    return { success: false, error: DEADLINE_REQUIRED_ERROR };
  }

  // 마감일: datetime-local 값(오프셋 없음)은 KST로 해석해 UTC ISO로 저장
  // (그대로 보내면 timestamptz가 UTC로 해석해 9시간 늦게 저장됨)
  const deadline = normalizeDeadlineForStorage(programData.deadline);
  if (!deadline.ok) {
    return { success: false, error: "마감일 형식이 올바르지 않습니다." };
  }

  // jsonb 컬럼은 undefined를 보내면 Supabase가 혼동할 수 있으므로
  // 명시적으로 null 처리
  const { data, error } = await supabase
    .from("programs")
    .insert({
      org_id: orgId,
      title: programData.title,
      description: programData.description,
      status: programData.status || "active",
      slug: programData.slug,
      deadline: deadline.value ?? null,
      form_schema: programData.form_schema ?? null,
    })
    .select()
    .single();

  if (error) {
    console.error("[createProgram]", error);
    return { success: false, error: "프로그램 생성에 실패했습니다." };
  }

  revalidatePath("/dashboard/programs");

  return { success: true, data };
}

/**
 * 프로그램 수정
 * - 폼 빌더의 "폼 저장"도 이 함수로 form_schema만 업데이트
 * - partial update: 전달된 필드만 반영, undefined는 제거
 */
export async function updateProgram(
  updateData: UpdateProgramData,
): Promise<ActionResult<Program>> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "로그인이 필요합니다." };
  }

  // id는 WHERE 조건용이라 update 페이로드에서 분리
  const { id, ...fields } = updateData;

  // undefined 필드 제거 - Supabase에 undefined를 넘기면 동작이 예측 불가능
  // (null은 "값을 지워라"는 의도이므로 보존)
  const payload: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) {
      payload[key] = value;
    }
  }

  // 마감일 정규화 (createProgram과 동일 규칙). 미전달(undefined)이면 건드리지 않음
  // null·빈 값으로 지우는 것은 거부 (마감일 필수)
  if (fields.deadline !== undefined) {
    if (isBlankDeadline(fields.deadline)) {
      return { success: false, error: DEADLINE_REQUIRED_ERROR };
    }
    const deadline = normalizeDeadlineForStorage(fields.deadline);
    if (!deadline.ok) {
      return { success: false, error: "마감일 형식이 올바르지 않습니다." };
    }
    payload.deadline = deadline.value ?? null;
  }

  const { data, error } = await supabase
    .from("programs")
    .update(payload)
    .eq("id", id)
    .select()
    .single();

  if (error) {
    console.error("[updateProgram]", error);
    return { success: false, error: "프로그램 수정에 실패했습니다." };
  }

  revalidatePath("/dashboard/programs");
  revalidatePath(`/dashboard/programs/${id}`);

  return { success: true, data };
}

/**
 * 프로그램 삭제
 * - FK 제약에 따라 연관 applications도 영향받을 수 있음
 * - 추후 soft delete 고려
 */
export async function deleteProgram(id: string): Promise<ActionResult> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "로그인이 필요합니다." };
  }

  const { error } = await supabase.from("programs").delete().eq("id", id);

  if (error) {
    console.error("[deleteProgram]", error);
    return { success: false, error: "프로그램 삭제에 실패했습니다." };
  }

  revalidatePath("/dashboard/programs");

  return { success: true, data: null };
}
/**
 * 공개된 공고 목록 조회 (지원자용)
 * - draft를 뺀 active·closed 공고 (closed도 지원자에게 보여줌 - 다음 사업 예측용, #58 S8)
 * - RLS public_read_published(status in active, closed)와 같은 범위
 * - organizations 조인으로 기관명 함께 반환
 * - 마감일 빠른 순 정렬 (마감 임박한 공고가 위로)
 * - 로그인 불필요하지만 현재는 대시보드 안에서만 쓰므로 인증 체크 유지
 */
export async function getPublicPrograms(): Promise<ActionResult<Program[]>> {
  const supabase = await createClient();

  // 인증 체크 - 대시보드 내부 기능이라 유지
  // 추후 비회원 공개 접근 필요 시 이 체크만 제거하면 됨
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "로그인이 필요합니다." };
  }

  // draft를 뺀 공고 (active + closed)
  // deadline NULLS LAST - 마감일 없는 공고는 뒤로
  // deadline 있는 것끼리는 오름차순 (가까운 것부터)
  const { data, error } = await supabase
    .from("programs")
    .select("*")
    .neq("status", "draft")
    .order("deadline", { ascending: true, nullsFirst: false });
  

  if (error) {
    console.error("[getPublicPrograms]", error);
    return { success: false, error: "공고 목록 조회에 실패했습니다." };
  }

  return { success: true, data: data || [] };
}
