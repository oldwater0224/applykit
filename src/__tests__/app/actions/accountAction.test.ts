// getWithdrawalPreview / withdrawAccount (회원 탈퇴, docs/기능명세서-회원탈퇴.md 5·6·9절)
// 쿠키 클라이언트, 재인증 anon 클라이언트, admin 클라이언트를 모두 목으로 대체하고
// 호출 기록(log)으로 순서·조건·미호출을 확인한다.

type Result = { data: unknown; error: unknown };

const state: {
  user: { id: string; email?: string } | null;
  signInError: unknown;
  signInUserId: string | null;
  // admin 테이블별 조회 응답 (select)
  select: Record<string, Result>;
  // admin 테이블별 쓰기 에러
  deleteError: Record<string, unknown>;
  insertError: unknown;
  // Storage: prefix → 항목
  storage: Record<string, Array<{ name: string; id: string | null }>>;
  listError: unknown;
  removeError: unknown;
  deleteUserError: unknown;
  log: Array<{ target: string; op: string; args: unknown[] }>;
} = {
  user: null,
  signInError: null,
  signInUserId: null,
  select: {},
  deleteError: {},
  insertError: null,
  storage: {},
  listError: null,
  removeError: null,
  deleteUserError: null,
  log: [],
};

const record = (target: string, op: string, args: unknown[] = []) =>
  state.log.push({ target, op, args });

function chain(table: string) {
  let op: "select" | "delete" | "insert" = "select";
  // select의 in(column, values) 조건은 실제처럼 행을 거른다 (삭제 직전 재확인 조회용)
  const inFilters: Array<[string, unknown[]]> = [];
  const result = async (): Promise<Result> => {
    if (op === "delete") return { data: null, error: state.deleteError[table] ?? null };
    if (op === "insert") return { data: null, error: state.insertError };
    const res = state.select[table] ?? { data: [], error: null };
    if (!Array.isArray(res.data) || inFilters.length === 0) return res;
    return {
      ...res,
      data: (res.data as Array<Record<string, unknown>>).filter((row) =>
        inFilters.every(([col, vals]) => !(col in row) || vals.includes(row[col])),
      ),
    };
  };
  const c = {
    select: (...args: unknown[]) => {
      record(table, "select", args);
      return c;
    },
    delete: (...args: unknown[]) => {
      op = "delete";
      record(table, "delete", args);
      return c;
    },
    insert: (...args: unknown[]) => {
      op = "insert";
      record(table, "insert", args);
      return result();
    },
    eq: (...args: unknown[]) => {
      record(table, "eq", args);
      return c;
    },
    in: (...args: unknown[]) => {
      record(table, "in", args);
      inFilters.push([args[0] as string, args[1] as unknown[]]);
      return c;
    },
    not: (...args: unknown[]) => {
      record(table, "not", args);
      return c;
    },
    maybeSingle: () => result(),
    then: (resolve: (v: Result) => void, reject: (e: unknown) => void) =>
      result().then(resolve, reject),
  };
  return c;
}

const signOut = jest.fn(async (..._args: unknown[]) => {
  record("auth", "signOut", _args);
  return { error: null };
});

jest.mock("@/src/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: state.user }, error: null }),
      signOut: (...args: unknown[]) => signOut(...args),
    },
  }),
}));

const reauthClientOptions: unknown[] = [];
const reauthSignOut = jest.fn(
  async (..._args: unknown[]): Promise<{ error: unknown }> => {
    record("reauth", "signOut", _args);
    return { error: null };
  },
);
jest.mock("@supabase/supabase-js", () => ({
  createClient: (...args: unknown[]) => {
    reauthClientOptions.push(args[2]);
    return {
      auth: {
        signOut: (...args: unknown[]) => reauthSignOut(...args),
        signInWithPassword: async (creds: unknown) => {
          record("reauth", "signInWithPassword", [creds]);
          if (state.signInError) return { data: { user: null }, error: state.signInError };
          return { data: { user: { id: state.signInUserId ?? state.user?.id } }, error: null };
        },
      },
    };
  },
}));

const adminFactory = jest.fn(() => ({
  from: (table: string) => chain(table),
  storage: {
    from: (bucket: string) => ({
      list: async (prefix: string, opts: { limit?: number; offset?: number }) => {
        record("storage", "list", [bucket, prefix, opts]);
        if (state.listError) return { data: null, error: state.listError };
        // 실제 Storage처럼 limit·offset 페이지로 자른다
        const offset = opts?.offset ?? 0;
        const limit = opts?.limit ?? 100;
        return { data: (state.storage[prefix] ?? []).slice(offset, offset + limit), error: null };
      },
      remove: async (paths: string[]) => {
        record("storage", "remove", [bucket, paths]);
        return { data: null, error: state.removeError };
      },
    }),
  },
  auth: {
    admin: {
      deleteUser: async (...args: unknown[]) => {
        record("auth", "deleteUser", args);
        return { data: null, error: state.deleteUserError };
      },
    },
  },
}));

jest.mock("@/src/lib/supabase/admin", () => ({
  createAdminClient: () => adminFactory(),
}));

import { getWithdrawalPreview, withdrawAccount } from "@/src/app/actions/accountAction";
import { initialWithdrawState, WITHDRAWAL_ERROR } from "@/src/lib/account/withdrawal";

const U = "u1";
const PREV = initialWithdrawState;

function form(values: Record<string, string>) {
  const fd = new FormData();
  Object.entries(values).forEach(([k, v]) => fd.append(k, v));
  return fd;
}
const VALID = { password: "pw", confirm_ack: "on", reason: "privacy" };

const ops = (target: string, op: string) =>
  state.log.filter((l) => l.target === target && l.op === op);
const called = (target: string, op: string) => ops(target, op).length > 0;

let errorSpy: jest.SpyInstance;
let warnSpy: jest.SpyInstance;

beforeEach(() => {
  process.env.ACCOUNT_WITHDRAWAL_ENABLED = "true";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
  state.user = { id: U, email: "a@example.com" };
  state.signInError = null;
  state.signInUserId = null;
  state.select = {
    org_members: { data: [], error: null },
    applications: {
      data: [
        { id: "d1", is_complete: false },
        { id: "s1", is_complete: true },
      ],
      error: null,
    },
    application_files: {
      data: [
        { id: "f1", application_id: "d1", storage_path: `${U}/d1/a/1_x.pdf` },
        { id: "f2", application_id: "s1", storage_path: `${U}/s1/a/2_y.pdf` },
      ],
      error: null,
    },
  };
  state.deleteError = {};
  state.insertError = null;
  state.storage = {
    [U]: [
      { name: "d1", id: null },
      { name: "s1", id: null },
    ],
    [`${U}/d1`]: [{ name: "a", id: null }],
    [`${U}/d1/a`]: [{ name: "1_x.pdf", id: "o1" }],
    [`${U}/s1`]: [{ name: "a", id: null }],
    [`${U}/s1/a`]: [{ name: "2_y.pdf", id: "o2" }],
  };
  state.listError = null;
  state.removeError = null;
  state.deleteUserError = null;
  state.log = [];
  reauthClientOptions.length = 0;
  signOut.mockClear();
  reauthSignOut.mockReset();
  reauthSignOut.mockImplementation(async (..._args: unknown[]) => {
    record("reauth", "signOut", _args);
    return { error: null };
  });
  adminFactory.mockClear();
  errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
  warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  errorSpy.mockRestore();
  warnSpy.mockRestore();
});

// ============================================
// withdrawAccount
// ============================================
describe("withdrawAccount", () => {
  it("기능 플래그가 꺼져 있으면 거부 (아무 호출도 없음)", async () => {
    process.env.ACCOUNT_WITHDRAWAL_ENABLED = "false";
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res).toEqual({ ok: false, error: WITHDRAWAL_ERROR.disabled, code: "disabled" });
    expect(adminFactory).not.toHaveBeenCalled();
    expect(state.log).toEqual([]);
  });

  it("비로그인이면 세션 만료 문구", async () => {
    state.user = null;
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res).toEqual({ ok: false, error: WITHDRAWAL_ERROR.session_expired, code: "session_expired" });
    expect(adminFactory).not.toHaveBeenCalled();
  });

  it("입력 오류면 재인증·admin 호출 0회", async () => {
    const res = await withdrawAccount(PREV, form({ password: "pw" }));
    expect(res).toEqual({ ok: false, error: WITHDRAWAL_ERROR.confirm_required, code: "confirm_required" });
    expect(adminFactory).not.toHaveBeenCalled();
    expect(called("reauth", "signInWithPassword")).toBe(false);

    const res2 = await withdrawAccount(PREV, form({ ...VALID, reason: "hack" }));
    expect(res2).toEqual({ ok: false, error: WITHDRAWAL_ERROR.invalid_reason, code: "invalid_reason" });
    expect(adminFactory).not.toHaveBeenCalled();
  });

  it("비밀번호 오류면 deleteUser 미호출, admin 미생성", async () => {
    state.signInError = { status: 400, code: "invalid_credentials", message: "x" };
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res).toEqual({ ok: false, error: WITHDRAWAL_ERROR.password_mismatch, code: "password_mismatch" });
    expect(adminFactory).not.toHaveBeenCalled();
    expect(called("auth", "deleteUser")).toBe(false);
    expect(signOut).not.toHaveBeenCalled();
  });

  it("재인증 429는 요청 과다", async () => {
    state.signInError = { status: 429, code: "over_request_rate_limit" };
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res).toEqual({
      ok: false,
      error: WITHDRAWAL_ERROR.rate_limited,
      code: "rate_limited",
    });
    expect(adminFactory).not.toHaveBeenCalled();
    expect(called("auth", "deleteUser")).toBe(false);
  });

  it("invalid_credentials가 아닌 400(email_not_confirmed 등)은 일반 오류", async () => {
    for (const err of [
      { status: 400, code: "email_not_confirmed" },
      { status: 400, code: "validation_failed" },
      { status: 400 },
      { status: 500, code: "unexpected_failure" },
    ]) {
      state.signInError = err;
      const res = await withdrawAccount(PREV, form(VALID));
      expect(res).toEqual({ ok: false, error: WITHDRAWAL_ERROR.generic, code: "generic" });
    }
    expect(adminFactory).not.toHaveBeenCalled();
  });

  it("status 없이 code만 invalid_credentials여도 비밀번호 불일치", async () => {
    state.signInError = { code: "invalid_credentials" };
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res.code).toBe("password_mismatch");
  });

  it("재인증 실패(세션 미생성)면 재인증 세션 정리 호출 없음", async () => {
    state.signInError = { status: 400, code: "invalid_credentials" };
    await withdrawAccount(PREV, form(VALID));
    expect(reauthSignOut).not.toHaveBeenCalled();
  });

  it("재인증 뒤 차단·오류로 끝나면 재인증 세션만 local scope로 정리", async () => {
    state.select.org_members = { data: [{ org_id: "o1" }], error: null };
    await withdrawAccount(PREV, form(VALID));
    expect(reauthSignOut).toHaveBeenCalledTimes(1);
    expect(reauthSignOut).toHaveBeenCalledWith({ scope: "local" });
    // 쿠키 세션(로그인 상태)은 건드리지 않는다
    expect(signOut).not.toHaveBeenCalled();

    reauthSignOut.mockClear();
    state.select.org_members = { data: [], error: null };
    state.deleteUserError = { message: "x" };
    await withdrawAccount(PREV, form(VALID));
    expect(reauthSignOut).toHaveBeenCalledWith({ scope: "local" });

    reauthSignOut.mockClear();
    state.deleteUserError = null;
    state.signInUserId = "someone-else";
    await withdrawAccount(PREV, form(VALID));
    expect(reauthSignOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("재인증 세션 정리가 실패(throw·error)해도 원래 오류를 그대로 반환", async () => {
    state.select.org_members = { data: [{ org_id: "o1" }], error: null };
    reauthSignOut.mockImplementationOnce(async () => {
      throw new Error("network");
    });
    expect(await withdrawAccount(PREV, form(VALID))).toEqual({
      ok: false,
      error: WITHDRAWAL_ERROR.blocked,
      code: "blocked",
    });
    reauthSignOut.mockImplementationOnce(async () => ({ error: { status: 403 } }));
    expect((await withdrawAccount(PREV, form(VALID))).code).toBe("blocked");
  });

  it("성공하면 재인증 세션 정리를 따로 호출하지 않는다 (deleteUser가 세션을 지움)", async () => {
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res.ok).toBe(true);
    expect(reauthSignOut).not.toHaveBeenCalled();
  });

  it("오류 code는 WITHDRAWAL_ERROR 키, error는 그 문구 (하위 호환)", async () => {
    state.user = null;
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res.code).not.toBeNull();
    expect(res.error).toBe(WITHDRAWAL_ERROR[res.code!]);
  });

  it("재인증은 세션을 저장하지 않는 별도 클라이언트로, getUser의 이메일로 한다", async () => {
    await withdrawAccount(PREV, form({ ...VALID, email: "evil@example.com" }));
    expect(ops("reauth", "signInWithPassword")[0].args[0]).toEqual({
      email: "a@example.com",
      password: "pw",
    });
    expect(reauthClientOptions[0]).toEqual({
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  });

  it("재인증 결과의 uid가 다르면 중단", async () => {
    state.signInUserId = "someone-else";
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res).toEqual({ ok: false, error: WITHDRAWAL_ERROR.generic, code: "generic" });
    expect(called("auth", "deleteUser")).toBe(false);
  });

  it("운영기관 구성원이면 차단 문구, 삭제 없음", async () => {
    state.select.org_members = { data: [{ org_id: "o1" }], error: null };
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res).toEqual({ ok: false, error: WITHDRAWAL_ERROR.blocked, code: "blocked" });
    expect(called("storage", "remove")).toBe(false);
    expect(called("applications", "delete")).toBe(false);
    expect(called("auth", "deleteUser")).toBe(false);
  });

  it("org_members 조회 오류면 중단", async () => {
    state.select.org_members = { data: null, error: { message: "x" } };
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res).toEqual({ ok: false, error: WITHDRAWAL_ERROR.generic, code: "generic" });
    expect(called("auth", "deleteUser")).toBe(false);
  });

  it("Storage list 오류면 삭제 없이 중단", async () => {
    state.listError = { message: "x" };
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res).toEqual({ ok: false, error: WITHDRAWAL_ERROR.generic, code: "generic" });
    expect(called("storage", "remove")).toBe(false);
    expect(called("auth", "deleteUser")).toBe(false);
  });

  it("Storage remove 오류면 DB 삭제·deleteUser 미호출", async () => {
    state.removeError = { message: "x" };
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res).toEqual({ ok: false, error: WITHDRAWAL_ERROR.generic, code: "generic" });
    expect(called("application_files", "delete")).toBe(false);
    expect(called("applications", "delete")).toBe(false);
    expect(called("auth", "deleteUser")).toBe(false);
  });

  it("draft 첨부 삭제 오류면 deleteUser 미호출", async () => {
    state.deleteError.application_files = { message: "x" };
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res).toEqual({ ok: false, error: WITHDRAWAL_ERROR.generic, code: "generic" });
    expect(called("applications", "delete")).toBe(false);
    expect(called("auth", "deleteUser")).toBe(false);
  });

  it("draft 지원서 삭제 오류면 deleteUser 미호출", async () => {
    state.deleteError.applications = { message: "x" };
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res).toEqual({ ok: false, error: WITHDRAWAL_ERROR.generic, code: "generic" });
    expect(called("auth", "deleteUser")).toBe(false);
  });

  it("deleteUser 오류면 signOut 미호출", async () => {
    state.deleteUserError = { message: "Database error deleting user" };
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res).toEqual({ ok: false, error: WITHDRAWAL_ERROR.generic, code: "generic" });
    expect(signOut).not.toHaveBeenCalled();
    expect(called("account_withdrawal_logs", "insert")).toBe(false);
  });

  it("로그 기록 실패해도 성공으로 처리", async () => {
    state.insertError = { message: "x" };
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res).toEqual({ ok: true, error: "", code: null });
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("signOut이 throw해도 성공", async () => {
    signOut.mockImplementationOnce(async () => {
      throw new Error("403");
    });
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res).toEqual({ ok: true, error: "", code: null });
  });

  it("성공: 호출 순서 (재인증 → 차단 확인 → 수집 → draft 재확인 → Storage → 첨부 → 지원서 → deleteUser → 로그 → signOut)", async () => {
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res).toEqual({ ok: true, error: "", code: null });

    const seq = state.log
      .filter((l) =>
        [
          "reauth:signInWithPassword",
          "org_members:select",
          "applications:select",
          "application_files:select",
          "storage:list",
          "storage:remove",
          "application_files:delete",
          "applications:delete",
          "auth:deleteUser",
          "account_withdrawal_logs:insert",
          "auth:signOut",
        ].includes(`${l.target}:${l.op}`),
      )
      .map((l) => `${l.target}:${l.op}`)
      .filter((v, i, arr) => arr[i - 1] !== v); // 연속 list는 하나로
    expect(seq).toEqual([
      "reauth:signInWithPassword",
      "org_members:select",
      "applications:select",
      "application_files:select",
      "storage:list",
      "applications:select",
      "storage:remove",
      "application_files:delete",
      "applications:delete",
      "auth:deleteUser",
      "account_withdrawal_logs:insert",
      "auth:signOut",
    ]);
  });

  it("is_complete가 null인 지원서도 draft로 지운다 (CHECK 제약에 막혀 deleteUser가 실패하지 않게)", async () => {
    state.select.applications = {
      data: [
        { id: "n1", is_complete: null },
        { id: "s1", is_complete: true },
      ],
      error: null,
    };
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res).toEqual({ ok: true, error: "", code: null });
    const deleteIdx = state.log.findIndex(
      (l) => l.target === "applications" && l.op === "delete",
    );
    const afterDelete = state.log
      .slice(deleteIdx)
      .filter((l) => l.target === "applications")
      .map((l) => [l.op, ...l.args]);
    expect(afterDelete).toEqual(
      expect.arrayContaining([
        ["in", "id", ["n1"]],
        ["not", "is_complete", "is", true],
      ]),
    );
    expect(afterDelete).not.toContainEqual(["eq", "is_complete", false]);
  });

  it("delete 조건: is_complete가 true가 아님(false·null), user_id=uid, 제출 지원서 id는 대상 아님", async () => {
    await withdrawAccount(PREV, form(VALID));
    const appWhere = state.log.filter(
      (l) => l.target === "applications" && (l.op === "eq" || l.op === "in"),
    );
    // select의 eq(user_id) 다음에 delete 조건이 온다
    const deleteIdx = state.log.findIndex(
      (l) => l.target === "applications" && l.op === "delete",
    );
    const afterDelete = state.log
      .slice(deleteIdx)
      .filter(
        (l) =>
          l.target === "applications" &&
          (l.op === "eq" || l.op === "in" || l.op === "not"),
      )
      .map((l) => [l.op, ...l.args]);
    expect(afterDelete).toEqual(
      expect.arrayContaining([
        ["in", "id", ["d1"]],
        ["eq", "user_id", U],
        ["not", "is_complete", "is", true],
      ]),
    );
    expect(appWhere.length).toBeGreaterThan(0);

    const fileDeleteIdx = state.log.findIndex(
      (l) => l.target === "application_files" && l.op === "delete",
    );
    const fileWhere = state.log
      .slice(fileDeleteIdx)
      .filter((l) => l.target === "application_files" && l.op === "in")
      .map((l) => l.args);
    expect(fileWhere).toEqual(
      expect.arrayContaining([
        ["id", ["f1"]],
        ["application_id", ["d1"]],
      ]),
    );

    // Storage는 draft 첨부만, 제출 첨부는 남긴다
    const removed = ops("storage", "remove").flatMap((l) => l.args[1] as string[]);
    expect(removed).toEqual([`${U}/d1/a/1_x.pdf`]);
    expect(ops("storage", "remove")[0].args[0]).toBe("applications");
  });

  it("deleteUser는 getUser의 uid로 하드 삭제, 폼의 userId는 무시", async () => {
    await withdrawAccount(PREV, form({ ...VALID, userId: "victim", user_id: "victim" }));
    expect(ops("auth", "deleteUser")[0].args).toEqual([U, false]);
    expect(ops("applications", "eq").every((l) => l.args[1] !== "victim")).toBe(true);
    expect(ops("org_members", "eq")[0].args).toEqual(["user_id", U]);
  });

  it("로그에는 건수와 사유 코드만", async () => {
    await withdrawAccount(PREV, form(VALID));
    expect(ops("account_withdrawal_logs", "insert")[0].args[0]).toEqual({
      drafts_deleted: 1,
      files_deleted: 1,
      submitted_retained: 1,
      reason_code: "privacy",
    });
  });

  it("사유를 고르지 않으면 reason_code null", async () => {
    await withdrawAccount(PREV, form({ password: "pw", confirm_ack: "on" }));
    expect(
      (ops("account_withdrawal_logs", "insert")[0].args[0] as { reason_code: unknown })
        .reason_code,
    ).toBeNull();
  });

  it("Storage remove는 100개 단위로 나눈다", async () => {
    state.select.applications = { data: [], error: null };
    state.storage = {
      [U]: Array.from({ length: 250 }, (_, i) => ({ name: `f${i}`, id: `o${i}` })),
    };
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res.ok).toBe(true);
    const batches = ops("storage", "remove").map((l) => (l.args[1] as string[]).length);
    expect(batches).toEqual([100, 100, 50]);
    // 지원서가 없으면 application_files 조회·삭제 없음
    expect(called("application_files", "select")).toBe(false);
    expect(called("applications", "delete")).toBe(false);
  });

  it("지원서·객체가 없으면 remove 없이 deleteUser", async () => {
    state.select.applications = { data: [], error: null };
    state.storage = {};
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res).toEqual({ ok: true, error: "", code: null });
    expect(called("storage", "remove")).toBe(false);
    expect(called("auth", "deleteUser")).toBe(true);
  });

  it("Storage list는 3단까지만 재귀", async () => {
    state.select.applications = { data: [], error: null };
    state.storage = {
      [U]: [{ name: "a", id: null }],
      [`${U}/a`]: [{ name: "b", id: null }],
      [`${U}/a/b`]: [{ name: "c", id: null }, { name: "file", id: "o1" }],
      [`${U}/a/b/c`]: [{ name: "deep", id: "o2" }],
    };
    await withdrawAccount(PREV, form(VALID));
    const prefixes = ops("storage", "list").map((l) => l.args[1]);
    expect(prefixes).toEqual([U, `${U}/a`, `${U}/a/b`]);
    expect(ops("storage", "remove")[0].args[1]).toEqual([`${U}/a/b/file`]);
  });

  it("수집 뒤 draft가 제출되면 아무것도 지우지 않고 중단", async () => {
    let appSelects = 0;
    const base = state.select.applications;
    Object.defineProperty(state.select, "applications", {
      configurable: true,
      enumerable: true,
      get() {
        appSelects += 1;
        // 1회: 수집, 2회: 삭제 직전 재확인 (d1이 그 사이 제출됨)
        return appSelects === 1
          ? base
          : { data: [{ id: "d1", is_complete: true }], error: null };
      },
    });
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res).toEqual({ ok: false, error: WITHDRAWAL_ERROR.generic, code: "generic" });
    expect(called("storage", "remove")).toBe(false);
    expect(called("application_files", "delete")).toBe(false);
    expect(called("applications", "delete")).toBe(false);
    expect(called("auth", "deleteUser")).toBe(false);
  });

  it("재확인 조회 오류면 삭제 없이 중단", async () => {
    let appSelects = 0;
    const base = state.select.applications;
    Object.defineProperty(state.select, "applications", {
      configurable: true,
      enumerable: true,
      get() {
        appSelects += 1;
        return appSelects === 1 ? base : { data: null, error: { message: "x" } };
      },
    });
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res.code).toBe("generic");
    expect(called("storage", "remove")).toBe(false);
    expect(called("auth", "deleteUser")).toBe(false);
  });

  it("수집 뒤 새 제출 지원서가 생기면(경합 1) Storage·첨부·지원서 삭제·deleteUser 없이 중단", async () => {
    // 수집 때는 d1·s1만 있었는데, Storage list 전에 다른 탭에서 n1을 만들고 첨부를 올린 뒤 제출
    state.storage = {
      ...state.storage,
      [U]: [...state.storage[U], { name: "n1", id: null }],
      [`${U}/n1`]: [{ name: "a", id: null }],
      [`${U}/n1/a`]: [{ name: "9_new.pdf", id: "o9" }],
    };
    let appSelects = 0;
    const base = state.select.applications;
    Object.defineProperty(state.select, "applications", {
      configurable: true,
      enumerable: true,
      get() {
        appSelects += 1;
        return appSelects === 1
          ? base
          : {
              data: [
                { id: "d1", is_complete: false },
                { id: "s1", is_complete: true },
                { id: "n1", is_complete: true },
              ],
              error: null,
            };
      },
    });
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res).toEqual({ ok: false, error: WITHDRAWAL_ERROR.generic, code: "generic" });
    expect(called("storage", "remove")).toBe(false);
    expect(called("application_files", "delete")).toBe(false);
    expect(called("applications", "delete")).toBe(false);
    expect(called("auth", "deleteUser")).toBe(false);
    expect(called("account_withdrawal_logs", "insert")).toBe(false);
    expect(reauthSignOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("수집 뒤 새 draft가 생겨도 중단 (그 첨부가 삭제 후보이고 곧 제출될 수 있음)", async () => {
    let appSelects = 0;
    const base = state.select.applications;
    Object.defineProperty(state.select, "applications", {
      configurable: true,
      enumerable: true,
      get() {
        appSelects += 1;
        return appSelects === 1
          ? base
          : {
              data: [
                { id: "d1", is_complete: false },
                { id: "s1", is_complete: true },
                { id: "n2", is_complete: null },
              ],
              error: null,
            };
      },
    });
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res.code).toBe("generic");
    expect(called("storage", "remove")).toBe(false);
    expect(called("application_files", "delete")).toBe(false);
    expect(called("applications", "delete")).toBe(false);
    expect(called("auth", "deleteUser")).toBe(false);
  });

  it("draft가 없던 사용자도 재확인한다 (지원서 0건 → 새 제출 지원서 등장 시 중단)", async () => {
    state.select.applications = { data: [], error: null };
    state.storage = {
      [U]: [{ name: "n1", id: null }],
      [`${U}/n1`]: [{ name: "a", id: null }],
      [`${U}/n1/a`]: [{ name: "9_new.pdf", id: "o9" }],
    };
    let appSelects = 0;
    Object.defineProperty(state.select, "applications", {
      configurable: true,
      enumerable: true,
      get() {
        appSelects += 1;
        return appSelects === 1
          ? { data: [], error: null }
          : { data: [{ id: "n1", is_complete: true }], error: null };
      },
    });
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res.code).toBe("generic");
    expect(appSelects).toBe(2);
    expect(called("storage", "remove")).toBe(false);
    expect(called("auth", "deleteUser")).toBe(false);
  });

  it("재확인 결과가 수집과 같으면 정상 진행 (제출 지원서 s1이 그대로 있어도 중단하지 않음)", async () => {
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res).toEqual({ ok: true, error: "", code: null });
    const removed = ops("storage", "remove").flatMap((l) => l.args[1] as string[]);
    expect(removed).toEqual([`${U}/d1/a/1_x.pdf`]);
    expect(called("auth", "deleteUser")).toBe(true);
  });

  it("재확인은 user_id 전체로 조회, 그 사이 사라진 draft는 삭제 대상에서 뺀다", async () => {
    state.select.applications = {
      data: [
        { id: "d1", is_complete: false },
        { id: "d2", is_complete: null },
        { id: "s1", is_complete: true },
      ],
      error: null,
    };
    state.select.application_files = {
      data: [
        { id: "f1", application_id: "d1", storage_path: `${U}/d1/a/1_x.pdf` },
        { id: "f3", application_id: "d2", storage_path: `${U}/d2/a/3_z.pdf` },
        { id: "f2", application_id: "s1", storage_path: `${U}/s1/a/2_y.pdf` },
      ],
      error: null,
    };
    let appSelects = 0;
    const base = state.select.applications;
    Object.defineProperty(state.select, "applications", {
      configurable: true,
      enumerable: true,
      get() {
        appSelects += 1;
        // d2는 사용자가 그 사이 직접 삭제
        return appSelects === 1
          ? base
          : { data: [{ id: "d1", is_complete: false }], error: null };
      },
    });
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res.ok).toBe(true);

    const selectIdxs = state.log
      .map((l, i) => (l.target === "applications" && l.op === "select" ? i : -1))
      .filter((i) => i >= 0);
    expect(selectIdxs).toHaveLength(2);
    const recheckWhere = state.log
      .slice(selectIdxs[1], selectIdxs[1] + 3)
      .filter((l) => l.target === "applications" && l.op !== "select")
      .map((l) => [l.op, ...l.args]);
    // draft id로 좁히지 않는다 (수집 뒤 새로 생긴 지원서를 잡기 위해)
    expect(recheckWhere).toEqual([["eq", "user_id", U]]);

    const fileDeleteIdx = state.log.findIndex(
      (l) => l.target === "application_files" && l.op === "delete",
    );
    const fileWhere = state.log
      .slice(fileDeleteIdx)
      .filter((l) => l.target === "application_files" && l.op === "in")
      .map((l) => l.args);
    // 제출 지원서(s1)의 첨부 f2는 어떤 조건에도 들어가지 않는다
    expect(fileWhere).toEqual([
      ["id", ["f1"]],
      ["application_id", ["d1"]],
    ]);
    const appDeleteIdx = state.log.findIndex(
      (l) => l.target === "applications" && l.op === "delete",
    );
    expect(
      state.log
        .slice(appDeleteIdx)
        .find((l) => l.target === "applications" && l.op === "in")?.args,
    ).toEqual(["id", ["d1"]]);
    expect(
      (ops("account_withdrawal_logs", "insert")[0].args[0] as { drafts_deleted: number })
        .drafts_deleted,
    ).toBe(1);
    // Storage는 제출 첨부 경로를 지우지 않는다
    const removed = ops("storage", "remove").flatMap((l) => l.args[1] as string[]);
    expect(removed).not.toContain(`${U}/s1/a/2_y.pdf`);
  });

  it("Storage list는 1000개가 차면 offset을 늘려 다음 페이지를 가져온다 (1000개 초과)", async () => {
    state.select.applications = { data: [], error: null };
    state.storage = {
      [U]: Array.from({ length: 2300 }, (_, i) => ({ name: `f${i}`, id: `o${i}` })),
    };
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res.ok).toBe(true);
    expect(ops("storage", "list").map((l) => l.args[2])).toEqual([
      { limit: 1000, offset: 0 },
      { limit: 1000, offset: 1000 },
      { limit: 1000, offset: 2000 },
    ]);
    const removed = ops("storage", "remove").flatMap((l) => l.args[1] as string[]);
    expect(removed).toHaveLength(2300);
    expect(new Set(removed).size).toBe(2300);
  });

  it("하위 폴더도 1000개 초과면 페이지를 넘긴다", async () => {
    state.select.applications = { data: [], error: null };
    state.storage = {
      [U]: [{ name: "d1", id: null }],
      [`${U}/d1`]: [{ name: "a", id: null }],
      [`${U}/d1/a`]: Array.from({ length: 1001 }, (_, i) => ({ name: `x${i}`, id: `o${i}` })),
    };
    await withdrawAccount(PREV, form(VALID));
    const deep = ops("storage", "list").filter((l) => l.args[1] === `${U}/d1/a`);
    expect(deep.map((l) => (l.args[2] as { offset: number }).offset)).toEqual([0, 1000]);
    const removed = ops("storage", "remove").flatMap((l) => l.args[1] as string[]);
    expect(removed).toHaveLength(1001);
  });

  it("Storage list가 정확히 1000개면 빈 다음 페이지를 확인하고 멈춘다", async () => {
    state.select.applications = { data: [], error: null };
    state.storage = {
      [U]: Array.from({ length: 1000 }, (_, i) => ({ name: `f${i}`, id: `o${i}` })),
    };
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res.ok).toBe(true);
    expect(ops("storage", "list").map((l) => (l.args[2] as { offset: number }).offset)).toEqual([
      0, 1000,
    ]);
  });

  it("두 번째 페이지 list 오류면 삭제 없이 중단", async () => {
    state.select.applications = { data: [], error: null };
    state.storage = {
      [U]: Array.from({ length: 1500 }, (_, i) => ({ name: `f${i}`, id: `o${i}` })),
    };
    let calls = 0;
    Object.defineProperty(state, "listError", {
      configurable: true,
      get: () => (calls++ === 0 ? null : { message: "x" }),
    });
    const res = await withdrawAccount(PREV, form(VALID));
    Object.defineProperty(state, "listError", {
      configurable: true,
      writable: true,
      enumerable: true,
      value: null,
    });
    expect(res.code).toBe("generic");
    expect(called("storage", "remove")).toBe(false);
    expect(called("auth", "deleteUser")).toBe(false);
  });

  it("admin 클라이언트 생성 실패(환경변수 없음)면 일반 오류", async () => {
    adminFactory.mockImplementationOnce(() => {
      throw new Error("env");
    });
    const res = await withdrawAccount(PREV, form(VALID));
    expect(res).toEqual({ ok: false, error: WITHDRAWAL_ERROR.generic, code: "generic" });
  });
});

// ============================================
// getWithdrawalPreview
// ============================================
describe("getWithdrawalPreview", () => {
  it("기능 플래그가 꺼져 있으면 거부", async () => {
    delete process.env.ACCOUNT_WITHDRAWAL_ENABLED;
    expect(await getWithdrawalPreview()).toEqual({
      success: false,
      error: WITHDRAWAL_ERROR.disabled,
    });
    expect(adminFactory).not.toHaveBeenCalled();
  });

  it("비로그인", async () => {
    state.user = null;
    expect(await getWithdrawalPreview()).toEqual({
      success: false,
      error: WITHDRAWAL_ERROR.session_expired,
    });
  });

  it("운영기관 구성원이면 blocked + 기관명", async () => {
    state.select.org_members = { data: [{ org_id: "o1" }], error: null };
    state.select.organizations = { data: { name: "테스트기관" }, error: null };
    expect(await getWithdrawalPreview()).toEqual({
      success: true,
      data: { status: "blocked", reason: "org_member", orgName: "테스트기관" },
    });
  });

  it("기관명을 못 가져오면 대체 이름", async () => {
    state.select.org_members = { data: [{ org_id: "o1" }], error: null };
    state.select.organizations = { data: null, error: null };
    const res = await getWithdrawalPreview();
    expect(res).toEqual({
      success: true,
      data: { status: "blocked", reason: "org_member", orgName: "소속 기관" },
    });
  });

  it("건수와 가장 늦은 보관 만료일 (제출 지원서만 기준)", async () => {
    state.select.applications = {
      data: [
        { id: "d1", is_complete: false, programs: { deadline: "2030-01-31" } },
        { id: "s1", is_complete: true, programs: { deadline: "2026-08-31T14:59:00+00:00" } },
        { id: "s2", is_complete: true, programs: [{ deadline: "2026-06-18" }] },
        { id: "s3", is_complete: true, programs: null },
      ],
      error: null,
    };
    expect(await getWithdrawalPreview()).toEqual({
      success: true,
      data: { status: "ok", draftCount: 1, submittedCount: 3, lastRetainUntil: "2027-02-28" },
    });
    expect(ops("applications", "eq")[0].args).toEqual(["user_id", U]);
  });

  it("제출 지원서가 없으면 lastRetainUntil null", async () => {
    state.select.applications = { data: [], error: null };
    expect(await getWithdrawalPreview()).toEqual({
      success: true,
      data: { status: "ok", draftCount: 0, submittedCount: 0, lastRetainUntil: null },
    });
  });

  it("조회 오류면 실패", async () => {
    state.select.applications = { data: null, error: { message: "x" } };
    const res = await getWithdrawalPreview();
    expect(res.success).toBe(false);
  });
});
