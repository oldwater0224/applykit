import { fireEvent, render, screen } from "@testing-library/react";
import { ApplicationReadOnlyView } from "@/src/components/application/applicationReadOnlyView";
import type { FormSchema } from "@/src/types/form";
import type { ApplicationFile } from "@/src/types/applicationFile";

// 운영기관은 제출된 지원서의 첨부만 열 수 있으므로,
// 작성 중(draft) 지원서에서는 다운로드 버튼을 막고 안내를 보여 준다.

const mutateAsync = jest.fn();
jest.mock("@/src/hooks/useApplicationFiles", () => ({
  useFileSignedUrl: () => ({ mutateAsync, isPending: false }),
}));

const NOTICE = "작성 중인 지원서의 첨부파일은 제출 후 열람할 수 있습니다";

const SCHEMA: FormSchema = {
  version: 1,
  fields: [{ id: "doc", type: "file", label: "사업계획서", required: false }],
};

const FILE: ApplicationFile = {
  id: "file-1",
  application_id: "app-1",
  field_key: "doc",
  file_name: "plan.pdf",
  storage_path: "app-1/plan.pdf",
  file_type: "application/pdf",
  size_bytes: 1024,
  uploaded_at: "2026-12-01T00:00:00Z",
};

beforeEach(() => mutateAsync.mockReset());

describe("ApplicationReadOnlyView 첨부 다운로드", () => {
  it("attachmentsDownloadable=false면 버튼이 비활성이고 안내 문구가 연결된다", () => {
    render(
      <ApplicationReadOnlyView
        schema={SCHEMA}
        value={{}}
        files={[FILE]}
        attachmentsDownloadable={false}
      />,
    );
    const button = screen.getByRole("button", { name: "다운로드" });
    expect(button).toBeDisabled();
    const notice = screen.getByText(NOTICE);
    expect(button).toHaveAttribute("aria-describedby", notice.id);

    fireEvent.click(button);
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it("기본값이면 버튼이 활성이고 안내 문구가 없다 (지원자 본인 화면)", () => {
    render(<ApplicationReadOnlyView schema={SCHEMA} value={{}} files={[FILE]} />);
    const button = screen.getByRole("button", { name: "다운로드" });
    expect(button).toBeEnabled();
    expect(button).not.toHaveAttribute("aria-describedby");
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
  });

  it("첨부가 없으면 다운로드 불가여도 안내 문구를 표시하지 않는다", () => {
    render(
      <ApplicationReadOnlyView
        schema={SCHEMA}
        value={{}}
        files={[]}
        attachmentsDownloadable={false}
      />,
    );
    expect(screen.getByText("첨부 파일 없음")).toBeInTheDocument();
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
  });
});
