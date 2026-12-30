import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import MyApplicationsPage from "@/src/app/applications/page";
import type { ApplicationWithProgram } from "@/src/types/applications";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { deleteApplication } from "@/src/app/actions/applicationAction";

// 내 지원서: 접수가 끝난 작성 중 지원서의 구분 표시와 삭제 (#73 결정 7)
// - useDeleteApplication은 실제 훅을 쓰고 Server Action만 mock한다

const mockPush = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock("@/src/app/actions/applicationAction", () => ({
  deleteApplication: jest.fn(),
}));

let mockRows: ApplicationWithProgram[] = [];
jest.mock("@/src/hooks/useApplication", () => ({
  ...jest.requireActual("@/src/hooks/useApplication"),
  useMyApplications: () => ({ data: mockRows, isLoading: false, error: null }),
}));

const mockDelete = deleteApplication as jest.MockedFunction<typeof deleteApplication>;

const PAST = "2020-01-01T00:00:00+00:00";
const FUTURE = "2999-01-01T00:00:00+00:00";

function row(
  id: string,
  title: string,
  program: { status: string; deadline: string | null },
  isComplete = false,
): ApplicationWithProgram {
  return {
    id,
    program_id: `p-${id}`,
    status: isComplete ? "submitted" : "draft",
    is_complete: isComplete,
    submitted_at: isComplete ? PAST : null,
    created_at: PAST,
    form_data: {},
    programs: { id: `p-${id}`, title, org_id: "o1", form_schema: null, ...program },
  } as unknown as ApplicationWithProgram;
}

/** 공고가 RLS로 가려져 조인 결과가 null인 지원서 */
function hiddenRow(id: string, isComplete: boolean | null): ApplicationWithProgram {
  return {
    ...row(id, "가려진 공고", { status: "draft", deadline: null }, isComplete === true),
    is_complete: isComplete,
    programs: null,
  } as unknown as ApplicationWithProgram;
}

const HIDDEN_TITLE = "지금은 볼 수 없는 공고의 지원서입니다";

function renderPage() {
  const client = new QueryClient();
  return render(
    <QueryClientProvider client={client}>
      <MyApplicationsPage />
    </QueryClientProvider>,
  );
}

function card(title: string) {
  return screen.getByRole("heading", { name: title }).closest("li")!;
}

async function openDialog(title = "마감 공고") {
  const button = screen.getByRole("button", { name: `${title} 지원서 삭제` });
  fireEvent.click(button);
  return { button, dialog: await screen.findByRole("alertdialog") };
}

beforeEach(() => {
  mockPush.mockReset();
  mockDelete.mockReset();
  jest.spyOn(console, "error").mockImplementation(() => {});
  mockRows = [row("a1", "마감 공고", { status: "active", deadline: PAST })];
});
afterEach(() => jest.restoreAllMocks());

describe("내 지원서 카드", () => {
  it.each([
    ["마감 시각이 지난 공고", { status: "active", deadline: PAST }],
    ["closed 공고", { status: "closed", deadline: FUTURE }],
  ])("%s의 작성 중 지원서는 마감됨 · 미제출로 표시한다", (_, program) => {
    mockRows = [row("a1", "공고", program)];
    renderPage();
    expect(card("공고")).toHaveTextContent("마감됨 · 미제출");
    expect(card("공고")).toHaveTextContent("접수가 마감되어 제출할 수 없습니다.");
    expect(within(card("공고")).getByRole("button")).toHaveTextContent("삭제");
  });

  it("모집 전으로 되돌려진 공고는 마감됐다고 하지 않는다", () => {
    mockRows = [row("a1", "공고", { status: "draft", deadline: FUTURE })];
    renderPage();
    expect(card("공고")).toHaveTextContent("모집 중 아님 · 미제출");
    expect(card("공고")).not.toHaveTextContent("마감됨");
    expect(within(card("공고")).getByRole("button")).toBeInTheDocument();
  });

  it("접수 중이거나 제출 완료된 카드에는 삭제 버튼과 미제출 표시가 없다", () => {
    mockRows = [
      row("a1", "접수 중", { status: "active", deadline: FUTURE }),
      row("a2", "제출함", { status: "closed", deadline: PAST }, true),
    ];
    renderPage();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByText(/미제출/)).not.toBeInTheDocument();
  });

  it("카드를 누르면 이동하고, 제목은 키보드로 갈 수 있는 링크다", () => {
    renderPage();
    fireEvent.click(card("마감 공고"));
    expect(mockPush).toHaveBeenCalledWith("/programs/p-a1/apply");
    expect(screen.getByRole("link", { name: "마감 공고" })).toHaveAttribute(
      "href",
      "/programs/p-a1/apply",
    );
  });
});

describe("볼 수 없는 공고의 지원서 카드", () => {
  it.each([
    ["false", false],
    ["null", null],
  ])("미제출(is_complete %s)이면 삭제할 수 있다", async (_, isComplete) => {
    mockDelete.mockResolvedValue({ success: true, data: null });
    mockRows = [hiddenRow("h1", isComplete)];
    renderPage();
    const li = card(HIDDEN_TITLE);
    expect(li).toHaveTextContent("작성 중");
    expect(li).not.toHaveTextContent(/마감|삭제된 공고/);
    expect(within(li).queryByRole("link")).not.toBeInTheDocument();
    fireEvent.click(li);
    expect(mockPush).not.toHaveBeenCalled();

    fireEvent.click(within(li).getByRole("button", { name: /지원서 삭제/ }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent(
      "이 지원서에 작성하던 내용과 첨부 파일이 함께 삭제됩니다.",
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "삭제" }));
    await waitFor(() => expect(screen.queryByText(HIDDEN_TITLE)).not.toBeInTheDocument());
    expect(mockDelete).toHaveBeenCalledWith("h1");
  });

  it("제출 완료면 삭제 버튼 없이 지원서 상세로 가는 링크를 보여 준다", () => {
    mockRows = [hiddenRow("h1", true)];
    renderPage();
    const li = card(HIDDEN_TITLE);
    expect(li).toHaveTextContent("제출 완료");
    expect(li).toHaveTextContent("제출일:");
    expect(li).not.toHaveTextContent(/마감|제출할 수 없습니다/);
    expect(within(li).queryByRole("button")).not.toBeInTheDocument();
    const link = within(li).getByRole("link", { name: /^제출한 내용 보기/ });
    expect(link).toHaveTextContent("제출한 내용 보기");
    expect(link).toHaveAttribute("href", "/applications/h1");
  });

  it("제출 완료 카드가 여러 개면 링크 이름이 제출일로 구분된다", () => {
    mockRows = [
      hiddenRow("h1", true),
      { ...hiddenRow("h2", true), submitted_at: "2021-02-03T00:00:00+00:00" },
    ];
    renderPage();
    const names = screen
      .getAllByRole("link", { name: /^제출한 내용 보기 \(제출일: / })
      .map((link) => link.getAttribute("aria-label"));
    expect(new Set(names).size).toBe(2);
  });
});

describe("지원서 삭제", () => {
  it("삭제 버튼은 이동 없이 확인 대화상자를 열고, 취소하면 삭제하지 않고 포커스를 돌려준다", async () => {
    renderPage();
    const { button, dialog } = await openDialog();
    expect(dialog).toHaveTextContent("마감 공고 공고에 작성하던 내용과");
    expect(dialog).toHaveTextContent("첨부 파일이 함께 삭제됩니다");
    expect(dialog).toHaveTextContent("되돌릴 수 없습니다");

    fireEvent.click(dialog);
    fireEvent.click(within(dialog).getByRole("button", { name: "취소" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    await waitFor(() => expect(button).toHaveFocus());
    expect(mockDelete).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("처리 중에는 다시 누르거나 닫을 수 없고, 성공하면 카드가 사라진다", async () => {
    let resolve!: (v: { success: true; data: null }) => void;
    mockDelete.mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }) as ReturnType<typeof deleteApplication>,
    );
    renderPage();
    const { dialog } = await openDialog();
    const confirm = within(dialog).getByRole("button", { name: "삭제" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);

    await waitFor(() => expect(confirm).toHaveAttribute("aria-disabled", "true"));
    expect(confirm).toHaveTextContent("삭제 중...");
    fireEvent.click(within(dialog).getByRole("button", { name: "취소" }));
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(mockDelete).toHaveBeenCalledTimes(1);
    expect(mockDelete).toHaveBeenCalledWith("a1");

    await act(async () => resolve({ success: true, data: null }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(screen.queryByText("마감 공고")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("지원서를 삭제했습니다.");
    await waitFor(() =>
      expect(screen.getByRole("region", { name: "지원서 목록" })).toHaveFocus(),
    );
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("실패하면 대화상자에 오류를 보여 주고 카드를 남기며, 다시 열면 오류가 없다", async () => {
    mockDelete.mockResolvedValue({ success: false, error: "지원서 삭제에 실패했습니다." });
    renderPage();
    const { dialog } = await openDialog();
    fireEvent.click(within(dialog).getByRole("button", { name: "삭제" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "지원서 삭제에 실패했습니다.",
    );

    fireEvent.click(within(dialog).getByRole("button", { name: "취소" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(card("마감 공고")).toBeInTheDocument();

    await openDialog();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
