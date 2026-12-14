import { latestRetainUntilKst, retainUntilKst } from "@/src/lib/retention/policy";

// 런타임 TZ와 무관해야 한다 (TZ=America/Los_Angeles 로도 같은 결과)
describe("retainUntilKst", () => {
  it("마감일 KST 날짜 + 6개월", () => {
    expect(retainUntilKst("2026-06-18T14:59:00+00:00")).toBe("2026-12-18"); // KST 23:59
    expect(retainUntilKst("2026-06-18")).toBe("2026-12-18");
  });

  it("KST 경계: UTC 15:00 이후는 KST 다음 날", () => {
    expect(retainUntilKst("2026-06-18T15:00:00Z")).toBe("2026-12-19");
    expect(retainUntilKst("2026-06-18T14:59:59Z")).toBe("2026-12-18");
    // 오프셋 없는 일시는 KST로 해석
    expect(retainUntilKst("2026-06-18T00:30")).toBe("2026-12-18");
  });

  it("Date 입력도 KST 기준", () => {
    expect(retainUntilKst(new Date("2026-06-30T15:00:00Z"))).toBe("2027-01-01");
  });

  it("연도 넘김", () => {
    expect(retainUntilKst("2026-07-15")).toBe("2027-01-15");
    expect(retainUntilKst("2026-12-31")).toBe("2027-06-30");
  });

  it("월말 보정 (평년 2월)", () => {
    expect(retainUntilKst("2026-08-31")).toBe("2027-02-28");
    expect(retainUntilKst("2026-08-29")).toBe("2027-02-28");
    expect(retainUntilKst("2026-08-28")).toBe("2027-02-28");
  });

  it("월말 보정 (윤년 2월)", () => {
    expect(retainUntilKst("2027-08-31")).toBe("2028-02-29");
    expect(retainUntilKst("2027-08-30")).toBe("2028-02-29");
  });

  it("30일까지인 달로 넘어갈 때", () => {
    expect(retainUntilKst("2026-03-31")).toBe("2026-09-30");
    expect(retainUntilKst("2026-05-31")).toBe("2026-11-30");
  });

  it("해석할 수 없는 값은 RangeError", () => {
    expect(() => retainUntilKst("not a date")).toThrow(RangeError);
    expect(() => retainUntilKst("")).toThrow(RangeError);
    expect(() => retainUntilKst(new Date(NaN))).toThrow(RangeError);
  });
});

describe("latestRetainUntilKst", () => {
  it("가장 늦은 만료일, null·잘못된 값은 건너뜀", () => {
    expect(
      latestRetainUntilKst(["2026-06-18", null, "bad", "2026-08-31T10:00:00+09:00", undefined]),
    ).toBe("2027-02-28");
  });
  it("대상이 없으면 null", () => {
    expect(latestRetainUntilKst([])).toBeNull();
    expect(latestRetainUntilKst([null, "bad"])).toBeNull();
  });
});
