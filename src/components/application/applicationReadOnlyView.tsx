'use client';

import { useId } from 'react';
import { FormField, FormSchema } from '@/src/types/form';
import { ApplicationFormData } from '@/src/types/applications';
import {
  ApplicationFile,
  formatFileSize,
} from '@/src/types/applicationFile';
import { useFileSignedUrl } from '@/src/hooks/useApplicationFiles';

interface ApplicationReadOnlyViewProps {
  schema: FormSchema;
  value: ApplicationFormData;
  files: ApplicationFile[];
  /**
   * 첨부 다운로드 허용 여부 (기본 true)
   * - 운영기관은 제출된 지원서(is_complete = true)의 첨부만 Storage에서 열 수 있으므로
   *   작성 중인 지원서에서는 false로 넘겨 버튼을 비활성화하고 안내를 보여 준다
   */
  attachmentsDownloadable?: boolean;
  /**
   * 첨부 목록을 아직 읽지 못한 상태. 목록을 받았으면 넘기지 않는다
   * - files가 빈 배열이어도 "첨부 파일 없음"으로 단정하지 않기 위해 구분한다
   */
  filesPending?: FilesPending;
}

export type FilesPending = 'loading' | 'error';

/**
 * 제출된 지원서를 읽기 전용으로 표시
 * - 편집 불가, 다운로드만 가능
 */
export function ApplicationReadOnlyView({
  schema,
  value,
  files,
  attachmentsDownloadable = true,
  filesPending,
}: ApplicationReadOnlyViewProps) {
  if (schema.fields.length === 0) {
    return (
      <div
        className="rounded-xl border p-8 text-center"
        style={{ backgroundColor: "var(--card-bg)", borderColor: "var(--card-border)", color: "var(--text-muted)" }}
      >
        양식 정보가 없습니다
      </div>
    );
  }

  return (
    <div
      className="rounded-xl border p-6 space-y-6"
      style={{ backgroundColor: "var(--card-bg)", borderColor: "var(--card-border)" }}
    >
      {schema.fields.map((field) => (
        <ReadOnlyField
          key={field.id}
          field={field}
          value={value[field.id]}
          fieldFiles={files.filter((f) => f.field_key === field.id)}
          attachmentsDownloadable={attachmentsDownloadable}
          filesPending={filesPending}
        />
      ))}
    </div>
  );
}

interface ReadOnlyFieldProps {
  field: FormField;
  value: ApplicationFormData[string] | undefined;
  fieldFiles: ApplicationFile[];
  attachmentsDownloadable: boolean;
  filesPending?: FilesPending;
}

function ReadOnlyField({
  field,
  value,
  fieldFiles,
  attachmentsDownloadable,
  filesPending,
}: ReadOnlyFieldProps) {
  return (
    <div
      className="pb-4 border-b last:border-0 last:pb-0"
      style={{ borderColor: "var(--navy-700)" }}
    >
      <p className="text-sm font-medium mb-2" style={{ color: "var(--text-secondary)" }}>
        {field.label}
        {field.required && <span className="ml-1" style={{ color: "var(--accent-rose)" }}>*</span>}
      </p>

      {field.type === 'file' ? (
        <FileFieldReadOnly
          files={fieldFiles}
          downloadable={attachmentsDownloadable}
          pending={filesPending}
        />
      ) : (
        <ReadOnlyValue field={field} value={value} />
      )}
    </div>
  );
}

function ReadOnlyValue({
  field,
  value,
}: {
  field: FormField;
  value: ApplicationFormData[string] | undefined;
}) {
  const isEmpty =
    value === null ||
    value === undefined ||
    value === '' ||
    (Array.isArray(value) && value.length === 0);

  if (isEmpty) {
    return <p className="text-sm" style={{ color: "var(--text-muted)" }}>답변 없음</p>;
  }

  if (field.type === 'checkbox' && Array.isArray(value)) {
    return (
      <p className="text-sm whitespace-pre-wrap" style={{ color: "var(--text-primary)" }}>
        {value.join(', ')}
      </p>
    );
  }

  if (field.type === 'date' && typeof value === 'string') {
    return (
      <p className="text-sm" style={{ color: "var(--text-primary)" }}>
        {new Date(value).toLocaleDateString('ko-KR')}
      </p>
    );
  }

  return (
    <p className="text-sm whitespace-pre-wrap wrap-break-word" style={{ color: "var(--text-primary)" }}>
      {String(value)}
    </p>
  );
}

function FileFieldReadOnly({
  files,
  downloadable,
  pending,
}: {
  files: ApplicationFile[];
  downloadable: boolean;
  pending?: FilesPending;
}) {
  const signedUrlMutation = useFileSignedUrl();
  const noticeId = useId();

  if (pending) {
    return (
      <p className="text-sm" style={{ color: "var(--text-muted)" }}>
        {pending === 'loading'
          ? '첨부 파일을 불러오는 중...'
          : '첨부 파일을 확인하지 못했습니다'}
      </p>
    );
  }

  if (files.length === 0) {
    return <p className="text-sm" style={{ color: "var(--text-muted)" }}>첨부 파일 없음</p>;
  }

  async function handleDownload(fileId: string) {
    // disabled 버튼은 클릭 이벤트가 나지 않지만, 다운로드 불가 상태에서는 요청 자체를 막는다
    if (!downloadable) return;
    try {
      const result = await signedUrlMutation.mutateAsync(fileId);
      window.open(result.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      console.error('[FileFieldReadOnly] signed url failed', err);
    }
  }

  return (
    <div className="space-y-2">
      {!downloadable && (
        <p id={noticeId} className="text-xs sm:text-sm" style={{ color: "var(--text-muted)" }}>
          작성 중인 지원서의 첨부파일은 제출 후 열람할 수 있습니다
        </p>
      )}
      <ul className="space-y-2">
        {files.map((file) => (
          <li
            key={file.id}
            className="flex items-center justify-between px-3 py-2 border rounded-md"
            style={{ borderColor: "var(--navy-600)" }}
          >
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate" style={{ color: "var(--text-primary)" }}>
                {file.file_name}
              </p>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                {formatFileSize(file.size_bytes)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleDownload(file.id)}
              disabled={!downloadable || signedUrlMutation.isPending}
              aria-disabled={!downloadable || signedUrlMutation.isPending}
              aria-describedby={downloadable ? undefined : noticeId}
              className="ml-3 shrink-0 px-3 py-1 text-sm border rounded-md disabled:opacity-50 disabled:cursor-not-allowed"
              style={{ borderColor: "var(--brand-500)", color: "var(--brand-500)" }}
            >
              {signedUrlMutation.isPending ? '준비 중...' : '다운로드'}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
