import { selectDraftFilePaths } from "@/src/lib/application/draftFiles";

const select = (...paths: (string | null)[]) => selectDraftFilePaths(paths, "u1", "a1");

describe("selectDraftFilePaths", () => {
  it("본인의 해당 지원서 폴더 경로만 중복 없이 남김", () => {
    expect(select("u1/a1/f/1.pdf", "u1/a1/f/1.pdf", "u1/a1/g/2.pdf")).toEqual([
      "u1/a1/f/1.pdf",
      "u1/a1/g/2.pdf",
    ]);
  });

  it("남의 폴더, 다른 지원서, 접두사만 비슷한 경로는 제외", () => {
    expect(
      select("u2/a1/f/1.pdf", "u1/a2/f/1.pdf", "u1/a10/f/1.pdf", "/u1/a1/f/1.pdf", "", null),
    ).toEqual([]);
  });

  it("폴더 밖을 가리킬 수 있는 구간이 있으면 제외", () => {
    expect(select("u1/a1/../a2/f/1.pdf", "u1/a1/./1.pdf", "u1/a1//1.pdf", "u1/a1/")).toEqual([]);
  });
});
