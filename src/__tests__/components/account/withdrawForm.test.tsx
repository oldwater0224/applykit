import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { WithdrawForm } from "@/src/app/account/withdraw/withdrawForm";
import { withdrawAccount } from "@/src/app/actions/accountAction";
import {
  withdrawFailure,
  type WithdrawalErrorCode,
  type WithdrawState,
} from "@/src/lib/account/withdrawal";

// 회원 탈퇴 폼 + 최종 확인 다이얼로그 (기능명세서-회원탈퇴 6절)
// - Server Action은 mock. useActionState가 (prevState, formData)로 부르므로 같은 시그니처의 jest.fn을 둔다.
// - 처리 중 상태는 직접 resolve하는 Promise로 만든다.

jest.mock("@/src/app/actions/accountAction", () => ({
  withdrawAccount: jest.fn(),
}));

const mockRefresh = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: mockRefresh,
    push: jest.fn(),
    replace: jest.fn(),
    prefetch: jest.fn(),
    back: jest.fn(),
    forward: jest.fn(),
  }),
}));

const mockAction = withdrawAccount as jest.MockedFunction<typeof withdrawAccount>;

// window.location.replace는 jsdom에서 구현되지 않고 재정의도 막혀 있어 location 객체를 통째로 바꾼다
const originalLocation = window.location;
const mockReplace = jest.fn();
beforeAll(() => {
  // @ts-expect-error 테스트에서 location을 교체하기 위해 삭제한다
  delete window.location;
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { ...originalLocation, replace: mockReplace },
  });
});
afterAll(() => {
  Object.defineProperty(window, "location", {
    configurable: true,
    value: originalLocation,
  });
});

beforeEach(() => {
  mockAction.mockReset();
  mockRefresh.mockReset();
  mockReplace.mockReset();
});

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function renderForm() {
  return render(<WithdrawForm draftCount={2} />);
}

function formSubmitButton() {
  const form = screen.getByRole("form", { name: "회원 탈퇴" });
  return within(form).getByRole("button", { name: "탈퇴하기", hidden: true });
}

function fillValid() {
  fireEvent.change(screen.getByLabelText("비밀번호"), {
    target: { value: "pw1234" },
  });
  fireEvent.click(screen.getByRole("checkbox"));
}

async function openDialog() {
  fillValid();
  fireEvent.click(formSubmitButton());
  return screen.findByRole("alertdialog", { name: "정말 탈퇴하시겠어요?" });
}

function dialogConfirm(dialog: HTMLElement) {
  return within(dialog).getByRole("button", { name: /탈퇴하기|처리 중/ });
}

/** 다이얼로그에서 확인을 눌러 code 실패를 돌려받는다 */
async function failWith(code: WithdrawalErrorCode) {
  mockAction.mockResolvedValueOnce(withdrawFailure(code));
  const dialog = await openDialog();
  await act(async () => {
    fireEvent.click(dialogConfirm(dialog));
  });
  return dialog;
}

describe("WithdrawForm", () => {
  it("비밀번호와 확인 체크가 모두 있어야 [탈퇴하기]가 활성화된다", () => {
    renderForm();
    const button = formSubmitButton();
    expect(button).toBeDisabled();

    fireEvent.change(screen.getByLabelText("비밀번호"), {
      target: { value: "pw" },
    });
    expect(button).toBeDisabled();

    fireEvent.click(screen.getByRole("checkbox"));
    expect(button).toBeEnabled();

    fireEvent.change(screen.getByLabelText("비밀번호"), {
      target: { value: "" },
    });
    expect(button).toBeDisabled();
  });

  it("[탈퇴하기] 클릭은 액션을 부르지 않고 확인 다이얼로그를 연다", async () => {
    renderForm();
    const dialog = await openDialog();
    expect(dialog).toHaveTextContent("작성 중인 지원서 2건");
    expect(mockAction).not.toHaveBeenCalled();
  });

  it("Enter(폼 제출)도 액션 대신 확인 다이얼로그를 연다", async () => {
    renderForm();
    fillValid();
    fireEvent.submit(screen.getByRole("form", { name: "회원 탈퇴" }));
    expect(
      await screen.findByRole("alertdialog", { name: "정말 탈퇴하시겠어요?" }),
    ).toBeInTheDocument();
    expect(mockAction).not.toHaveBeenCalled();
  });

  it("조건이 안 갖춰지면 Enter 제출로도 다이얼로그가 열리지 않는다", () => {
    renderForm();
    fireEvent.change(screen.getByLabelText("비밀번호"), {
      target: { value: "pw" },
    });
    fireEvent.submit(screen.getByRole("form", { name: "회원 탈퇴" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(mockAction).not.toHaveBeenCalled();
  });

  it("다이얼로그에서 확인하면 폼 값(password, confirm_ack)으로 액션을 한 번 호출한다", async () => {
    const d = deferred<WithdrawState>();
    mockAction.mockReturnValueOnce(d.promise);
    renderForm();
    const dialog = await openDialog();
    await act(async () => {
      fireEvent.click(dialogConfirm(dialog));
    });
    expect(mockAction).toHaveBeenCalledTimes(1);
    const formData = mockAction.mock.calls[0][1];
    expect(formData.get("password")).toBe("pw1234");
    expect(formData.get("confirm_ack")).toBe("on");
    await act(async () => {
      d.resolve(withdrawFailure("generic"));
    });
  });

  describe("처리 중", () => {
    it("두 버튼은 aria-disabled이고 disabled가 아니며, 다시 눌러도 액션을 재호출하지 않는다", async () => {
      const d = deferred<WithdrawState>();
      mockAction.mockReturnValueOnce(d.promise);
      renderForm();
      const dialog = await openDialog();
      await act(async () => {
        fireEvent.click(dialogConfirm(dialog));
      });

      const confirm = within(dialog).getByRole("button", { name: "처리 중..." });
      const cancel = within(dialog).getByRole("button", { name: "취소" });
      expect(confirm).toHaveAttribute("aria-disabled", "true");
      expect(cancel).toHaveAttribute("aria-disabled", "true");
      expect(confirm).not.toBeDisabled();
      expect(cancel).not.toBeDisabled();
      expect(within(dialog).getByRole("status")).toHaveTextContent(
        "탈퇴를 처리하고 있습니다",
      );

      await act(async () => {
        fireEvent.click(confirm);
        fireEvent.click(confirm);
        // 다이얼로그 버튼을 거치지 않는 폼 제출(Enter 등)도 막혀야 한다
        fireEvent.submit(screen.getByRole("form", { name: "회원 탈퇴", hidden: true }));
      });
      expect(mockAction).toHaveBeenCalledTimes(1);

      await act(async () => {
        d.resolve(withdrawFailure("generic"));
      });
    });

    it("취소·ESC로 닫히지 않는다", async () => {
      const d = deferred<WithdrawState>();
      mockAction.mockReturnValueOnce(d.promise);
      renderForm();
      const dialog = await openDialog();
      await act(async () => {
        fireEvent.click(dialogConfirm(dialog));
      });

      fireEvent.click(within(dialog).getByRole("button", { name: "취소" }));
      expect(screen.getByRole("alertdialog")).toBeInTheDocument();

      fireEvent.keyDown(document.activeElement ?? document.body, {
        key: "Escape",
      });
      expect(screen.getByRole("alertdialog")).toBeInTheDocument();

      await act(async () => {
        d.resolve(withdrawFailure("generic"));
      });
    });
  });

  describe("실패", () => {
    it("password_mismatch: 다이얼로그를 닫고 폼 오류·비밀번호 aria·포커스를 건다", async () => {
      renderForm();
      await failWith("password_mismatch");

      await waitFor(() =>
        expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
      );
      const alert = document.getElementById("withdraw-error");
      expect(alert).toHaveTextContent("비밀번호가 올바르지 않습니다");

      const password = screen.getByLabelText("비밀번호");
      expect(password).toHaveAttribute("aria-invalid", "true");
      expect(password).toHaveAttribute("aria-describedby", "withdraw-error");
      await waitFor(() => expect(password).toHaveFocus());

      // 다시 입력하면 오류 표시(aria)를 푼다
      fireEvent.change(password, { target: { value: "pw12345" } });
      expect(password).not.toHaveAttribute("aria-invalid");
      expect(password).not.toHaveAttribute("aria-describedby");
    });

    it("password_mismatch 뒤 다시 [탈퇴하기]를 누르면 지난 오류 없이 다이얼로그가 열린다", async () => {
      renderForm();
      await failWith("password_mismatch");
      await waitFor(() =>
        expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
      );

      fireEvent.click(formSubmitButton());
      const dialog = await screen.findByRole("alertdialog");
      expect(document.getElementById("withdraw-dialog-error")).toBeNull();
      expect(document.getElementById("withdraw-error")).toBeNull();
      expect(dialog).toBeInTheDocument();
    });

    it("session_expired: 다이얼로그 안에 다시 로그인 링크를 보여 준다", async () => {
      renderForm();
      const dialog = await failWith("session_expired");
      const alert = document.getElementById("withdraw-dialog-error");
      expect(alert).toHaveTextContent("로그인이 만료되었습니다");
      expect(within(dialog).getByRole("link", { name: "다시 로그인" })).toHaveAttribute(
        "href",
        "/login?redirect=/account/withdraw",
      );
    });

    it("blocked: [새로고침]을 누르면 router.refresh를 한 번 부른다", async () => {
      renderForm();
      const dialog = await failWith("blocked");
      expect(document.getElementById("withdraw-dialog-error")).toHaveTextContent(
        "지금은 탈퇴할 수 없습니다",
      );
      fireEvent.click(within(dialog).getByRole("button", { name: "새로고침" }));
      expect(mockRefresh).toHaveBeenCalledTimes(1);
    });

    it.each<WithdrawalErrorCode>(["rate_limited", "generic"])(
      "%s: 문구만 보여 주고 링크·새로고침 버튼은 없다",
      async (code) => {
        renderForm();
        const dialog = await failWith(code);
        const alert = document.getElementById("withdraw-dialog-error");
        expect(alert).not.toBeNull();
        expect(alert).toHaveTextContent(withdrawFailure(code).error);
        expect(within(alert!).queryByRole("link")).toBeNull();
        expect(within(alert!).queryByRole("button")).toBeNull();
        // 확인 버튼은 다시 시도할 수 있는 상태로 돌아온다
        const confirm = dialogConfirm(dialog);
        expect(confirm).toHaveAccessibleName("탈퇴하기");
        expect(confirm).not.toHaveAttribute("aria-disabled");
      },
    );

    it("오류 상태에서 취소로 닫으면 오류를 폼 아래로 옮기고 포커스를 폼 [탈퇴하기]로 돌린다", async () => {
      renderForm();
      const dialog = await failWith("generic");
      fireEvent.click(within(dialog).getByRole("button", { name: "취소" }));

      await waitFor(() =>
        expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
      );
      expect(document.getElementById("withdraw-error")).toHaveTextContent(
        "탈퇴를 처리하지 못했습니다",
      );
      await waitFor(() => expect(formSubmitButton()).toHaveFocus());
    });
  });

  it("성공하면 window.location.replace('/withdrawn')로 이동한다", async () => {
    mockAction.mockResolvedValueOnce({ ok: true, error: "", code: null });
    renderForm();
    const dialog = await openDialog();
    await act(async () => {
      fireEvent.click(dialogConfirm(dialog));
    });
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/withdrawn"));
    expect(mockReplace).toHaveBeenCalledTimes(1);
    // 이동 중에도 다이얼로그를 닫거나 다시 제출할 수 없다
    expect(within(dialog).getByRole("status")).toHaveTextContent(
      "탈퇴가 처리되었습니다",
    );
    expect(within(dialog).getByRole("button", { name: "처리 중..." })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });
});
