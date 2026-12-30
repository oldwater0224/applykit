"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMyApplications } from "@/src/hooks/useApplication";
import {
  APPLICATION_STATUS_LABEL,
  APPLICATION_STATUS_TONE,
  ApplicationWithProgram,
} from "@/src/types/applications";
import { StatusBadge } from "@/src/components/dashboard/statusBadge";
import { getProgramAvailabilityView } from "@/src/components/programs/programAvailability";
import { DeleteDraftDialog } from "@/src/components/application/deleteDraftDialog";
import { formatDeadlineKst, parseDeadlineMs } from "@/src/lib/datetime/kst";
import { PageTitle } from "@/src/components/layout/pageTitle";


export default function MyApplicationsPage() {
  const { data, isLoading, error } = useMyApplications();
  // 닫히는 동안에도 공고명이 남아 있도록 대상과 열림 상태를 나눠 둔다
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    programTitle: string | null;
  } | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  // 목록을 다시 불러오기 전에도 삭제한 카드를 바로 감춘다
  const [deletedIds, setDeletedIds] = useState<string[]>([]);
  const deleteButtonRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const applications = data?.filter((app) => !deletedIds.includes(app.id));

  function handleDeleteRequest(
    application: ApplicationWithProgram,
    button: HTMLButtonElement,
  ) {
    deleteButtonRef.current = button;
    setDeleteTarget({
      id: application.id,
      programTitle: application.programs?.title ?? null,
    });
    setDeleteOpen(true);
  }

  // 취소하면 눌렀던 삭제 버튼으로, 삭제해서 버튼이 사라졌으면 목록으로 포커스를 돌린다
  function handleDialogCloseAutoFocus(event: Event) {
    event.preventDefault();
    const button = deleteButtonRef.current;
    if (button?.isConnected) button.focus();
    else listRef.current?.focus();
  }

  if (isLoading) {
    return (
      <div className="min-h-screen p-8">
        <div className="max-w-4xl mx-auto text-center" style={{ color: "var(--text-muted)" }}>
          로딩 중...
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen p-8">
        <div className="max-w-4xl mx-auto text-center" style={{ color: "var(--accent-rose)" }}>
          {error instanceof Error
            ? error.message
            : "지원서 목록을 불러오지 못했습니다"}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <header className="max-w-4xl mx-auto px-4 py-4">
        <PageTitle title="내 지원서" />
      </header>

      <div
        ref={listRef}
        tabIndex={-1}
        role="region"
        aria-label="지원서 목록"
        className="max-w-4xl mx-auto px-4 py-8 outline-none"
      >
        <p role="status" className="sr-only">
          {deletedIds.length > 0 ? "지원서를 삭제했습니다." : ""}
        </p>
        {applications && applications.length > 0 ? (
          <ul className="space-y-4">
            {applications.map((app) => (
              <ApplicationCard
                key={app.id}
                application={app}
                onDeleteRequest={handleDeleteRequest}
              />
            ))}
          </ul>
        ) : (
          <EmptyState />
        )}
      </div>

      {deleteTarget && (
        <DeleteDraftDialog
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          applicationId={deleteTarget.id}
          programTitle={deleteTarget.programTitle}
          onDeleted={(id) => setDeletedIds((prev) => [...prev, id])}
          onCloseAutoFocus={handleDialogCloseAutoFocus}
        />
      )}
    </div>
  );
}

function ApplicationCard({
  application,
  onDeleteRequest,
}: {
  application: ApplicationWithProgram;
  onDeleteRequest: (
    application: ApplicationWithProgram,
    button: HTMLButtonElement,
  ) => void;
}) {
  const router = useRouter();
  const program = application.programs;

  const dateText =
    application.is_complete && application.submitted_at
      ? `제출일: ${new Date(application.submitted_at).toLocaleString("ko-KR")}`
      : `최근 작성: ${new Date(application.created_at).toLocaleString("ko-KR")}`;

  // 공고가 삭제되면 지원서도 함께 지워지므로(FK cascade), 여기서 공고가 없는 것은
  // 운영기관이 공고를 작성 중으로 되돌려 지원자에게 보이지 않는 경우다.
  // 제목·마감일을 알 수 없어 마감 여부를 말하지 않고, 열 수 없는 공고로 가는 링크도 두지 않는다.
  // 답변과 첨부는 본인 데이터라 읽을 수 있으므로, 제출 완료 건은 지원서 상세로 가는 링크를 둔다
  if (!program) {
    return (
      <li
        className="rounded-xl border p-5"
        style={{ backgroundColor: "var(--card-bg)", borderColor: "var(--card-border)" }}
      >
        <div className="flex justify-between items-start gap-4">
          <div className="flex-1 min-w-0">
            <h2
              className="text-base font-medium break-keep"
              style={{ color: "var(--text-secondary)" }}
            >
              지금은 볼 수 없는 공고의 지원서입니다
            </h2>
            <p className="text-xs mt-2" style={{ color: "var(--text-muted)" }}>
              {dateText}
            </p>
          </div>
          <StatusBadge
            tone={APPLICATION_STATUS_TONE[application.status]}
            srPrefix="지원 상태"
          >
            {APPLICATION_STATUS_LABEL[application.status]}
          </StatusBadge>
        </div>

        {application.is_complete ? (
          <div
            className="mt-4 flex justify-end border-t pt-3"
            style={{ borderColor: "var(--card-border)" }}
          >
            {/* 카드 제목이 모두 같아 제출일로 구분한다 */}
            <Link
              href={`/applications/${application.id}`}
              aria-label={`제출한 내용 보기 (${dateText})`}
              className="inline-flex h-9 shrink-0 items-center rounded-md border border-(--card-border) px-3 text-xs font-medium text-(--text-primary) transition-colors hover:bg-(--navy-800) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--brand-500)"
            >
              제출한 내용 보기
            </Link>
          </div>
        ) : (
          <DraftDeleteFooter
            message="공고를 볼 수 없어 지금은 제출할 수 없습니다."
            buttonLabel={`볼 수 없는 공고의 지원서 삭제 (${dateText})`}
            onDelete={(button) => onDeleteRequest(application, button)}
          />
        )}
      </li>
    );
  }

  // 작성 중 지원서는 공고가 접수 중일 때만 이어서 작성 가능 (서버와 같은 기준)
  // 접수 중이 아니면 미제출 안내와 삭제 버튼 표시 - 카드를 누르면 지원 페이지의 안내 화면으로 이동
  const now = new Date();
  const isDraftLocked =
    !application.is_complete &&
    !getProgramAvailabilityView(
      { status: program.status ?? null, deadline: program.deadline },
      now,
    ).accepting;
  // 마감(closed이거나 마감 시각 지남)과, 공고가 모집 전으로 되돌려진 경우를 구분한다.
  // 운영기관 대시보드의 미제출 건수(overdueDrafts)와 같은 기준
  const deadlineMs = parseDeadlineMs(program.deadline);
  const isClosed =
    program.status === "closed" ||
    (deadlineMs !== null && now.getTime() > deadlineMs);

  const applyHref = `/programs/${program.id}/apply`;

  function handleClick(e: React.MouseEvent<HTMLLIElement>) {
    // 카드 안의 링크·버튼을 누른 경우는 그 요소의 동작에 맡김
    if ((e.target as HTMLElement).closest("a, button")) return;
    router.push(applyHref);
  }

  return (
    <li
      onClick={handleClick}
      className="rounded-xl border p-5 cursor-pointer transition"
      style={{ backgroundColor: "var(--card-bg)", borderColor: "var(--card-border)" }}
      onMouseEnter={(e) => (e.currentTarget.style.borderColor = "var(--brand-500)")}
      onMouseLeave={(e) => (e.currentTarget.style.borderColor = "var(--card-border)")}
    >
      <div className="flex justify-between items-start gap-4">
        <div className="flex-1 min-w-0">
          <h2 className="text-lg font-medium truncate" style={{ color: "var(--text-primary)" }}>
            {/* 마우스는 카드 어디를 눌러도 이동하고, 키보드는 이 링크로 이동한다 */}
            <Link
              href={applyHref}
              className="rounded-sm focus-visible:underline focus-visible:outline-none"
            >
              {program.title}
            </Link>
          </h2>
          {program.deadline && (
            <p className="text-sm mt-1" style={{ color: "var(--text-secondary)" }}>
              접수 마감:{" "}
              {formatDeadlineKst(program.deadline)}
            </p>
          )}
          <p className="text-xs mt-2" style={{ color: "var(--text-muted)" }}>
            {dateText}
          </p>
        </div>

        <div className="flex flex-col items-end gap-2 shrink-0">
          <StatusBadge
            tone={APPLICATION_STATUS_TONE[application.status]}
            srPrefix="지원 상태"
          >
            {APPLICATION_STATUS_LABEL[application.status]}
          </StatusBadge>
          {isDraftLocked && (
            <StatusBadge tone="muted">
              {isClosed ? "마감됨 · 미제출" : "모집 중 아님 · 미제출"}
            </StatusBadge>
          )}
        </div>
      </div>

      {isDraftLocked && (
        <DraftDeleteFooter
          message={
            isClosed
              ? "접수가 마감되어 제출할 수 없습니다."
              : "지금은 모집 중인 공고가 아니어서 제출할 수 없습니다."
          }
          buttonLabel={`${program.title} 지원서 삭제`}
          onDelete={(button) => onDeleteRequest(application, button)}
        />
      )}
    </li>
  );
}

// 제출할 수 없는 작성 중 지원서의 안내와 삭제 버튼
function DraftDeleteFooter({
  message,
  buttonLabel,
  onDelete,
}: {
  message: string;
  buttonLabel: string;
  onDelete: (button: HTMLButtonElement) => void;
}) {
  return (
    <div
      className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t pt-3"
      style={{ borderColor: "var(--card-border)" }}
    >
      <p className="text-xs break-keep" style={{ color: "var(--text-muted)" }}>
        {message}
      </p>
      <button
        type="button"
        onClick={(e) => onDelete(e.currentTarget)}
        aria-label={buttonLabel}
        className="ml-auto inline-flex h-9 shrink-0 items-center rounded-md border border-(--card-border) px-3 text-xs font-medium text-(--dash-negative-text) transition-colors hover:bg-(--navy-800) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--brand-500)"
      >
        삭제
      </button>
    </div>
  );
}

function EmptyState() {
  return (
    <div
      className="rounded-xl border p-12 text-center"
      style={{ backgroundColor: "var(--card-bg)", borderColor: "var(--card-border)" }}
    >
      <h2 className="text-lg font-medium mb-2" style={{ color: "var(--text-primary)" }}>
        아직 작성한 지원서가 없습니다
      </h2>
      <p className="text-sm mb-6" style={{ color: "var(--text-secondary)" }}>
        관심 있는 공고에 지원해보세요
      </p>
      <Link
        href="/programs"
        className="inline-block px-4 py-2 text-white rounded-md transition"
        style={{ backgroundColor: "var(--brand-600)" }}
      >
        공고보기
      </Link>
    </div>
  );
}
