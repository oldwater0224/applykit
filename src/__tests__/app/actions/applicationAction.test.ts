// createApplication / updateApplication / uploadApplicationFile 의 서버 마감 확인(#58)
// deleteApplication / deleteApplicationFile 은 마감과 무관하게 작성 중이면 삭제 허용(#58 S6)
// Supabase 클라이언트는 목으로 대체하고, 테이블별 응답과 호출 기록만 다룬다.

type Result = { data: unknown; error: unknown };

const state: {
  user: { id: string } | null;
  // 테이블별 단건 조회 응답 (single / maybeSingle)
  fetch: Record<string, Result>;
  // insert/update/delete 결과 에러 (DB 트리거·제약 거부 흉내)
  writeError?: unknown;
  // 테이블별 목록 조회 응답 (await select().eq())
  list: Record<string, Result>;
  // delete().select()가 돌려주는 실제 삭제된 행
  deletedRows: unknown[];
  calls: Array<{ table: string; op: string; args: unknown[] }>;
} = { user: null, fetch: {}, list: {}, deletedRows: [], calls: [] };

function chain(table: string) {
  const record = (op: string, args: unknown[]) =>
    state.calls.push({ table, op, args });
  const fetched = async () =>
    state.fetch[table] ?? { data: null, error: { message: "no mock" } };
  const writeResult = async () =>
    state.writeError
      ? { data: null, error: state.writeError }
      : { data: { id: "new-app" }, error: null };
  let isWrite = false;
  let isDelete = false;
  const c = {
    select: (...args: unknown[]) => {
      record("select", args);
      return c;
    },
    insert: (...args: unknown[]) => {
      isWrite = true;
      record("insert", args);
      return c;
    },
    update: (...args: unknown[]) => {
      isWrite = true;
      record("update", args);
      return c;
    },
    delete: (...args: unknown[]) => {
      isWrite = true;
      isDelete = true;
      record("delete", args);
      return c;
    },
    eq: (...args: unknown[]) => {
      record("eq", args);
      return c;
    },
    not: (...args: unknown[]) => {
      record("not", args);
      return c;
    },
    single: () => (isWrite ? writeResult() : fetched()),
    maybeSingle: () => fetched(),
    // update(...).eq(...), delete(...).select(...), 목록 조회를 await할 때
    then: (resolve: (v: Result) => void) => {
      if (!isWrite) return resolve(state.list[table] ?? { data: null, error: null });
      const error = state.writeError ?? null;
      resolve({ data: isDelete && !error ? state.deletedRows : null, error });
    },
  };
  return c;
}

const storageUpload = jest.fn(async () => ({
  data: { path: "stored/path" },
  error: null,
}));
const storageRemove = jest.fn(
  async (paths: string[]): Promise<Result> => ({
    data: paths.map((name) => ({ name })),
    error: null,
  }),
);

jest.mock("@/src/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
    from: (table: string) => {
      state.calls.push({ table, op: "from", args: [] });
      return chain(table);
    },
    storage: {
      from: () => ({ upload: storageUpload, remove: storageRemove }),
    },
  }),
}));

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));

import {
  createApplication,
  deleteApplication,
  updateApplication,
} from "@/src/app/actions/applicationAction";
import {
  deleteApplicationFile,
  uploadApplicationFile,
} from "@/src/app/actions/applicationFileAction";

// 현재 시각: 2026-10-20 18:00 KST
const NOW = new Date("2026-10-20T09:00:00Z");
const PAST = "2026-10-20T08:59:59+00:00"; // 1초 전 마감
const FUTURE = "2026-10-20T09:00:01+00:00"; // 1초 뒤 마감

const DEADLINE_ERROR = "마감된 공고입니다. 지원서를 제출할 수 없습니다.";
const NOT_ACTIVE_ERROR = "현재 모집 중인 공고가 아닙니다.";

const writes = (op: "insert" | "update" | "delete", table = "applications") =>
  state.calls.filter((c) => c.table === table && c.op === op);

beforeAll(() => {
  jest.useFakeTimers({ now: NOW });
});
afterAll(() => {
  jest.useRealTimers();
});

beforeEach(() => {
  state.user = { id: "u1" };
  state.fetch = {};
  state.list = {};
  state.deletedRows = [{ id: "a1" }];
  state.calls = [];
  state.writeError = undefined;
  storageUpload.mockClear();
  storageRemove.mockClear();
});

// ============================================
// createApplication
// ============================================
describe("createApplication 마감 확인", () => {
  const input = { program_id: "p1", form_data: {}, is_complete: true };

  function program(
    deadline: string | null,
    status = "active",
    applications: { id: string }[] = [],
  ) {
    state.fetch.programs = {
      data: { id: "p1", status, deadline, applications },
      error: null,
    };
  }

  it("마감 전이면 insert (즉시 제출)", async () => {
    program(FUTURE);
    const res = await createApplication(input);
    expect(res).toEqual({ success: true, data: { id: "new-app" } });
    expect(writes("insert")).toHaveLength(1);
  });

  it("마감일이 없으면 insert", async () => {
    program(null);
    const res = await createApplication({ ...input, is_complete: false });
    expect(res.success).toBe(true);
  });

  it("마감 후 즉시 제출 거부", async () => {
    program(PAST);
    const res = await createApplication(input);
    expect(res).toEqual({ success: false, error: DEADLINE_ERROR });
    expect(writes("insert")).toHaveLength(0);
  });

  it("마감 후 임시저장(is_complete=false)도 거부", async () => {
    program(PAST);
    const res = await createApplication({ ...input, is_complete: false });
    expect(res).toEqual({ success: false, error: DEADLINE_ERROR });
    expect(writes("insert")).toHaveLength(0);
  });

  it("closed/draft 공고는 마감 전이어도 거부", async () => {
    for (const status of ["closed", "draft"]) {
      state.calls = [];
      program(FUTURE, status);
      const res = await createApplication(input);
      expect(res).toEqual({ success: false, error: NOT_ACTIVE_ERROR });
      expect(writes("insert")).toHaveLength(0);
    }
  });

  it("공고를 찾지 못하면 거부", async () => {
    state.fetch.programs = { data: null, error: null };
    const res = await createApplication(input);
    expect(res).toEqual({ success: false, error: "공고를 찾을 수 없습니다." });
    expect(writes("insert")).toHaveLength(0);
  });

  it("공고 조회는 내 지원서 임베드와 한 번에 (쿼리 2회: 조회 + insert)", async () => {
    program(FUTURE);
    await createApplication(input);
    const froms = state.calls.filter((c) => c.op === "from").map((c) => c.table);
    expect(froms).toEqual(["programs", "applications"]);
    const select = state.calls.find((c) => c.table === "programs" && c.op === "select");
    expect(select?.args[0]).toContain("applications(id)");
    const eqs = state.calls
      .filter((c) => c.table === "programs" && c.op === "eq")
      .map((c) => c.args);
    expect(eqs).toEqual([
      ["id", "p1"],
      ["applications.user_id", "u1"],
    ]);
  });

  describe("검증 순서", () => {
    it("인증이 먼저 - 비로그인이면 공고 조회 없이 거부", async () => {
      state.user = null;
      program(PAST);
      const res = await createApplication(input);
      expect(res).toEqual({ success: false, error: "로그인이 필요합니다." });
      expect(state.calls).toHaveLength(0);
    });

    it("중복 지원이 마감보다 먼저 - 기존 메시지 유지", async () => {
      program(PAST, "active", [{ id: "a1" }]);
      const res = await createApplication(input);
      expect(res).toEqual({
        success: false,
        error: "이미 해당 공고에 작성 중인 지원서가 있습니다.",
      });
    });
  });
});

// ============================================
// updateApplication
// ============================================
describe("updateApplication 마감 확인", () => {
  function app(
    programs: unknown,
    overrides: Partial<{ user_id: string; is_complete: boolean }> = {},
  ) {
    state.fetch.applications = {
      data: {
        id: "a1",
        user_id: "u1",
        is_complete: false,
        program_id: "p1",
        programs,
        ...overrides,
      },
      error: null,
    };
  }

  it("마감 전이면 최종 제출 update", async () => {
    app({ status: "active", deadline: FUTURE });
    const res = await updateApplication("a1", { form_data: {}, is_complete: true });
    expect(res).toEqual({ success: true, data: null });
    expect(writes("update")).toHaveLength(1);
  });

  it("임베드가 배열로 와도 처리", async () => {
    app([{ status: "active", deadline: FUTURE }]);
    const res = await updateApplication("a1", { form_data: {} });
    expect(res.success).toBe(true);
  });

  it("마감 후 최종 제출 거부", async () => {
    app({ status: "active", deadline: PAST });
    const res = await updateApplication("a1", { form_data: {}, is_complete: true });
    expect(res).toEqual({ success: false, error: DEADLINE_ERROR });
    expect(writes("update")).toHaveLength(0);
  });

  it("마감 후 임시저장도 거부", async () => {
    app({ status: "active", deadline: PAST });
    const res = await updateApplication("a1", { form_data: { q: "x" } });
    expect(res).toEqual({ success: false, error: DEADLINE_ERROR });
    expect(writes("update")).toHaveLength(0);
  });

  it("closed 공고는 거부", async () => {
    app({ status: "closed", deadline: FUTURE });
    const res = await updateApplication("a1", { is_complete: true });
    expect(res).toEqual({ success: false, error: NOT_ACTIVE_ERROR });
  });

  it("임베드된 공고가 없으면 거부", async () => {
    app(null);
    const res = await updateApplication("a1", { is_complete: true });
    expect(res).toEqual({ success: false, error: "공고를 찾을 수 없습니다." });
    expect(writes("update")).toHaveLength(0);
  });

  it("공고 정보는 지원서 조회에 임베드 (추가 쿼리 없음)", async () => {
    app({ status: "active", deadline: FUTURE });
    await updateApplication("a1", { is_complete: true });
    const froms = state.calls.filter((c) => c.op === "from").map((c) => c.table);
    expect(froms).toEqual(["applications", "applications"]);
    const select = state.calls.find((c) => c.op === "select");
    expect(select?.args[0]).toContain("programs(status, deadline)");
  });

  describe("검증 순서: 인증 → 소유권 → 제출 여부 → 마감", () => {
    it("비로그인", async () => {
      state.user = null;
      app({ status: "active", deadline: PAST });
      expect(await updateApplication("a1", { is_complete: true })).toEqual({
        success: false,
        error: "로그인이 필요합니다.",
      });
    });

    it("지원서 없음", async () => {
      state.fetch.applications = { data: null, error: { message: "x" } };
      expect(await updateApplication("a1", { is_complete: true })).toEqual({
        success: false,
        error: "지원서를 찾을 수 없습니다.",
      });
    });

    it("남의 지원서면 마감보다 소유권 에러가 먼저", async () => {
      app({ status: "active", deadline: PAST }, { user_id: "other" });
      expect(await updateApplication("a1", { is_complete: true })).toEqual({
        success: false,
        error: "수정 권한이 없습니다.",
      });
    });

    it("이미 제출된 지원서면 기존 메시지 유지", async () => {
      app({ status: "active", deadline: PAST }, { is_complete: true });
      expect(await updateApplication("a1", { is_complete: true })).toEqual({
        success: false,
        error: "제출된 지원서는 수정할 수 없습니다.",
      });
    });
  });
});

// ============================================
// uploadApplicationFile
// ============================================
describe("uploadApplicationFile 마감 확인", () => {
  function form() {
    const fd = new FormData();
    fd.append("application_id", "a1");
    fd.append("field_key", "f1");
    fd.append("file", new File(["%PDF"], "doc.pdf", { type: "application/pdf" }));
    return fd;
  }

  function app(programs: unknown, overrides: Partial<{ user_id: string }> = {}) {
    state.fetch.applications = {
      data: { id: "a1", user_id: "u1", is_complete: false, programs, ...overrides },
      error: null,
    };
  }

  it("마감 전이면 업로드", async () => {
    app({ status: "active", deadline: FUTURE });
    state.fetch.application_files = { data: { id: "f1" }, error: null };
    const res = await uploadApplicationFile(form());
    expect(res.success).toBe(true);
    expect(storageUpload).toHaveBeenCalledTimes(1);
  });

  it("마감 후면 Storage 업로드 전에 거부", async () => {
    app({ status: "active", deadline: PAST });
    const res = await uploadApplicationFile(form());
    expect(res).toEqual({ success: false, error: DEADLINE_ERROR });
    expect(storageUpload).not.toHaveBeenCalled();
    expect(writes("insert", "application_files")).toHaveLength(0);
  });

  it("모집 중이 아니면 거부", async () => {
    app({ status: "draft", deadline: null });
    const res = await uploadApplicationFile(form());
    expect(res).toEqual({ success: false, error: NOT_ACTIVE_ERROR });
    expect(storageUpload).not.toHaveBeenCalled();
  });

  it("소유권 에러가 마감보다 먼저", async () => {
    app({ status: "active", deadline: PAST }, { user_id: "other" });
    const res = await uploadApplicationFile(form());
    expect(res).toEqual({ success: false, error: "권한이 없습니다." });
  });
});

// ============================================
// 삭제 경로 (S6): 작성 중이면 마감·종료와 무관하게 허용
// ============================================
const touchesPrograms = () =>
  state.calls.some(
    (c) => c.table === "programs" || String(c.args[0] ?? "").includes("programs"),
  );

describe("deleteApplication 마감 무관", () => {
  function app(is_complete: boolean, user_id = "u1") {
    state.fetch.applications = {
      data: { id: "a1", user_id, is_complete, program_id: "p1" },
      error: null,
    };
  }

  it("작성 중 지원서는 공고 조회 없이 삭제 (마감 확인 안 함)", async () => {
    app(false);
    const res = await deleteApplication("a1");
    expect(res).toEqual({ success: true, data: null });
    expect(writes("delete")).toHaveLength(1);
    expect(touchesPrograms()).toBe(false);
  });

  it("제출된 지원서는 기존대로 삭제 거부", async () => {
    app(true);
    const res = await deleteApplication("a1");
    expect(res).toEqual({ success: false, error: "제출된 지원서는 삭제할 수 없습니다." });
    expect(writes("delete")).toHaveLength(0);
  });

  it("남의 지원서는 삭제 거부", async () => {
    app(false, "other");
    const res = await deleteApplication("a1");
    expect(res).toEqual({ success: false, error: "삭제 권한이 없습니다." });
    expect(writes("delete")).toHaveLength(0);
  });
});

describe("deleteApplication 첨부 정리", () => {
  let errorLog: jest.SpyInstance;

  beforeEach(() => {
    errorLog = jest.spyOn(console, "error").mockImplementation(() => {});
    state.fetch.applications = {
      data: { id: "a1", user_id: "u1", is_complete: false, program_id: "p1" },
      error: null,
    };
    files("u1/a1/f/1.pdf", "u1/a1/f/2.pdf");
  });
  afterEach(() => errorLog.mockRestore());

  function files(...paths: string[]) {
    state.list.application_files = {
      data: paths.map((storage_path) => ({ storage_path })),
      error: null,
    };
  }

  it("경로 조회 → DB 삭제 → Storage 삭제 순서, 본인·작성 중 조건 포함", async () => {
    let dbDeletedBeforeStorage = false;
    storageRemove.mockImplementationOnce(async (paths) => {
      dbDeletedBeforeStorage = writes("delete").length === 1;
      return { data: paths, error: null };
    });
    const res = await deleteApplication("a1");
    expect(res).toEqual({ success: true, data: null });
    expect(dbDeletedBeforeStorage).toBe(true);
    expect(storageRemove).toHaveBeenCalledWith(["u1/a1/f/1.pdf", "u1/a1/f/2.pdf"]);

    const deleteAt = state.calls.findIndex((c) => c.op === "delete");
    const filesAt = state.calls.findIndex((c) => c.table === "application_files");
    expect(filesAt).toBeGreaterThanOrEqual(0);
    expect(filesAt).toBeLessThan(deleteAt);
    expect(
      state.calls
        .slice(deleteAt)
        .filter((c) => c.op === "eq" || c.op === "not")
        .map((c) => [c.op, ...c.args]),
    ).toEqual([
      ["eq", "id", "a1"],
      ["eq", "user_id", "u1"],
      // is_complete가 null인 작성 중 행도 지워야 하므로 eq(false)가 아니다
      ["not", "is_complete", "is", true],
    ]);
    expect(errorLog).not.toHaveBeenCalled();
  });

  it("인자 id의 대소문자가 달라도 DB의 id로 첨부 경로를 고름", async () => {
    const res = await deleteApplication("A1");
    expect(res.success).toBe(true);
    expect(storageRemove).toHaveBeenCalledWith(["u1/a1/f/1.pdf", "u1/a1/f/2.pdf"]);
  });

  it("탈퇴로 user_id가 null인 지원서는 아무것도 지우지 않음", async () => {
    state.fetch.applications = {
      data: { id: "a1", user_id: null, is_complete: true, program_id: "p1" },
      error: null,
    };
    const res = await deleteApplication("a1");
    expect(res).toEqual({ success: false, error: "삭제 권한이 없습니다." });
    expect(writes("delete")).toHaveLength(0);
    expect(storageRemove).not.toHaveBeenCalled();
  });

  it("그 사이 제출되어 0행 삭제면 실패하고 Storage를 건드리지 않음", async () => {
    state.deletedRows = [];
    const res = await deleteApplication("a1");
    expect(res).toEqual({
      success: false,
      error: "이미 제출되었거나 삭제된 지원서입니다.",
    });
    expect(storageRemove).not.toHaveBeenCalled();
  });

  it("DB 삭제가 실패하면 Storage를 건드리지 않음", async () => {
    state.writeError = { code: "XX000", message: "x" };
    const res = await deleteApplication("a1");
    expect(res).toEqual({ success: false, error: "지원서 삭제에 실패했습니다." });
    expect(storageRemove).not.toHaveBeenCalled();
  });

  it("첨부 경로 조회에 실패하면 지원서도 지우지 않음", async () => {
    state.list.application_files = { data: null, error: { code: "XX000" } };
    const res = await deleteApplication("a1");
    expect(res.success).toBe(false);
    expect(writes("delete")).toHaveLength(0);
    expect(storageRemove).not.toHaveBeenCalled();
  });

  it("남의 폴더·다른 지원서 경로는 제외", async () => {
    files("other/a1/f/1.pdf", "u1/a2/f/1.pdf", "u1/a1/f/ok.pdf");
    await deleteApplication("a1");
    expect(storageRemove).toHaveBeenCalledWith(["u1/a1/f/ok.pdf"]);
  });

  it("지울 경로가 없으면 Storage를 호출하지 않음", async () => {
    files("other/a1/f/1.pdf");
    const res = await deleteApplication("a1");
    expect(res.success).toBe(true);
    expect(storageRemove).not.toHaveBeenCalled();
  });

  it.each<[string, () => Promise<Result>, string | null]>([
    [
      "오류 반환",
      async () => ({ data: null, error: { statusCode: "500", message: "u1/a1/f/1.pdf" } }),
      "500",
    ],
    [
      "예외",
      async () => {
        throw new TypeError("u1/a1/f/1.pdf");
      },
      "TypeError",
    ],
    ["오류 없이 0건 삭제", async () => ({ data: [], error: null }), null],
  ])("Storage 실패(%s)여도 성공, 로그는 코드와 건수만", async (_label, remove, code) => {
    storageRemove.mockImplementationOnce(remove);
    const res = await deleteApplication("a1");
    expect(res).toEqual({ success: true, data: null });
    expect(errorLog.mock.calls).toEqual([
      ["[deleteApplication] storage remove", { code, requested: 2, removed: 0 }],
    ]);
  });
});

// 운영자가 공고를 draft로 되돌리면 지원자에게는 RLS로 공고가 보이지 않는다
describe("deleteApplication 공고가 안 보이는 경우(draft로 되돌림)", () => {
  beforeEach(() => {
    state.fetch.programs = { data: null, error: null };
    state.list.programs = { data: [], error: null };
    state.list.application_files = {
      data: [{ storage_path: "u1/a1/f/1.pdf" }],
      error: null,
    };
  });

  function app(is_complete: boolean | null) {
    state.fetch.applications = {
      data: { id: "a1", user_id: "u1", is_complete, program_id: "p1", programs: null },
      error: null,
    };
  }

  it.each([false, null])("작성 중(is_complete=%s)이면 지원서와 첨부를 삭제", async (isComplete) => {
    app(isComplete);
    const res = await deleteApplication("a1");
    expect(res).toEqual({ success: true, data: null });
    expect(writes("delete")).toHaveLength(1);
    expect(storageRemove).toHaveBeenCalledWith(["u1/a1/f/1.pdf"]);
    expect(touchesPrograms()).toBe(false);
  });

  it("제출된 지원서는 지원서도 첨부도 지우지 않음", async () => {
    app(true);
    const res = await deleteApplication("a1");
    expect(res).toEqual({ success: false, error: "제출된 지원서는 삭제할 수 없습니다." });
    expect(writes("delete")).toHaveLength(0);
    expect(storageRemove).not.toHaveBeenCalled();
  });
});

describe("deleteApplicationFile 마감 무관", () => {
  function file(is_complete: boolean, user_id = "u1") {
    state.fetch.application_files = {
      data: {
        id: "f1",
        storage_path: "u1/a1/f1.pdf",
        application_id: "a1",
        applications: { user_id, is_complete },
      },
      error: null,
    };
  }

  it("작성 중 지원서의 파일은 공고 조회 없이 삭제", async () => {
    file(false);
    const res = await deleteApplicationFile("f1");
    expect(res).toEqual({ success: true, data: null });
    expect(writes("delete", "application_files")).toHaveLength(1);
    expect(storageRemove).toHaveBeenCalledWith(["u1/a1/f1.pdf"]);
    expect(touchesPrograms()).toBe(false);
  });

  it("제출된 지원서의 파일은 기존대로 삭제 거부", async () => {
    file(true);
    const res = await deleteApplicationFile("f1");
    expect(res).toEqual({
      success: false,
      error: "제출된 지원서의 파일은 삭제할 수 없습니다.",
    });
    expect(writes("delete", "application_files")).toHaveLength(0);
    expect(storageRemove).not.toHaveBeenCalled();
  });
});

// ============================================
// DB 트리거·제약 거부 시 메시지 (마이그레이션 20261021000000)
// ============================================
describe("DB가 거부한 경우 메시지", () => {
  const DB_DEADLINE = { code: "P0001", message: DEADLINE_ERROR };

  it("createApplication: 트리거 거부(P0001)면 그 메시지", async () => {
    state.fetch.programs = {
      data: { id: "p1", status: "active", deadline: FUTURE, applications: [] },
      error: null,
    };
    state.writeError = DB_DEADLINE;
    const res = await createApplication({ program_id: "p1", form_data: {}, is_complete: true });
    expect(res).toEqual({ success: false, error: DEADLINE_ERROR });
  });

  it("createApplication: UNIQUE 위반(23505)이면 중복 지원 메시지", async () => {
    state.fetch.programs = {
      data: { id: "p1", status: "active", deadline: FUTURE, applications: [] },
      error: null,
    };
    state.writeError = { code: "23505", message: "duplicate key value violates unique constraint" };
    const res = await createApplication({ program_id: "p1", form_data: {}, is_complete: false });
    expect(res).toEqual({
      success: false,
      error: "이미 해당 공고에 작성 중인 지원서가 있습니다.",
    });
  });

  it("createApplication: 그 밖의 DB 에러는 내부 메시지를 숨김", async () => {
    state.fetch.programs = {
      data: { id: "p1", status: "active", deadline: FUTURE, applications: [] },
      error: null,
    };
    state.writeError = { code: "42501", message: "permission denied for table applications" };
    const res = await createApplication({ program_id: "p1", form_data: {}, is_complete: false });
    expect(res).toEqual({ success: false, error: "지원서 생성에 실패했습니다." });
  });

  it("updateApplication: 트리거 거부면 그 메시지", async () => {
    state.fetch.applications = {
      data: {
        id: "a1",
        user_id: "u1",
        is_complete: false,
        programs: { status: "active", deadline: FUTURE },
      },
      error: null,
    };
    state.writeError = DB_DEADLINE;
    const res = await updateApplication("a1", { is_complete: true });
    expect(res).toEqual({ success: false, error: DEADLINE_ERROR });
  });

  it("uploadApplicationFile: 트리거 거부면 그 메시지 + Storage 롤백", async () => {
    state.fetch.applications = {
      data: {
        id: "a1",
        user_id: "u1",
        is_complete: false,
        programs: { status: "active", deadline: FUTURE },
      },
      error: null,
    };
    state.writeError = DB_DEADLINE;
    const fd = new FormData();
    fd.append("application_id", "a1");
    fd.append("field_key", "f1");
    fd.append("file", new File(["%PDF"], "doc.pdf", { type: "application/pdf" }));
    const res = await uploadApplicationFile(fd);
    expect(res).toEqual({ success: false, error: DEADLINE_ERROR });
    expect(storageUpload).toHaveBeenCalledTimes(1);
    expect(storageRemove).toHaveBeenCalledTimes(1);
  });
});
