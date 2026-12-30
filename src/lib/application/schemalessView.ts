// 양식(form_schema)을 읽을 수 없는 지원서를 읽기 전용 화면용 데이터로 바꾸는 순수 함수
//
// 운영기관이 공고를 작성 중(draft)으로 되돌리면 RLS 때문에 지원자는 공고와 양식을 읽지 못한다.
// 답변(form_data)과 첨부는 본인 데이터라 읽을 수 있으므로 "답변 1", "답변 2" 같은 이름으로 보여 준다.
//
// - 반환값은 ApplicationReadOnlyView의 schema / value / files에 그대로 넘길 수 있다.
// - form_data의 키는 양식 필드의 내부 id라 화면에 쓰지 않는다.
//   기본 필드(name, email, phone)도 운영기관이 질문 제목을 바꿀 수 있어 제목을 추측하지 않는다.
// - jsonb는 키 순서를 보존하지 않으므로 번호는 실제 질문 순서와 다를 수 있다.
// - 빈 답변은 어떤 질문인지 알 수 없어 제외한다.

import type { ApplicationFile } from "@/src/types/applicationFile";
import type { ApplicationFormData } from "@/src/types/applications";
import type { FormField, FormSchema } from "@/src/types/form";

export const UNREADABLE_ANSWER = "표시할 수 없는 형식의 답변입니다";

const ATTACHMENTS_KEY = "attachments";

export interface SchemalessApplicationView {
  schema: FormSchema;
  value: ApplicationFormData;
  files: ApplicationFile[];
}

// 표시할 문자열. 빈 값이면 null
function formatAnswer(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value.trim() === "" ? null : value;
  if (typeof value === "number") return String(value);
  if (typeof value === "boolean") return value ? "예" : "아니요";
  if (Array.isArray(value)) {
    const items = value
      .map(formatAnswer)
      .filter((item): item is string => item !== null);
    return items.length > 0 ? items.join(", ") : null;
  }
  // 객체는 안에 내부 id가 있을 수 있어 내용을 그대로 출력하지 않는다
  return UNREADABLE_ANSWER;
}

export function buildSchemalessApplicationView(
  formData: unknown,
  files: readonly ApplicationFile[],
): SchemalessApplicationView {
  const isRecord =
    typeof formData === "object" && formData !== null && !Array.isArray(formData);
  const answers = (isRecord ? Object.values(formData) : [])
    .map(formatAnswer)
    .filter((answer): answer is string => answer !== null);

  const fields: FormField[] = [];
  const value: ApplicationFormData = {};
  answers.forEach((answer, index) => {
    const id = `answer-${index + 1}`;
    fields.push({ id, type: "textarea", label: `답변 ${index + 1}`, required: false });
    value[id] = answer;
  });

  // 첨부가 없어도 항목을 남겨 "첨부 파일 없음"으로 표시되게 한다
  fields.push({
    id: ATTACHMENTS_KEY,
    type: "file",
    label: "첨부 파일",
    required: false,
  });

  return {
    schema: { fields, version: 1 },
    value,
    files: files.map((file) => ({ ...file, field_key: ATTACHMENTS_KEY })),
  };
}
