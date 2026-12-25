'use client';

import { useRef, useState } from 'react';

import { useRouter } from 'next/navigation';

import { useMutation } from '@tanstack/react-query';

import FormField, { INPUT_CLASS_NAME } from '@/components/common/FormField';
import { useToast } from '@/components/common/ToastProvider';
import { getButtonClassName } from '@/lib/button';
import { requestFinance } from '@/lib/finance/client';

type UploadResult = {
  start_date: string;
  end_date: string;
  account_last_digits: string | null;
  new_count: number;
  duplicate_count: number;
  updated_count: number;
  auto_count: number;
};

/**
 * 거래내역 엑셀을 서버로 보낸다. isDryRun이면 저장하지 않고 결과만 받는다.
 */
async function postBankFile(file: File, isDryRun: boolean): Promise<UploadResult> {
  const body = new FormData();
  body.set('file', file);
  body.set('dry_run', String(isDryRun));

  return (await requestFinance<{ result: UploadResult }>('/api/finance/transactions', { method: 'POST', body })).result;
}

/**
 * 카카오뱅크 엑셀을 고르면 먼저 내용을 확인하고, 확인 후 저장하는 관리자용 패널을 렌더링한다.
 */
export default function FinanceUploadPanel({ uploadedUntil }: { uploadedUntil: string | null }) {
  const router = useRouter();
  const { showToast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);

  const checkMutation = useMutation({ mutationFn: (nextFile: File) => postBankFile(nextFile, true) });
  const saveMutation = useMutation({
    mutationFn: (nextFile: File) => postBankFile(nextFile, false),
    onSuccess: (result) => {
      showToast({
        variant: 'success',
        message: `새 거래 ${result.new_count}건을 저장했습니다.`,
        description: result.auto_count > 0 ? `헌금·이자 등 ${result.auto_count}건은 자동으로 분류했습니다.` : undefined,
      });
      handleReset();
      router.refresh();
    },
  });
  const result = checkMutation.data;
  const error = saveMutation.error ?? checkMutation.error;

  /**
   * 고른 파일과 확인 결과를 비운다.
   */
  function handleReset() {
    setFile(null);
    checkMutation.reset();
    saveMutation.reset();

    if (inputRef.current) {
      inputRef.current.value = '';
    }
  }

  /**
   * 파일을 고르면 바로 저장하지 않고 내용을 먼저 확인한다.
   */
  function handleChangeFile(event: React.ChangeEvent<HTMLInputElement>) {
    const nextFile = event.target.files?.[0];
    checkMutation.reset();
    saveMutation.reset();
    setFile(nextFile ?? null);

    if (nextFile) {
      checkMutation.mutate(nextFile);
    }
  }

  return (
    <section className="rounded-xl border border-[var(--color-border)] p-4">
      <h2 className="text-base font-semibold text-[var(--color-text)]">거래내역 올리기</h2>
      <p className="mt-1 text-sm text-[var(--color-muted)]">
        {uploadedUntil ? `${uploadedUntil}까지 받았습니다. ` : ''}이미 올린 거래와 겹쳐도 빠진 거래만 추가합니다.
      </p>

      <div className="mt-3">
        <FormField label="카카오뱅크 엑셀 파일" hint="이메일로 받은 파일을 그대로 고르세요. 비밀번호는 묻지 않습니다.">
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx"
            onChange={handleChangeFile}
            disabled={saveMutation.isPending}
            className={INPUT_CLASS_NAME}
          />
        </FormField>
      </div>

      {checkMutation.isPending ? (
        <p role="status" className="mt-3 text-sm text-[var(--color-muted)]">
          파일을 확인하고 있습니다...
        </p>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-[var(--color-danger-soft)] p-3 text-sm text-[var(--color-danger)]"
        >
          {error.message}
        </p>
      ) : null}

      {result && file ? (
        <div className="mt-3 rounded-lg bg-[var(--color-surface-soft)] p-3 text-sm text-[var(--color-text)]">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="text-[var(--color-muted)]">받은 기간</dt>
            <dd>{result.start_date <= result.end_date ? `${result.start_date} ~ ${result.end_date}` : '없음'}</dd>
            <dt className="text-[var(--color-muted)]">계좌 끝자리</dt>
            <dd>{result.account_last_digits ?? '확인 안 됨'}</dd>
            <dt className="text-[var(--color-muted)]">새 거래</dt>
            <dd className="font-semibold">{result.new_count}건</dd>
            <dt className="text-[var(--color-muted)]">이미 있는 거래</dt>
            <dd>
              {result.duplicate_count}건
              {result.updated_count > 0 ? ` (내용이 바뀐 ${result.updated_count}건은 갱신)` : ''}
            </dd>
          </dl>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => saveMutation.mutate(file)}
              disabled={saveMutation.isPending}
              className={getButtonClassName({ variant: 'primary' })}
            >
              {saveMutation.isPending ? '저장 중...' : '저장'}
            </button>
            <button
              type="button"
              onClick={handleReset}
              disabled={saveMutation.isPending}
              className={getButtonClassName({ variant: 'secondary' })}
            >
              취소
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
