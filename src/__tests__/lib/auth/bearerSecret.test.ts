/**
 * @jest-environment node
 */
import {
  getAdminSecret,
  getCronSecret,
  isBearerAuthorized,
  requireBearerSecret,
} from "@/src/lib/auth/bearerSecret";

const SECRET = "test-secret-123";

function req(authorization?: string) {
  return new Request("http://localhost/api/x", {
    headers: authorization ? { authorization } : {},
  });
}

describe("isBearerAuthorized", () => {
  it.each([undefined, null, "", "   "])("키 미설정(%p)이면 헤더와 무관하게 거부", (secret) => {
    expect(isBearerAuthorized("Bearer ", secret)).toBe(false);
    expect(isBearerAuthorized("Bearer undefined", secret)).toBe(false);
    expect(isBearerAuthorized(null, secret)).toBe(false);
  });

  it.each([
    null,
    "",
    "Bearer wrong",
    `bearer ${SECRET}`,
    SECRET,
    `Bearer  ${SECRET}`,
    `Bearer ${SECRET} `,
    `Basic ${SECRET}`,
  ])("잘못된 헤더 %p 는 거부", (header) => {
    expect(isBearerAuthorized(header, SECRET)).toBe(false);
  });

  it("올바른 Bearer 헤더면 통과", () => {
    expect(isBearerAuthorized(`Bearer ${SECRET}`, SECRET)).toBe(true);
  });
});

describe("requireBearerSecret", () => {
  it("키 미설정이면 401 { error: 'unauthorized' }", async () => {
    const res = requireBearerSecret(req(`Bearer ${SECRET}`), undefined);
    expect(res?.status).toBe(401);
    expect(await res?.json()).toEqual({ error: "unauthorized" });
  });

  it("잘못된 키면 401", async () => {
    const res = requireBearerSecret(req("Bearer nope"), SECRET);
    expect(res?.status).toBe(401);
    expect(await res?.json()).toEqual({ error: "unauthorized" });
  });

  it("헤더가 없으면 401", () => {
    expect(requireBearerSecret(req(), SECRET)?.status).toBe(401);
  });

  it("올바른 키면 null(통과)", () => {
    expect(requireBearerSecret(req(`Bearer ${SECRET}`), SECRET)).toBeNull();
  });
});

describe("secret resolvers", () => {
  const original = { ...process.env };
  afterEach(() => {
    process.env = { ...original };
  });

  it("getCronSecret: CRON_SECRET 우선, 없으면 DART_SYNC_SECRET, 둘 다 없으면 undefined", () => {
    process.env.CRON_SECRET = "cron";
    process.env.DART_SYNC_SECRET = "dart";
    expect(getCronSecret()).toBe("cron");
    delete process.env.CRON_SECRET;
    expect(getCronSecret()).toBe("dart");
    delete process.env.DART_SYNC_SECRET;
    expect(getCronSecret()).toBeUndefined();
    process.env.CRON_SECRET = "";
    expect(getCronSecret()).toBeUndefined();
  });

  it("getAdminSecret: DART_SYNC_SECRET만 사용 (CRON_SECRET으로 대체하지 않음)", () => {
    process.env.CRON_SECRET = "cron";
    delete process.env.DART_SYNC_SECRET;
    expect(getAdminSecret()).toBeUndefined();
    process.env.DART_SYNC_SECRET = "dart";
    expect(getAdminSecret()).toBe("dart");
  });
});
