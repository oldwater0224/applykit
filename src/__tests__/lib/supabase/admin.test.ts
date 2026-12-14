const createClientMock = jest.fn((...args: unknown[]) => ({ mocked: true, args }));
jest.mock("@supabase/supabase-js", () => ({
  createClient: (...args: unknown[]) => createClientMock(...args),
}));

import { readFileSync } from "fs";
import path from "path";
import { createAdminClient } from "@/src/lib/supabase/admin";
import { isAccountWithdrawalEnabled } from "@/src/lib/account/flags";

const ORIGINAL = { ...process.env };

afterEach(() => {
  process.env = { ...ORIGINAL };
  createClientMock.mockClear();
});

describe("createAdminClient", () => {
  it("server-only를 import해 클라이언트 번들 포함을 빌드에서 막는다", () => {
    const src = readFileSync(path.join(process.cwd(), "src/lib/supabase/admin.ts"), "utf8");
    expect(src).toMatch(/^import 'server-only';$/m);
  });

  it("URL이 없으면 throw", () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service";
    expect(() => createAdminClient()).toThrow();
    expect(createClientMock).not.toHaveBeenCalled();
  });

  it("SERVICE_ROLE_KEY가 없거나 비어 있으면 throw", () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    expect(() => createAdminClient()).toThrow();
    process.env.SUPABASE_SERVICE_ROLE_KEY = "";
    expect(() => createAdminClient()).toThrow();
    expect(createClientMock).not.toHaveBeenCalled();
  });

  it("세션을 저장·갱신하지 않는 service role 클라이언트", () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service";
    expect(createAdminClient()).toMatchObject({ mocked: true });
    expect(createClientMock).toHaveBeenCalledWith("https://example.supabase.co", "service", {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  });
});

describe("isAccountWithdrawalEnabled", () => {
  it("'true'일 때만 켜짐 (기본 꺼짐)", () => {
    delete process.env.ACCOUNT_WITHDRAWAL_ENABLED;
    expect(isAccountWithdrawalEnabled()).toBe(false);
    process.env.ACCOUNT_WITHDRAWAL_ENABLED = "1";
    expect(isAccountWithdrawalEnabled()).toBe(false);
    process.env.ACCOUNT_WITHDRAWAL_ENABLED = "TRUE";
    expect(isAccountWithdrawalEnabled()).toBe(false);
    process.env.ACCOUNT_WITHDRAWAL_ENABLED = "true";
    expect(isAccountWithdrawalEnabled()).toBe(true);
  });
});
