"use client";

import { useEffect, useRef } from "react";
import { PAGE_TITLE_CLASS } from "@/src/components/layout/pageTitle";
import { cn } from "@/lib/utils";

// 탈퇴 직후 하드 내비게이션으로 들어오므로 제목에 첫 포커스를 줘 스크린리더가 결과를 먼저 읽게 한다
export function FocusHeading({
  id,
  children,
}: {
  id: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    ref.current?.focus();
  }, []);

  return (
    <h1
      ref={ref}
      id={id}
      tabIndex={-1}
      className={cn(PAGE_TITLE_CLASS, "text-center outline-none")}
    >
      {children}
    </h1>
  );
}
