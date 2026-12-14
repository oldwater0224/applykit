import { render, screen } from "@testing-library/react";
import {
  ApplicationsTable,
  WITHDRAWN_APPLICANT_LABEL,
} from "@/src/components/dashboard/applicationsTable";
import type { Application } from "@/src/types/applications";
import type { FormSchema } from "@/src/types/form";

// 탈퇴한 지원자의 제출 지원서는 user_id가 null로 남는다(FK ON DELETE SET NULL).
// null 행 하나 때문에 운영기관 지원서 목록 전체가 깨지면 안 된다 (기능명세서-회원탈퇴 R3).

const SCHEMA: FormSchema = {
  version: 1,
  fields: [
    { id: "company", type: "text", label: "회사명", required: true, isCompanyName: true },
  ],
};

function makeApp(overrides: Record<string, unknown> = {}): Application {
  return {
    id: "app-1",
    program_id: "prog-1",
    user_id: "abcdef12-3456-7890-abcd-ef1234567890",
    form_data: {},
    status: "submitted",
    is_complete: true,
    submitted_at: "2026-11-20T01:00:00Z",
    created_at: "2026-11-19T01:00:00Z",
    ...overrides,
  } as unknown as Application;
}

describe("ApplicationsTable", () => {
  it("user_id가 null이고 회사명이 없으면 크래시 없이 '탈퇴한 지원자'를 표시한다", () => {
    render(
      <ApplicationsTable
        applications={[makeApp({ user_id: null })]}
        schema={SCHEMA}
      />,
    );
    expect(screen.getByText(WITHDRAWN_APPLICANT_LABEL)).toBeInTheDocument();
    expect(WITHDRAWN_APPLICANT_LABEL).toBe("탈퇴한 지원자");
  });

  it("schema가 없어도 user_id가 null인 행을 렌더링한다", () => {
    render(
      <ApplicationsTable
        applications={[makeApp({ user_id: null })]}
        schema={null}
      />,
    );
    expect(screen.getByText("탈퇴한 지원자")).toBeInTheDocument();
  });

  it("user_id가 null이어도 회사명이 있으면 회사명을 표시한다", () => {
    render(
      <ApplicationsTable
        applications={[
          makeApp({ user_id: null, form_data: { company: "에이플라이" } }),
        ]}
        schema={SCHEMA}
      />,
    );
    expect(screen.getByText("에이플라이")).toBeInTheDocument();
    expect(screen.queryByText("탈퇴한 지원자")).not.toBeInTheDocument();
  });

  it("user_id가 있고 회사명이 없으면 기존처럼 user_id 앞 8자리를 표시한다", () => {
    render(<ApplicationsTable applications={[makeApp()]} schema={SCHEMA} />);
    expect(screen.getByText("지원자 #abcdef12")).toBeInTheDocument();
  });

  it("null 행과 정상 행이 섞여 있어도 모든 행을 렌더링한다", () => {
    render(
      <ApplicationsTable
        applications={[
          makeApp({ id: "a1", user_id: null }),
          makeApp({ id: "a2" }),
        ]}
        schema={null}
      />,
    );
    expect(screen.getByText("탈퇴한 지원자")).toBeInTheDocument();
    expect(screen.getByText("지원자 #abcdef12")).toBeInTheDocument();
    // 행마다 상세 링크 4개(셀별)가 있다
    expect(screen.getAllByRole("link")).toHaveLength(8);
  });
});
