import { render, screen } from "@testing-library/react";
import AccountPage from "@/src/app/account/page";
import WithdrawLoading from "@/src/app/account/withdraw/loading";

// /account 회원 탈퇴 영역의 플래그 분기와 /account/withdraw 로딩 화면
// AccountPage는 async 서버 컴포넌트라 await한 결과(JSX)를 그대로 렌더링한다.

const mockGetUser = jest.fn();
jest.mock("@/src/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: mockGetUser } }),
}));

const mockRedirect = jest.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT ${url}`);
});
jest.mock("next/navigation", () => ({
  redirect: (url: string) => mockRedirect(url),
}));

const ORIGINAL_FLAG = process.env.ACCOUNT_WITHDRAWAL_ENABLED;

beforeEach(() => {
  mockGetUser.mockResolvedValue({
    data: { user: { id: "u1", email: "a@example.com", user_metadata: { name: "홍길동" } } },
  });
  mockRedirect.mockClear();
});
afterEach(() => {
  if (ORIGINAL_FLAG === undefined) delete process.env.ACCOUNT_WITHDRAWAL_ENABLED;
  else process.env.ACCOUNT_WITHDRAWAL_ENABLED = ORIGINAL_FLAG;
});

describe("/account 회원 탈퇴 영역", () => {
  it("플래그가 켜져 있으면 /account/withdraw 링크를 보여 준다", async () => {
    process.env.ACCOUNT_WITHDRAWAL_ENABLED = "true";
    render(await AccountPage());
    expect(screen.getByRole("link", { name: "회원 탈퇴" })).toHaveAttribute(
      "href",
      "/account/withdraw",
    );
    expect(screen.queryByRole("link", { name: "개인정보 보호책임자" })).toBeNull();
  });

  it("플래그가 꺼져 있으면 탈퇴 링크 대신 개인정보 보호책임자 안내를 보여 준다", async () => {
    delete process.env.ACCOUNT_WITHDRAWAL_ENABLED;
    render(await AccountPage());
    expect(screen.queryByRole("link", { name: "회원 탈퇴" })).toBeNull();
    expect(screen.getByRole("link", { name: "개인정보 보호책임자" })).toHaveAttribute(
      "href",
      "/privacy#officer",
    );
  });

  it("세션이 없으면 로그인으로 redirect한다", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });
    await expect(AccountPage()).rejects.toThrow("NEXT_REDIRECT");
    expect(mockRedirect).toHaveBeenCalledWith("/login?redirect=/account");
  });
});

describe("/account/withdraw loading", () => {
  it("role=status로 불러오는 중을 알린다", () => {
    render(<WithdrawLoading />);
    expect(screen.getByRole("status")).toHaveTextContent("불러오는 중");
  });
});
