import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import ApplicationDetailPage from "@/src/app/applications/[id]/page";
import { getApplicationFiles } from "@/src/app/actions/applicationFileAction";
import type { ApplicationWithProgram } from "@/src/types/applications";
import type { ApplicationFile } from "@/src/types/applicationFile";

// 지원자용 지원서 상세: 볼 수 없는 공고의 지원서 표시와 첨부 조회 실패 안내
// - useApplicationFiles는 실제 훅을 쓰고 Server Action만 mock한다

jest.mock("next/navigation", () => ({ useParams: () => ({ id: "app-1" }) }));

jest.mock("@/src/app/actions/applicationFileAction", () => ({
  getApplicationFiles: jest.fn(),
  getFileSignedUrl: jest.fn(),
  uploadApplicationFile: jest.fn(),
  deleteApplicationFile: jest.fn(),
}));

let mockApplication: ApplicationWithProgram;
jest.mock("@/src/hooks/useApplication", () => ({
  useApplication: () => ({ data: mockApplication, isLoading: false, error: null }),
}));

const mockGetFiles = getApplicationFiles as jest.MockedFunction<typeof getApplicationFiles>;

const HIDDEN_TITLE = "지금은 볼 수 없는 공고의 지원서입니다";
const FILES_ERROR = "첨부 파일 목록을 불러오지 못했습니다";
const ORDER_NOTE = /질문 제목을 표시할 수 없습니다/;

const FILE: ApplicationFile = {
  id: "file-1",
  application_id: "app-1",
  field_key: "doc",
  file_name: "plan.pdf",
  storage_path: "u/app-1/plan.pdf",
  file_type: "application/pdf",
  size_bytes: 1024,
  uploaded_at: "2026-12-01T00:00:00Z",
};

function application(overrides: Partial<ApplicationWithProgram> = {}): ApplicationWithProgram {
  return {
    id: "app-1",
    program_id: "p1",
    user_id: "u1",
    form_data: { "field-x": "저희 회사 소개", "field-y": "" },
    status: "submitted",
    is_complete: true,
    submitted_at: "2026-12-01T00:00:00Z",
    created_at: "2026-11-30T00:00:00Z",
    programs: null,
    ...overrides,
  };
}

const DRAFT = { status: "draft", is_complete: false, submitted_at: null } as const;

const PROGRAM: ApplicationWithProgram["programs"] = {
  id: "p1",
  title: "창업 지원 공고",
  deadline: null,
  org_id: "o1",
  form_schema: {
    version: 1,
    fields: [
      { id: "field-x", type: "textarea", label: "회사 소개", required: true },
      { id: "doc", type: "file", label: "사업계획서", required: false },
    ],
  },
};

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ApplicationDetailPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockGetFiles.mockReset();
  mockGetFiles.mockResolvedValue({ success: true, data: [FILE] });
  mockApplication = application();
});

describe("볼 수 없는 공고의 지원서", () => {
  it("제출 완료면 제출한 답변과 첨부를 질문 제목 없이 보여 준다", async () => {
    const { container } = renderPage();
    expect(await screen.findByText("plan.pdf")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: HIDDEN_TITLE })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "제출한 내용" })).toBeInTheDocument();
    expect(screen.getByText(ORDER_NOTE)).toBeInTheDocument();
    expect(screen.getByText("답변 1")).toBeInTheDocument();
    expect(screen.getByText("저희 회사 소개")).toBeInTheDocument();
    expect(screen.queryByText("답변 2")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "다운로드" })).toBeEnabled();
    expect(container).toHaveTextContent("제출일:");
    expect(container).toHaveTextContent("제출 완료");
    expect(container).not.toHaveTextContent(/삭제|field-x/);
    expect(screen.getByRole("link", { name: "내 지원서 목록" })).toHaveAttribute(
      "href",
      "/applications",
    );
  });

  it.each([false, null])("미제출(is_complete %s)이면 제출한 내용이라고 하지 않는다", async (isComplete) => {
    mockApplication = application({
      ...DRAFT,
      is_complete: isComplete as unknown as boolean,
    });
    const { container } = renderPage();
    expect(await screen.findByText("plan.pdf")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "작성 중이던 내용 (미제출)" }),
    ).toBeInTheDocument();
    expect(screen.getByText("저희 회사 소개")).toBeInTheDocument();
    expect(container).not.toHaveTextContent(/제출한 내용|제출일/);
  });

  it("답변과 첨부가 모두 없으면 없다고만 안내한다", async () => {
    mockGetFiles.mockResolvedValue({ success: true, data: [] });
    mockApplication = application({ form_data: {} });
    const { container } = renderPage();
    expect(await screen.findByText("입력한 답변과 첨부 파일이 없습니다")).toBeInTheDocument();
    expect(screen.queryByText(ORDER_NOTE)).not.toBeInTheDocument();
    expect(container).not.toHaveTextContent("양식 정보가 없습니다");
  });

  it("답변 없이 첨부만 있으면 첨부를 보여 준다", async () => {
    mockApplication = application({ form_data: {} });
    renderPage();
    expect(await screen.findByText("plan.pdf")).toBeInTheDocument();
    expect(screen.getByText("입력한 답변이 없습니다.")).toBeInTheDocument();
    expect(screen.queryByText(ORDER_NOTE)).not.toBeInTheDocument();
  });

  it("답변이 없고 첨부 조회가 실패하면 첨부가 없다고 하지 않는다", async () => {
    mockGetFiles.mockResolvedValue({ success: false, error: "실패" });
    mockApplication = application({ form_data: {} });
    const { container } = renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent(FILES_ERROR);
    expect(container).not.toHaveTextContent(/첨부 파일이? 없/);
  });
});

describe("첨부 조회 상태", () => {
  it.each([
    ["공고가 있을 때", PROGRAM],
    ["공고를 볼 수 없을 때", null],
  ])("%s 불러오는 중과 실패를 첨부 없음과 구분하고 다시 시도할 수 있다", async (_, programs) => {
    let fail!: () => void;
    mockGetFiles.mockReturnValueOnce(
      new Promise((resolve) => {
        fail = () => resolve({ success: false, error: "실패" });
      }),
    );
    mockApplication = application({ programs });
    renderPage();
    expect(screen.getByText("저희 회사 소개")).toBeInTheDocument();
    expect(screen.getByText("첨부 파일을 불러오는 중...")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    fail();
    expect(await screen.findByRole("alert")).toHaveTextContent(FILES_ERROR);
    expect(screen.getByText("첨부 파일을 확인하지 못했습니다")).toBeInTheDocument();
    expect(screen.queryByText("첨부 파일 없음")).not.toBeInTheDocument();

    let succeed!: () => void;
    mockGetFiles.mockReturnValueOnce(
      new Promise((resolve) => {
        succeed = () => resolve({ success: true, data: [FILE] });
      }),
    );
    const retry = screen.getByRole("button", { name: "다시 시도" });
    fireEvent.click(retry);
    await waitFor(() => expect(retry).toHaveAttribute("aria-disabled", "true"));
    expect(retry).toHaveTextContent("불러오는 중...");
    fireEvent.click(retry);
    expect(mockGetFiles).toHaveBeenCalledTimes(2);

    succeed();
    expect(await screen.findByText("plan.pdf")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("양식에 첨부 항목이 없으면 조회 실패를 알리지 않는다", async () => {
    mockGetFiles.mockResolvedValue({ success: false, error: "실패" });
    mockApplication = application({
      programs: {
        ...PROGRAM!,
        form_schema: { version: 1, fields: [PROGRAM!.form_schema!.fields[0]] },
      },
    });
    renderPage();
    await waitFor(() => expect(mockGetFiles).toHaveBeenCalled());
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
    expect(screen.getByText("저희 회사 소개")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("공고가 있는 지원서", () => {
  it("공고 제목과 질문 제목으로 표시한다", async () => {
    mockApplication = application({ programs: PROGRAM });
    const { container } = renderPage();
    expect(await screen.findByText("plan.pdf")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "창업 지원 공고" })).toBeInTheDocument();
    expect(screen.getByText("회사 소개")).toBeInTheDocument();
    expect(screen.getByText("사업계획서")).toBeInTheDocument();
    expect(container).toHaveTextContent("제출일:");
    expect(container).toHaveTextContent("제출 완료");
    expect(container).not.toHaveTextContent(/답변 1|볼 수 없는 공고|제출한 내용/);
  });

  it("첨부가 없으면 첨부 파일 없음으로 표시한다", async () => {
    mockGetFiles.mockResolvedValue({ success: true, data: [] });
    mockApplication = application({ programs: PROGRAM });
    renderPage();
    expect(await screen.findByText("첨부 파일 없음")).toBeInTheDocument();
  });

  it("양식이 비어 있으면 기존 안내를 유지한다", async () => {
    mockApplication = application({ programs: { ...PROGRAM!, form_schema: null } });
    renderPage();
    expect(await screen.findByText("양식 정보가 없습니다")).toBeInTheDocument();
  });
});
