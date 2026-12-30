// 작성 중 지원서 삭제 시 정리할 Storage 경로 선별 - 순수 함수
//
// application_files 행은 지원자가 API로 직접 넣을 수 있어 storage_path를 그대로 믿지 않는다.
// 업로드 규칙({user_id}/{application_id}/{field}/{파일})의 폴더 안 경로만 남겨
// 다른 지원서(특히 제출된 지원서)나 남의 파일이 삭제 대상에 섞이지 않게 한다.
export function selectDraftFilePaths(
  storagePaths: readonly (string | null)[],
  userId: string,
  applicationId: string,
): string[] {
  const prefix = `${userId}/${applicationId}/`;
  const selected = new Set<string>();
  for (const path of storagePaths) {
    if (!path || !path.startsWith(prefix)) continue;
    // 빈 구간, '.', '..'이 있으면 폴더 밖을 가리킬 수 있으므로 제외
    const hasUnsafeSegment = path
      .split("/")
      .some((segment) => segment === "" || segment === "." || segment === "..");
    if (hasUnsafeSegment) continue;
    selected.add(path);
  }
  return [...selected];
}
