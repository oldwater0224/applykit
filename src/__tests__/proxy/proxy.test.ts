/**
 * @jest-environment node
 */
// proxy 경로 보호 (#69 재동의 게이트 + 회원 탈퇴 경로)
// - /account 이하는 로그인 필수
// - /account/withdraw 는 로그인 필수지만 재동의 게이트에서 제외
// - /withdrawn 은 공개

const state: {
  user: { id: string } | null;
  hasConsents: boolean;
  rpcCalls: number;
} = { user: null, hasConsents: true, rpcCalls: 0 };

jest.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
    rpc: async () => {
      state.rpcCalls += 1;
      return { data: state.hasConsents, error: null };
    },
  }),
}));

import { NextRequest } from "next/server";
import { proxy } from "@/src/proxy";

const BASE = "https://applykit.test";

async function visit(path: string) {
  const res = await proxy(new NextRequest(`${BASE}${path}`));
  const location = res.headers.get("location");
  return location ? new URL(location).pathname + new URL(location).search : null;
}

beforeEach(() => {
  state.user = null;
  state.hasConsents = true;
  state.rpcCalls = 0;
});

describe("비로그인", () => {
  it.each(["/account", "/account/withdraw", "/dashboard", "/applications"])(
    "%s 는 로그인으로 이동",
    async (path) => {
      expect(await visit(path)).toBe(
        `/login?redirect=${encodeURIComponent(path)}`,
      );
    },
  );

  it.each(["/withdrawn", "/", "/terms", "/privacy"])("%s 는 공개", async (path) => {
    expect(await visit(path)).toBeNull();
  });
});

describe("로그인 + 재동의 필요", () => {
  beforeEach(() => {
    state.user = { id: "u1" };
    state.hasConsents = false;
  });

  it("/account 는 재동의로 이동", async () => {
    expect(await visit("/account")).toBe(
      `/consent?redirect=${encodeURIComponent("/account")}`,
    );
  });

  it("/account/withdraw 는 재동의 게이트를 거치지 않는다", async () => {
    expect(await visit("/account/withdraw")).toBeNull();
    expect(state.rpcCalls).toBe(0);
  });

  it("/account/withdrawal 처럼 비슷한 경로는 제외되지 않는다", async () => {
    expect(await visit("/account/withdrawal")).not.toBeNull();
  });

  it("/withdrawn 은 게이트 대상이 아니다", async () => {
    expect(await visit("/withdrawn")).toBeNull();
    expect(state.rpcCalls).toBe(0);
  });

  it("기존 보호 경로는 그대로 재동의로 이동", async () => {
    expect(await visit("/dashboard")).toBe(
      `/consent?redirect=${encodeURIComponent("/dashboard")}`,
    );
  });
});

describe("로그인 + 동의 완료", () => {
  it("/account 통과", async () => {
    state.user = { id: "u1" };
    expect(await visit("/account")).toBeNull();
    expect(state.rpcCalls).toBe(1);
  });
});
