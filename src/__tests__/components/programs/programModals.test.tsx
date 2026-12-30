import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CreateProgramModal } from "@/src/app/dashboard/programs/createProgramModal";
import { EditProgramModal } from "@/src/app/dashboard/programs/editProgramModal";
import { useProgramStore } from "@/src/stores/programstore";
import type { Program } from "@/src/types/program";

// 공고 생성·수정 모달의 마감일 필수 입력 (#73 결정 6)

const mockCreate = jest.fn();
const mockUpdate = jest.fn();
jest.mock("@/src/hooks/usePrograms", () => ({
  useCreateProgram: () => ({ mutateAsync: mockCreate, isPending: false, error: null }),
  useUpdateProgram: () => ({ mutateAsync: mockUpdate, isPending: false, error: null }),
}));

const program: Program = {
  id: "p1",
  org_id: "o1",
  title: "기존 공고",
  description: null,
  status: "active",
  slug: null,
  deadline: null,
  form_schema: null,
  screening_criteria: null,
  created_at: "2026-01-01T00:00:00+00:00",
};

beforeEach(() => {
  mockCreate.mockReset().mockResolvedValue(null);
  mockUpdate.mockReset().mockResolvedValue(null);
});
afterEach(() => act(() => useProgramStore.getState().closeModal()));

function expectDeadlineError() {
  const input = screen.getByLabelText(/마감일/);
  expect(input).toBeRequired();
  expect(input).toHaveAttribute("aria-invalid", "true");
  expect(input).toHaveAccessibleDescription(/마감일을 입력해주세요\.$/);
  expect(screen.getByRole("alert")).toHaveTextContent("마감일을 입력해주세요.");
  return input;
}

describe("CreateProgramModal", () => {
  it("마감일이 비면 인라인 오류를 보여 주고 저장하지 않으며, 입력하면 저장한다", async () => {
    act(() => useProgramStore.getState().openCreateModal());
    render(<CreateProgramModal />);
    fireEvent.change(screen.getByPlaceholderText("스타트업 지원 프로그램"), {
      target: { value: "새 공고" },
    });
    const submit = document.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    fireEvent.click(submit);

    const input = expectDeadlineError();
    expect(input).toHaveFocus();
    expect(mockCreate).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "2027-01-31T18:00" } });
    expect(input).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    fireEvent.click(submit);
    await waitFor(() =>
      expect(mockCreate).toHaveBeenCalledWith(
        expect.objectContaining({ title: "새 공고", deadline: "2027-01-31T18:00" }),
      ),
    );
  });
});

describe("EditProgramModal", () => {
  it("마감일이 없던 공고는 안내를 보여 주고 입력해야 저장한다", async () => {
    act(() => useProgramStore.getState().openEditModal(program));
    render(<EditProgramModal />);
    expect(screen.getByLabelText(/마감일/)).toHaveAccessibleDescription(
      /마감일이 없는 공고입니다/,
    );
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    const input = expectDeadlineError();
    expect(mockUpdate).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "2027-01-31T18:00" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() =>
      expect(mockUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ id: "p1", deadline: "2027-01-31T18:00" }),
      ),
    );
  });

  it("마감일이 있는 공고는 안내 없이 그대로 저장한다", async () => {
    act(() =>
      useProgramStore
        .getState()
        .openEditModal({ ...program, deadline: "2027-01-31T09:00:00+00:00" }),
    );
    render(<EditProgramModal />);
    expect(screen.queryByText(/마감일이 없는 공고/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() =>
      expect(mockUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ deadline: "2027-01-31T18:00" }),
      ),
    );
  });
});
