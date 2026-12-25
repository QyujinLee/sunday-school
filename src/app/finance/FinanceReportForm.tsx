'use client';

import { useRouter } from 'next/navigation';

import { useMutation } from '@tanstack/react-query';

import FormField, { INPUT_CLASS_NAME } from '@/components/common/FormField';
import { useToast } from '@/components/common/ToastProvider';
import { getButtonClassName } from '@/lib/button';
import { jsonInit, requestFinance } from '@/lib/finance/client';
import type { FinanceReportPayload } from '@/lib/validation/finance';

type FinanceReportFormProps = {
  /** 없으면 새 보고서를 만든다. */
  reportId?: string;
  initialValues: FinanceReportPayload;
};

/**
 * 보고서의 제목과 기간을 입력받아 새로 만들거나 고친다.
 */
export default function FinanceReportForm({ reportId, initialValues }: FinanceReportFormProps) {
  const router = useRouter();
  const { showToast } = useToast();
  const mutation = useMutation({
    mutationFn: (report: FinanceReportPayload) =>
      reportId
        ? requestFinance<{ report_id?: string }>(
            `/api/finance/reports/${reportId}`,
            jsonInit('PATCH', { action: 'update', report })
          )
        : requestFinance<{ report_id?: string }>('/api/finance/reports', jsonInit('POST', report)),
    onSuccess: ({ report_id: createdId }) => {
      showToast({ variant: 'success', message: reportId ? '제목과 기간을 고쳤습니다.' : '보고서를 만들었습니다.' });

      if (createdId) {
        router.push(`/finance/${createdId}`);
      } else {
        router.refresh();
      }
    },
  });

  /**
   * 입력값을 모아 저장한다.
   */
  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);

    mutation.mutate({
      title: String(formData.get('title')),
      start_date: String(formData.get('start_date')),
      end_date: String(formData.get('end_date')),
    });
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-3">
      <FormField label="제목" required>
        <input name="title" required maxLength={50} defaultValue={initialValues.title} className={INPUT_CLASS_NAME} />
      </FormField>
      <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2">
        <FormField label="시작일" required>
          <input
            name="start_date"
            type="date"
            required
            defaultValue={initialValues.start_date}
            className={INPUT_CLASS_NAME}
          />
        </FormField>
        <FormField label="종료일" required>
          <input
            name="end_date"
            type="date"
            required
            defaultValue={initialValues.end_date}
            className={INPUT_CLASS_NAME}
          />
        </FormField>
      </div>
      {mutation.error ? (
        <p role="alert" className="text-sm text-[var(--color-danger)]">
          {mutation.error.message}
        </p>
      ) : null}
      <div>
        <button
          type="submit"
          disabled={mutation.isPending}
          className={getButtonClassName({ variant: reportId ? 'secondary' : 'primary' })}
        >
          {mutation.isPending ? '저장 중...' : reportId ? '제목·기간 저장' : '보고서 만들기'}
        </button>
      </div>
    </form>
  );
}
