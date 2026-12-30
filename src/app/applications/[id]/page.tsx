'use client';

import { useParams } from 'next/navigation';
import { ArrowLeft } from "lucide-react";
import Link from 'next/link';
import { useApplication } from '@/src/hooks/useApplication';
import { useApplicationFiles } from '@/src/hooks/useApplicationFiles';
import {
  ApplicationReadOnlyView,
  type FilesPending,
} from '@/src/components/application/applicationReadOnlyView';
import { buildSchemalessApplicationView } from '@/src/lib/application/schemalessView';
import {
  APPLICATION_STATUS_LABEL,
  APPLICATION_STATUS_TONE,
  type ApplicationWithProgram,
} from '@/src/types/applications';
import type { ApplicationFile } from '@/src/types/applicationFile';
import { StatusBadge } from '@/src/components/dashboard/statusBadge';
import { FormSchema } from '@/src/types/form';
import { PAGE_TITLE_CLASS } from "@/src/components/layout/pageTitle";

export default function ApplicationDetailPage() {
  const params = useParams();
  const applicationId = params.id as string;

  const {
    data: application,
    isLoading: isAppLoading,
    error: appError,
  } = useApplication(applicationId);

  const {
    data: files,
    isError: isFilesError,
    isFetching: isFilesFetching,
    errorUpdateCount: filesErrorCount,
    refetch: refetchFiles,
  } = useApplicationFiles(applicationId);

  if (isAppLoading) {
    return (
      <div className="min-h-screen p-8">
        <div className="max-w-3xl mx-auto text-center" style={{ color: "var(--text-muted)" }}>
          로딩 중...
        </div>
      </div>
    );
  }

  if (appError || !application) {
    return (
      <div className="min-h-screen p-8">
        <div className="max-w-3xl mx-auto text-center" style={{ color: "var(--accent-rose)" }}>
          지원서를 찾을 수 없습니다
        </div>
      </div>
    );
  }

  const program = application.programs;

  const schema: FormSchema = program?.form_schema ?? { fields: [], version: 1 }

  // 첨부 목록을 못 받았으면 "첨부 없음"으로 보이지 않게 구분한다.
  // 답변은 첨부와 별개로 읽을 수 있으므로 화면 전체를 막지 않는다
  const filesPending: FilesPending | undefined =
    files !== undefined ? undefined : isFilesError ? 'error' : 'loading';
  // 다시 시도하는 동안에도 안내와 버튼이 사라지지 않게, 실패한 적이 있으면 계속 보여 준다
  const showFilesError =
    files === undefined &&
    filesErrorCount > 0 &&
    (!program || schema.fields.some((field) => field.type === 'file'));

  return (
    <div className="min-h-screen" style={{ backgroundColor: "var(--page-bg)" }}>
      <header
        className="border-b"
        style={{ backgroundColor: "var(--navy-900)", borderColor: "var(--navy-700)" }}
      >
        <div className="max-w-3xl mx-auto px-4 py-4">
          <Link
            href="/applications"
            className="inline-flex items-center gap-1 text-sm transition"
            style={{ color: "var(--text-muted)" }}
          >
            <ArrowLeft size={16} strokeWidth={1.5} aria-hidden="true" className="shrink-0" />
            내 지원서 목록
          </Link>
          <div className="mt-2 flex justify-between items-start gap-4">
            <div className="flex-1 min-w-0">
              <h1 className={`${PAGE_TITLE_CLASS} ${program ? 'truncate' : 'break-keep'}`}>
                {program ? program.title : '지금은 볼 수 없는 공고의 지원서입니다'}
              </h1>
              {application.submitted_at && (
                <p className="text-sm mt-1" style={{ color: "var(--text-muted)" }}>
                  제출일:{' '}
                  {new Date(application.submitted_at).toLocaleString('ko-KR')}
                </p>
              )}
            </div>
            <StatusBadge
              tone={APPLICATION_STATUS_TONE[application.status]}
              srPrefix="지원 상태"
              className="mt-1.5"
            >
              {APPLICATION_STATUS_LABEL[application.status]}
            </StatusBadge>
          </div>
        </div>
      </header>

      <div className="max-w-3xl mx-auto px-4 py-8 space-y-6">
        {showFilesError && (
          <FilesErrorNotice
            retrying={isFilesFetching}
            onRetry={() => void refetchFiles()}
          />
        )}
        {program ? (
          <ApplicationReadOnlyView
            schema={schema}
            value={application.form_data}
            files={files ?? []}
            filesPending={filesPending}
          />
        ) : (
          <HiddenProgramApplication
            application={application}
            files={files ?? []}
            filesPending={filesPending}
          />
        )}
      </div>
    </div>
  );
}

// 운영기관이 공고를 작성 중으로 되돌려 지원자가 공고와 양식을 읽지 못하는 지원서.
// (공고를 삭제하면 지원서도 함께 지워지므로 삭제된 공고가 아니다)
// 답변과 첨부는 본인 데이터라 질문 제목 없이 보여 준다
function HiddenProgramApplication({
  application,
  files,
  filesPending,
}: {
  application: ApplicationWithProgram;
  files: ApplicationFile[];
  filesPending?: FilesPending;
}) {
  const view = buildSchemalessApplicationView(application.form_data, files);
  const hasAnswers = Object.keys(view.value).length > 0;
  const isEmpty = !hasAnswers && !filesPending && files.length === 0;

  return (
    <section aria-labelledby="application-content-heading">
      <h2
        id="application-content-heading"
        className="text-base font-medium"
        style={{ color: "var(--text-primary)" }}
      >
        {application.is_complete === true ? '제출한 내용' : '작성 중이던 내용 (미제출)'}
      </h2>
      {!isEmpty && (
        <p className="mt-1 text-sm break-keep" style={{ color: "var(--text-secondary)" }}>
          {hasAnswers
            ? '공고를 볼 수 없어 질문 제목을 표시할 수 없습니다. 답변 순서는 실제 질문과 다를 수 있고, 빈 답변은 표시되지 않습니다.'
            : '입력한 답변이 없습니다.'}
        </p>
      )}
      <div className="mt-4">
        {isEmpty ? (
          <p
            className="rounded-xl border p-8 text-center text-sm break-keep"
            style={{ backgroundColor: "var(--card-bg)", borderColor: "var(--card-border)", color: "var(--text-muted)" }}
          >
            입력한 답변과 첨부 파일이 없습니다
          </p>
        ) : (
          <ApplicationReadOnlyView {...view} filesPending={filesPending} />
        )}
      </div>
    </section>
  );
}

function FilesErrorNotice({
  retrying,
  onRetry,
}: {
  retrying: boolean;
  onRetry: () => void;
}) {
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border px-4 py-3"
      style={{ backgroundColor: "var(--card-bg)", borderColor: "var(--card-border)" }}
    >
      <p role="alert" className="text-sm break-keep" style={{ color: "var(--dash-negative-text)" }}>
        첨부 파일 목록을 불러오지 못했습니다
      </p>
      {/* disabled는 포커스를 잃게 하므로 aria-disabled로 중복 요청만 막는다 */}
      <button
        type="button"
        onClick={() => {
          if (!retrying) onRetry();
        }}
        aria-disabled={retrying}
        className="ml-auto inline-flex h-9 shrink-0 items-center rounded-md border border-(--card-border) px-3 text-xs font-medium text-(--text-primary) transition-colors hover:bg-(--navy-800) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--brand-500) aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
      >
        {retrying ? '불러오는 중...' : '다시 시도'}
      </button>
    </div>
  );
}
