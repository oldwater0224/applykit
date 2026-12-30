"use client";

import Link from "next/link";
import {
  Application,
  APPLICATION_STATUS_LABEL,
  APPLICATION_STATUS_TONE,
} from "@/src/types/applications";
import { StatusBadge } from "@/src/components/dashboard/statusBadge";
import type { FormSchema } from "@/src/types/form";
import { extractCompanyName } from "@/src/lib/review/extractCompanyName";

/** 계정이 삭제된(탈퇴한) 지원자의 대체 라벨 */
export const WITHDRAWN_APPLICANT_LABEL = "탈퇴한 지원자";

interface ApplicationsTableProps {
  applications: Application[];
  schema: FormSchema | null;
}

/**
 * 지원서 목록 테이블
 * - 지원자 식별자로 회사명 표시 (form_data에서 extractCompanyName으로 추출)
 * - 회사명 추출 실패 시 user_id 앞자리 fallback
 * - 탈퇴한 지원자의 제출 지원서는 user_id가 null이다(FK ON DELETE SET NULL).
 *   회사명도 없으면 "탈퇴한 지원자"로 표시한다
 * - 각 행 클릭 시 운영기관용 지원서 상세 페이지로 이동
 */
export function ApplicationsTable({
  applications,
  schema,
}: ApplicationsTableProps) {
  if (applications.length === 0) {
    return (
      <div
        className="rounded-xl border p-12 text-center"
        style={{ backgroundColor: "var(--card-bg)", borderColor: "var(--card-border)" }}
      >
        <p className="text-sm" style={{ color: "var(--text-muted)" }}>
          아직 접수된 지원서가 없습니다
        </p>
      </div>
    );
  }

  return (
    <div
      className="rounded-xl border overflow-hidden"
      style={{ backgroundColor: "var(--card-bg)", borderColor: "var(--card-border)" }}
    >
      <div className="relative overflow-x-auto">
        <table className="w-full text-sm">
          <thead
            className="border-b"
            style={{ backgroundColor: "var(--navy-800)", borderColor: "var(--navy-700)" }}
          >
            <tr>
              <th className="px-4 py-3 text-left font-medium" style={{ color: "var(--text-secondary)" }}>
                지원자
              </th>
              <th className="px-4 py-3 text-left font-medium" style={{ color: "var(--text-secondary)" }}>
                상태
              </th>
              <th className="px-4 py-3 text-left font-medium" style={{ color: "var(--text-secondary)" }}>
                제출일
              </th>
              <th className="px-4 py-3 text-left font-medium" style={{ color: "var(--text-secondary)" }}>
                작성 시작일
              </th>
            </tr>
          </thead>
          <tbody>
            {applications.map((app) => (
              <ApplicationRow
                key={app.id}
                application={app}
                schema={schema}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ApplicationRow({
  application,
  schema,
}: {
  application: Application;
  schema: FormSchema | null;
}) {
  const companyName = schema
    ? extractCompanyName(schema, application.form_data)
    : null;

  // user_id는 탈퇴 후 null이 될 수 있다. null에서 slice하면 목록 전체가 깨진다
  const userIdShort = application.user_id?.slice(0, 8) ?? null;
  const displayName =
    companyName ??
    (userIdShort ? `지원자 #${userIdShort}` : WITHDRAWN_APPLICANT_LABEL);

  const href = `/dashboard/programs/${application.program_id}/applications/${application.id}`;

  return (
    <tr
      className="border-b last:border-0 transition-colors"
      style={{ borderColor: "var(--navy-700)" }}
    >
      <td className="p-0">
        <Link
          href={href}
          className="block px-4 py-3 transition-colors"
          style={{ color: "var(--text-primary)" }}
          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "var(--navy-800)")}
          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "transparent")}
        >
          {companyName ? (
            <span className="font-medium">{displayName}</span>
          ) : (
            <span className="font-mono text-xs" style={{ color: "var(--text-muted)" }}>
              {displayName}
            </span>
          )}
        </Link>
      </td>
      <td className="p-0">
        <Link
          href={href}
          className="block px-4 py-3 transition-colors"
          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "var(--navy-800)")}
          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "transparent")}
        >
          <StatusBadge tone={APPLICATION_STATUS_TONE[application.status]}>
            {APPLICATION_STATUS_LABEL[application.status]}
          </StatusBadge>
        </Link>
      </td>
      <td className="p-0">
        <Link
          href={href}
          className="block px-4 py-3 transition-colors"
          style={{ color: "var(--text-muted)" }}
          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "var(--navy-800)")}
          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "transparent")}
        >
          {application.submitted_at
            ? new Date(application.submitted_at).toLocaleString("ko-KR")
            : "-"}
        </Link>
      </td>
      <td className="p-0">
        <Link
          href={href}
          className="block px-4 py-3 transition-colors"
          style={{ color: "var(--text-muted)" }}
          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "var(--navy-800)")}
          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "transparent")}
        >
          {new Date(application.created_at).toLocaleString("ko-KR")}
        </Link>
      </td>
    </tr>
  );
}
