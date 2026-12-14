// service role Supabase 클라이언트 (RLS 우회)
// - Server Action·Route Handler에서만 import한다. 클라이언트 컴포넌트에서 import하면 안 된다.
// - 환경변수가 없으면 throw한다(fail-closed). 기존 private getSupabaseAdmin 복사본과 같은 env 이름을 쓴다.
// - 세션을 저장하거나 갱신하지 않는다(요청마다 새로 만들고 버리는 용도).
// - 'server-only': 클라이언트 번들에 들어가면 빌드 오류로 막는다(Next.js 권장 방식).
//   Jest에서는 next/jest가 빈 모듈로 매핑한다.
import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export function createAdminClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    throw new Error('Supabase 관리자 환경변수가 설정되지 않았습니다.');
  }

  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
