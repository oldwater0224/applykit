import { render } from "@testing-library/react";
import { WithdrawnSignOut } from "@/src/components/account/withdrawnSignOut";
import { createClient } from "@/src/lib/supabase/client";

// 탈퇴 완료 화면의 방어적 브라우저 세션 정리 (기능명세서-회원탈퇴 6절)

jest.mock("@/src/lib/supabase/client", () => ({
  createClient: jest.fn(),
}));

const mockCreateClient = createClient as jest.Mock;

function mockSignOut(impl: () => Promise<unknown>) {
  const signOut = jest.fn(impl);
  mockCreateClient.mockReturnValue({ auth: { signOut } });
  return signOut;
}

beforeEach(() => mockCreateClient.mockReset());

describe("WithdrawnSignOut", () => {
  it("이 브라우저 세션만 지우도록 signOut({ scope: 'local' })을 한 번 호출하고 아무것도 그리지 않는다", () => {
    const signOut = mockSignOut(() => Promise.resolve({ error: null }));
    const { container, rerender } = render(<WithdrawnSignOut />);
    rerender(<WithdrawnSignOut />);
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(container).toBeEmptyDOMElement();
  });

  it("signOut이 reject돼도 오류를 밖으로 던지지 않는다", async () => {
    const signOut = mockSignOut(() => Promise.reject(new Error("user not found")));
    const onUnhandled = jest.fn();
    process.on("unhandledRejection", onUnhandled);
    try {
      expect(() => render(<WithdrawnSignOut />)).not.toThrow();
      expect(signOut).toHaveBeenCalledTimes(1);
      await new Promise((r) => setTimeout(r, 0));
      expect(onUnhandled).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });
});
