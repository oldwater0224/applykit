// 회원 탈퇴 기능 플래그 (기본 꺼짐)
// 운영 적용 순서(명세 9절): 플래그를 끈 채 배포 → 리허설 → 승인 후 'true'로 켠다.
export function isAccountWithdrawalEnabled(): boolean {
  return process.env.ACCOUNT_WITHDRAWAL_ENABLED === 'true';
}
