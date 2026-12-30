"use client";

import { useId, useState } from "react";

// 공고 생성·수정 모달이 함께 쓰는 마감일 입력 (필수, #73 결정 6)
// - 브라우저 기본 검증(required)이 제출을 막을 때 말풍선 대신 입력란 아래에 오류를 보여 준다.
// - 오류 상태는 이 컴포넌트가 갖는다. 모달이 닫히면 언마운트되어 함께 초기화된다.

interface DeadlineFieldProps {
  /** datetime-local 값 'YYYY-MM-DDTHH:mm' (KST). 없으면 빈 문자열 */
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  /** 입력란 아래 안내 (예: 기존에 마감일이 없던 공고) */
  hint?: string;
  /** 모달의 다른 입력란과 같은 색 */
  inputStyle: React.CSSProperties;
}

export function DeadlineField({
  value,
  onChange,
  hint,
  inputStyle,
}: DeadlineFieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const [error, setError] = useState("");

  function handleInvalid(e: React.InvalidEvent<HTMLInputElement>) {
    e.preventDefault();
    const input = e.currentTarget;
    // 날짜만 고르고 시간을 비우면 value는 빈 문자열이고 badInput이 true다
    setError(
      input.validity.badInput
        ? "날짜와 시간을 모두 입력해주세요."
        : "마감일을 입력해주세요.",
    );
    // 기본 동작을 막으면 브라우저가 포커스를 옮기지 않는다. 앞에 다른 오류(제목)가 있으면 그쪽이 우선
    const firstInvalid = Array.from(input.form?.elements ?? []).find(
      (el) => el instanceof HTMLInputElement && !el.validity.valid,
    );
    if (firstInvalid === input) input.focus();
  }

  const describedBy =
    [hint && hintId, error && errorId].filter(Boolean).join(" ") || undefined;

  return (
    <div>
      <label
        htmlFor={id}
        className="block text-sm font-medium mb-1"
        style={{ color: "var(--text-secondary)" }}
      >
        마감일 <span aria-hidden="true">*</span>
      </label>
      <input
        id={id}
        type="datetime-local"
        name="deadline"
        value={value}
        onChange={(e) => {
          setError("");
          onChange(e);
        }}
        onInvalid={handleInvalid}
        required
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className="w-full px-3 py-2 border rounded-md focus:outline-none focus:ring-2 focus:ring-(--brand-500)"
        style={error ? { ...inputStyle, borderColor: "var(--accent-rose)" } : inputStyle}
      />
      {hint && (
        <p id={hintId} className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
          {hint}
        </p>
      )}
      {error && (
        <p
          id={errorId}
          role="alert"
          className="mt-1 text-xs"
          style={{ color: "var(--accent-rose)" }}
        >
          {error}
        </p>
      )}
    </div>
  );
}
