"use client";

import { useEffect, useRef } from "react";
import { createClient } from "@/src/lib/supabase/client";

// 탈퇴 완료 화면에서 브라우저에 남았을 수 있는 세션을 한 번 더 지운다 (방어적 처리).
// - 서버 액션이 이미 로그아웃했더라도, 브라우저 저장소·다른 탭에 남은 세션 흔적을 정리한다.
// - scope: 'local'은 이 브라우저의 세션만 지운다(다른 기기 세션은 건드리지 않음). 남은 세션이 있으면
//   /logout?scope=local을 부르지만, 계정이 이미 삭제돼 401·403·404가 나도 supabase-js가 무시하고
//   저장소의 세션을 지운다.
// - 브라우저 Supabase 클라이언트는 싱글턴이라, GNB의 onAuthStateChange가 SIGNED_OUT을 받아
//   로그아웃 상태로 바뀐다.
// - 상태를 바꾸지 않고 아무것도 그리지 않는다. 오류는 무시한다.
export function WithdrawnSignOut() {
  const ranRef = useRef(false);

  useEffect(() => {
    // 개발 모드 StrictMode의 effect 재실행에서도 한 번만 호출한다
    if (ranRef.current) return;
    ranRef.current = true;
    createClient()
      .auth.signOut({ scope: "local" })
      .catch(() => {});
  }, []);

  return null;
}
