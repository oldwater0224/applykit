import {
  buildSchemalessApplicationView,
  UNREADABLE_ANSWER,
} from "@/src/lib/application/schemalessView";
import type { ApplicationFile } from "@/src/types/applicationFile";

const file = (id: string, fieldKey: string): ApplicationFile => ({
  id,
  application_id: "a1",
  field_key: fieldKey,
  file_name: `${id}.pdf`,
  storage_path: `u1/a1/${fieldKey}/${id}.pdf`,
  file_type: "application/pdf",
  size_bytes: 10,
  uploaded_at: "2026-12-01T00:00:00+00:00",
});

const answersOf = (formData: unknown) =>
  Object.values(buildSchemalessApplicationView(formData, []).value);

describe("buildSchemalessApplicationView", () => {
  it("답변에 번호 이름을 붙이고 내부 id는 양식·값 어디에도 남기지 않음", () => {
    const view = buildSchemalessApplicationView(
      { name: "홍길동", "_r_1_ab12cd34": "사업 소개\n둘째 줄" },
      [],
    );

    expect(view.schema.fields).toEqual([
      { id: "answer-1", type: "textarea", label: "답변 1", required: false },
      { id: "answer-2", type: "textarea", label: "답변 2", required: false },
      { id: "attachments", type: "file", label: "첨부 파일", required: false },
    ]);
    expect(view.value).toEqual({
      "answer-1": "홍길동",
      "answer-2": "사업 소개\n둘째 줄",
    });
    expect(JSON.stringify(view)).not.toContain("_r_1_ab12cd34");
  });

  it("빈 답변은 빼고 번호를 이어서 매김", () => {
    const view = buildSchemalessApplicationView(
      { a: "", b: "  ", c: null, d: undefined, e: [], f: ["", null], g: "답" },
      [],
    );
    expect(view.value).toEqual({ "answer-1": "답" });
  });

  it("숫자 0과 false는 빈 값이 아니며, 배열은 쉼표로 이음", () => {
    expect(answersOf({ a: 0, b: false, c: true, d: ["가", "", "나"] })).toEqual([
      "0",
      "아니요",
      "예",
      "가, 나",
    ]);
  });

  it("객체는 내용을 노출하지 않고 안내 문구로 바꿈", () => {
    expect(answersOf({ a: { secret_id: "x" }, b: ["가", { secret_id: "x" }] })).toEqual([
      UNREADABLE_ANSWER,
      `가, ${UNREADABLE_ANSWER}`,
    ]);
  });

  it.each([[null], [undefined], ["문자열"], [3], [["배열"]], [{}]])(
    "form_data가 %p이면 첨부 항목만 남김",
    (formData) => {
      const view = buildSchemalessApplicationView(formData, []);
      expect(view.schema.fields.map((f) => f.label)).toEqual(["첨부 파일"]);
      expect(view.value).toEqual({});
    },
  );

  it("여러 질문의 첨부를 한 항목으로 모으고 원본은 바꾸지 않음", () => {
    const files = [file("f1", "k1"), file("f2", "k2")];
    const view = buildSchemalessApplicationView({}, files);

    expect(view.files.map((f) => [f.id, f.field_key])).toEqual([
      ["f1", "attachments"],
      ["f2", "attachments"],
    ]);
    expect(files.map((f) => f.field_key)).toEqual(["k1", "k2"]);
  });
});
