/**
 * @jest-environment node
 */
// 비밀키 Bearer 인증을 쓰는 API 라우트가 fail-closed인지 확인한다.
// 인증 통과 전에 DB·외부 API를 건드리지 않아야 하므로 의존 모듈은 모두 mock 한다.
import { NextRequest } from "next/server";

const supabaseFrom = jest.fn();
jest.mock("@supabase/supabase-js", () => ({
  createClient: jest.fn(() => ({ from: supabaseFrom })),
}));
const serverFrom = jest.fn();
jest.mock("@/src/lib/supabase/server", () => ({
  createClient: jest.fn(async () => ({ from: serverFrom })),
}));
jest.mock("@/src/lib/dart/sync", () => ({
  syncAll: jest.fn(),
  syncCompany: jest.fn(),
  syncFinancials: jest.fn(),
  syncDisclosures: jest.fn(),
}));
jest.mock("@/src/lib/dart/client", () => ({ delay: jest.fn() }));
jest.mock("@/src/lib/dart/corpCodeSearch", () => ({
  searchCorpCode: jest.fn(),
  findCorpCodes: jest.fn(),
}));
jest.mock("@/src/lib/dart/disclosureFundingParser", () => ({
  parseFundingFromDisclosures: jest.fn(),
}));
jest.mock("@/src/lib/naver/sync", () => ({ syncStartupNews: jest.fn() }));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));

import { GET as cronSyncGET } from "@/src/app/api/cron/sync/route";
import { GET as cronNewsGET } from "@/src/app/api/cron/news/route";
import { GET as cronSyncLogsGET } from "@/src/app/api/cron/sync/logs/route";
import { POST as adminSyncNewsPOST } from "@/src/app/api/admin/sync-news/route";
import { POST as seedInvestmentsPOST } from "@/src/app/api/admin/seed-investments/route";
import { POST as dartSyncPOST } from "@/src/app/api/dart/sync/route";
import { POST as dartSearchPOST } from "@/src/app/api/dart/search/route";

type Handler = (req: NextRequest) => Promise<Response>;

const CRON_ROUTES: [string, Handler, string][] = [
  ["GET /api/cron/sync", cronSyncGET, "GET"],
  ["GET /api/cron/news", cronNewsGET, "GET"],
  ["GET /api/cron/sync/logs", cronSyncLogsGET, "GET"],
];
const ADMIN_ROUTES: [string, Handler, string][] = [
  ["POST /api/admin/sync-news", adminSyncNewsPOST, "POST"],
  ["POST /api/admin/seed-investments", seedInvestmentsPOST, "POST"],
  ["POST /api/dart/sync", dartSyncPOST, "POST"],
  ["POST /api/dart/search", dartSearchPOST, "POST"],
];
const ALL_ROUTES = [...CRON_ROUTES, ...ADMIN_ROUTES];

function makeRequest(method: string, authorization?: string) {
  return new NextRequest("http://localhost/api/test", {
    method,
    headers: authorization ? { authorization } : {},
  });
}

const originalEnv = { ...process.env };

beforeEach(() => {
  jest.clearAllMocks();
  process.env = { ...originalEnv };
  delete process.env.CRON_SECRET;
  delete process.env.DART_SYNC_SECRET;
});

afterAll(() => {
  process.env = originalEnv;
});

describe.each(ALL_ROUTES)("%s", (_name, handler, method) => {
  it("비밀키가 하나도 없으면 401 (개발 환경이어도 통과시키지 않음)", async () => {
    const res = await handler(makeRequest(method, "Bearer undefined"));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized" });
    expect(supabaseFrom).not.toHaveBeenCalled();
    expect(serverFrom).not.toHaveBeenCalled();
  });

  it("잘못된 키면 401", async () => {
    process.env.CRON_SECRET = "cron-secret";
    process.env.DART_SYNC_SECRET = "dart-secret";
    const res = await handler(makeRequest(method, "Bearer wrong"));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized" });
  });

  it("Authorization 헤더가 없으면 401", async () => {
    process.env.CRON_SECRET = "cron-secret";
    process.env.DART_SYNC_SECRET = "dart-secret";
    const res = await handler(makeRequest(method));
    expect(res.status).toBe(401);
  });
});

describe.each(CRON_ROUTES)("%s (크론 키)", (_name, handler, method) => {
  it("CRON_SECRET이 있으면 DART_SYNC_SECRET으로는 거부", async () => {
    process.env.CRON_SECRET = "cron-secret";
    process.env.DART_SYNC_SECRET = "dart-secret";
    const res = await handler(makeRequest(method, "Bearer dart-secret"));
    expect(res.status).toBe(401);
  });
});

describe.each(ADMIN_ROUTES)("%s (관리자 키)", (_name, handler, method) => {
  it("DART_SYNC_SECRET 없이 CRON_SECRET만 있으면 401", async () => {
    process.env.CRON_SECRET = "cron-secret";
    const res = await handler(makeRequest(method, "Bearer cron-secret"));
    expect(res.status).toBe(401);
  });
});

describe("올바른 키면 인증을 통과한다", () => {
  it("GET /api/cron/sync/logs: CRON_SECRET", async () => {
    process.env.CRON_SECRET = "cron-secret";
    const limit = jest.fn().mockResolvedValue({ data: [{ id: 1 }], error: null });
    serverFrom.mockReturnValue({
      select: () => ({ order: () => ({ limit }) }),
    });
    const res = await cronSyncLogsGET(makeRequest("GET", "Bearer cron-secret"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: [{ id: 1 }] });
    expect(serverFrom).toHaveBeenCalledWith("sync_logs");
  });

  it("GET /api/cron/sync/logs: CRON_SECRET 없으면 DART_SYNC_SECRET으로 대체", async () => {
    process.env.DART_SYNC_SECRET = "dart-secret";
    const limit = jest.fn().mockResolvedValue({ data: [], error: null });
    serverFrom.mockReturnValue({
      select: () => ({ order: () => ({ limit }) }),
    });
    const res = await cronSyncLogsGET(makeRequest("GET", "Bearer dart-secret"));
    expect(res.status).toBe(200);
  });

  it("POST /api/dart/sync: DART_SYNC_SECRET (본문 검증 단계까지 진행)", async () => {
    process.env.DART_SYNC_SECRET = "dart-secret";
    const req = new NextRequest("http://localhost/api/dart/sync", {
      method: "POST",
      headers: { authorization: "Bearer dart-secret", "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    const res = await dartSyncPOST(req);
    expect(res.status).not.toBe(401);
  });

  it("POST /api/dart/search: DART_SYNC_SECRET (본문 검증 단계까지 진행)", async () => {
    process.env.DART_SYNC_SECRET = "dart-secret";
    const req = new NextRequest("http://localhost/api/dart/search", {
      method: "POST",
      headers: { authorization: "Bearer dart-secret", "content-type": "application/json" },
      body: JSON.stringify({ names: [] }),
    });
    const res = await dartSearchPOST(req);
    expect(res.status).toBe(400);
  });
});
