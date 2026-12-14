import { readFileSync } from "fs";
import path from "path";
import {
  chunk,
  initialWithdrawState,
  withdrawFailure,
  type WithdrawalErrorCode,
  isWithdrawalReason,
  planWithdrawal,
  validateWithdrawalInput,
  withdrawalBlockReason,
  WITHDRAWAL_ERROR,
  WITHDRAWAL_REASONS,
} from "@/src/lib/account/withdrawal";

function form(values: Record<string, string>) {
  const fd = new FormData();
  Object.entries(values).forEach(([k, v]) => fd.append(k, v));
  return fd;
}

describe("validateWithdrawalInput", () => {
  it("확인 체크 + 비밀번호면 통과, 사유 없음은 null", () => {
    expect(validateWithdrawalInput(form({ confirm_ack: "on", password: "pw" }))).toEqual({
      ok: true,
      password: "pw",
      reason: null,
    });
  });

  it("빈 사유는 null", () => {
    const r = validateWithdrawalInput(form({ confirm_ack: "on", password: "pw", reason: "" }));
    expect(r).toEqual({ ok: true, password: "pw", reason: null });
  });

  it.each(WITHDRAWAL_REASONS)("허용된 사유 %s", (reason) => {
    const r = validateWithdrawalInput(form({ confirm_ack: "on", password: "pw", reason }));
    expect(r).toEqual({ ok: true, password: "pw", reason });
  });

  it("확인 체크 누락", () => {
    expect(validateWithdrawalInput(form({ password: "pw" }))).toEqual({
      ok: false,
      error: WITHDRAWAL_ERROR.confirm_required,
      code: "confirm_required",
    });
    expect(validateWithdrawalInput(form({ confirm_ack: "true", password: "pw" }))).toEqual({
      ok: false,
      error: WITHDRAWAL_ERROR.confirm_required,
      code: "confirm_required",
    });
  });

  it("비밀번호 누락·빈 값", () => {
    expect(validateWithdrawalInput(form({ confirm_ack: "on" }))).toEqual({
      ok: false,
      error: WITHDRAWAL_ERROR.password_required,
      code: "password_required",
    });
    expect(validateWithdrawalInput(form({ confirm_ack: "on", password: "" }))).toEqual({
      ok: false,
      error: WITHDRAWAL_ERROR.password_required,
      code: "password_required",
    });
  });

  it("비밀번호의 앞뒤 공백은 그대로 둔다", () => {
    const r = validateWithdrawalInput(form({ confirm_ack: "on", password: " pw " }));
    expect(r).toEqual({ ok: true, password: " pw ", reason: null });
  });

  it("허용되지 않은 사유", () => {
    expect(
      validateWithdrawalInput(form({ confirm_ack: "on", password: "pw", reason: "free text" })),
    ).toEqual({ ok: false, error: WITHDRAWAL_ERROR.invalid_reason, code: "invalid_reason" });
  });

  it("파일 값이 들어오면 거부", () => {
    const fd = new FormData();
    fd.append("confirm_ack", "on");
    fd.append("password", new Blob(["x"]), "x.txt");
    expect(validateWithdrawalInput(fd)).toEqual({
      ok: false,
      error: WITHDRAWAL_ERROR.password_required,
      code: "password_required",
    });
  });

  it("isWithdrawalReason", () => {
    expect(isWithdrawalReason("privacy")).toBe(true);
    expect(isWithdrawalReason("PRIVACY")).toBe(false);
    expect(isWithdrawalReason(null)).toBe(false);
  });
});

describe("planWithdrawal", () => {
  const U = "user-1";

  it("draft와 제출 지원서를 is_complete로 나눈다 (null은 draft)", () => {
    const plan = planWithdrawal({
      userId: U,
      applications: [
        { id: "d1", is_complete: false },
        { id: "d2", is_complete: null },
        { id: "s1", is_complete: true },
      ],
      files: [],
      storageObjects: [],
    });
    expect(plan.draftAppIds).toEqual(["d1", "d2"]);
    expect(plan.submittedRetained).toBe(1);
    expect(plan.pathsToRemove).toEqual([]);
  });

  it("draft 첨부는 삭제, 제출 첨부는 Storage 목록에 있어도 제외", () => {
    const plan = planWithdrawal({
      userId: U,
      applications: [
        { id: "d1", is_complete: false },
        { id: "s1", is_complete: true },
      ],
      files: [
        { id: "f1", application_id: "d1", storage_path: `${U}/d1/a/1_x.pdf` },
        { id: "f2", application_id: "s1", storage_path: `${U}/s1/a/1_y.pdf` },
      ],
      storageObjects: [`${U}/d1/a/1_x.pdf`, `${U}/s1/a/1_y.pdf`],
    });
    expect(plan.draftFileIds).toEqual(["f1"]);
    expect(plan.pathsToRemove).toEqual([`${U}/d1/a/1_x.pdf`]);
  });

  it("userId/ 아래 고아 객체는 포함", () => {
    const plan = planWithdrawal({
      userId: U,
      applications: [{ id: "s1", is_complete: true }],
      files: [{ id: "f2", application_id: "s1", storage_path: `${U}/s1/a/1_y.pdf` }],
      storageObjects: [`${U}/s1/a/1_y.pdf`, `${U}/gone/a/2_z.pdf`, `${U}/s1/a/3_orphan.pdf`],
    });
    expect(plan.pathsToRemove).toEqual([`${U}/gone/a/2_z.pdf`, `${U}/s1/a/3_orphan.pdf`]);
    expect(plan.draftAppIds).toEqual([]);
  });

  it("다른 사용자 경로·이상한 경로는 절대 넣지 않는다", () => {
    const plan = planWithdrawal({
      userId: U,
      applications: [{ id: "d1", is_complete: false }],
      files: [
        { id: "f1", application_id: "d1", storage_path: "other/d1/a/1.pdf" },
        { id: "f3", application_id: "d1", storage_path: `${U}/d1/a/ok.pdf` },
      ],
      storageObjects: [
        "user-10/x/y/z.pdf",
        `${U}x/a.pdf`,
        `${U}/`,
        `${U}/../other/a.pdf`,
        `${U}//a.pdf`,
        `/${U}/a.pdf`,
      ],
    });
    // 경로가 남의 것이어도 draft 첨부 행 자체는 본인 draft에 붙은 것이므로 DB 행은 지운다
    expect(plan.draftFileIds).toEqual(["f1", "f3"]);
    expect(plan.pathsToRemove).toEqual([`${U}/d1/a/ok.pdf`]);
    expect(plan.pathsToRemove.every((p) => p.startsWith(`${U}/`))).toBe(true);
  });

  it("목록에 없는 지원서의 파일은 무시", () => {
    const plan = planWithdrawal({
      userId: U,
      applications: [],
      files: [{ id: "fx", application_id: "unknown", storage_path: `${U}/unknown/a/1.pdf` }],
      storageObjects: [],
    });
    expect(plan.draftFileIds).toEqual([]);
    expect(plan.pathsToRemove).toEqual([]);
  });

  it("지원서 0건", () => {
    expect(
      planWithdrawal({ userId: U, applications: [], files: [], storageObjects: [] }),
    ).toEqual({ draftAppIds: [], draftFileIds: [], pathsToRemove: [], submittedRetained: 0 });
  });

  it("중복 경로는 한 번만", () => {
    const plan = planWithdrawal({
      userId: U,
      applications: [{ id: "d1", is_complete: false }],
      files: [{ id: "f1", application_id: "d1", storage_path: `${U}/d1/a/1.pdf` }],
      storageObjects: [`${U}/d1/a/1.pdf`],
    });
    expect(plan.pathsToRemove).toEqual([`${U}/d1/a/1.pdf`]);
  });

  it("빈 userId나 슬래시가 든 userId는 거부", () => {
    const base = { applications: [], files: [], storageObjects: ["a/b"] };
    expect(() => planWithdrawal({ userId: "", ...base })).toThrow();
    expect(() => planWithdrawal({ userId: "  ", ...base })).toThrow();
    expect(() => planWithdrawal({ userId: "a/b", ...base })).toThrow();
  });
});

describe("withdrawalBlockReason", () => {
  it("운영기관 구성원이면 org_member", () => {
    expect(withdrawalBlockReason([{ org_id: "o1" }])).toBe("org_member");
  });
  it("소속이 없으면 null", () => {
    expect(withdrawalBlockReason([])).toBeNull();
    expect(withdrawalBlockReason(null)).toBeNull();
    expect(withdrawalBlockReason(undefined)).toBeNull();
  });
});

describe("chunk", () => {
  it("size개씩 나눈다", () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 100)).toEqual([]);
  });
  it("잘못된 size는 거부", () => {
    expect(() => chunk([1], 0)).toThrow(RangeError);
  });
});

describe("오류 코드·상태 (화면 분기용)", () => {
  it("초기 상태는 성공 아님, 문구 없음, code null", () => {
    expect(initialWithdrawState).toEqual({ ok: false, error: "", code: null });
  });

  it("withdrawFailure(code)는 같은 키의 문구를 담는다 (모든 키)", () => {
    for (const code of Object.keys(WITHDRAWAL_ERROR) as WithdrawalErrorCode[]) {
      expect(withdrawFailure(code)).toEqual({ ok: false, error: WITHDRAWAL_ERROR[code], code });
    }
  });

  it("화면이 구분해야 하는 코드가 모두 있다", () => {
    const required: WithdrawalErrorCode[] = [
      "session_expired",
      "blocked",
      "password_mismatch",
      "rate_limited",
      "generic",
    ];
    for (const code of required) expect(typeof WITHDRAWAL_ERROR[code]).toBe("string");
  });

  it("클라이언트에서 import하므로 서버 전용 모듈을 import하지 않는다", () => {
    const src = readFileSync(
      path.join(process.cwd(), "src/lib/account/withdrawal.ts"),
      "utf8",
    );
    expect(src).not.toMatch(/^import\s/m);
  });
});
