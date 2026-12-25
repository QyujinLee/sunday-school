'use client';

import { useState } from 'react';

import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { useMutation } from '@tanstack/react-query';

import ActionModal from '@/components/common/ActionModal';
import { useToast } from '@/components/common/ToastProvider';
import { getButtonClassName } from '@/lib/button';
import { formatAmount, jsonInit, requestFinance } from '@/lib/finance/client';
import { formatEntryTitle } from '@/lib/finance/report';
import type { EditorTransaction, getReportEditor } from '@/server/finance/service';

import FinanceReportForm from '../FinanceReportForm';
import EntryForm, { type EntryItem } from './EntryForm';

type ReportEditorProps = NonNullable<Awaited<ReturnType<typeof getReportEditor>>>;

/**
 * 추천만으로 바로 저장할 수 있는(분류와 문구가 모두 있는) 거래인지 확인한다.
 */
function hasFullSuggestion({ suggestion }: EditorTransaction): boolean {
  return Boolean(suggestion.category && suggestion.title);
}

/**
 * 저장 요청의 줄을 화면에 바로 표시할 형태로 바꾼다.
 */
function applyItems(transactions: EditorTransaction[], items: EntryItem[]): EditorTransaction[] {
  const itemById = new Map(items.map((item) => [item.transaction_id, item]));

  return transactions.map((transaction) => {
    const item = itemById.get(transaction.id);

    return item
      ? {
          ...transaction,
          entries: item.entries.map((entry) => ({
            amount: entry.amount,
            category: entry.category,
            title: entry.title,
            place: entry.place ?? '',
            eventName: entry.event_name ?? '',
            donorName: entry.donor_name ?? '',
          })),
        }
      : transaction;
  });
}

/**
 * 보고서 기간의 거래를 분류하고 확정하는 관리자 화면을 렌더링한다.
 */
export default function ReportEditor({ report, blockers, pastValues, transactions }: ReportEditorProps) {
  const router = useRouter();
  const { showToast } = useToast();
  const [openId, setOpenId] = useState<string | null>(null);
  const [isBulkMode, setIsBulkMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
  // 저장한 내용을 바로 보여주고, 서버의 새 목록이 도착하면(base가 바뀌면) 서버 값을 쓴다.
  const [savedView, setSavedView] = useState({ base: transactions, rows: transactions });
  const rows = savedView.base === transactions ? savedView.rows : transactions;
  const isConfirmed = report.confirmedDate !== null;
  const unclassified = rows.filter((row) => row.entries.length === 0);
  const classified = rows.filter((row) => row.entries.length > 0);
  const suggested = unclassified.filter(hasFullSuggestion);
  // 먼저 고른 거래를 기준으로 입력칸을 채우므로, 뒤에 더 골라도 입력하던 내용이 남는다.
  const selected = selectedIds.flatMap((id) => rows.find((row) => row.id === id) ?? []);
  const isMixedSelection = selected.some((row) => row.amount > 0 !== selected[0].amount > 0);

  const saveMutation = useMutation({
    mutationFn: (items: EntryItem[]) => requestFinance('/api/finance/entries', jsonInit('PUT', { items })),
    onSuccess: (_result, items) => {
      setSavedView({ base: transactions, rows: applyItems(rows, items) });
      setOpenId(null);
      setSelectedIds([]);
      setIsBulkMode(false);
      showToast({ variant: 'success', message: `${items.length}건을 저장했습니다.` });
      router.refresh();
    },
    onError: (error) => showToast({ variant: 'error', message: '저장하지 못했습니다.', description: error.message }),
  });

  const confirmMutation = useMutation({
    mutationFn: () =>
      requestFinance(
        `/api/finance/reports/${report.id}`,
        jsonInit('PATCH', { action: isConfirmed ? 'cancel_confirm' : 'confirm' })
      ),
    onSuccess: () => {
      showToast({ variant: 'success', message: isConfirmed ? '확정을 취소했습니다.' : '보고서를 확정했습니다.' });
      router.refresh();
    },
    onError: (error) => showToast({ variant: 'error', message: '처리하지 못했습니다.', description: error.message }),
    onSettled: () => setIsConfirmModalOpen(false),
  });

  /**
   * 분류와 문구가 모두 추천된 거래를 한 번에 저장한다.
   */
  function handleApplySuggestions() {
    saveMutation.mutate(
      suggested.map(({ id, amount, suggestion }) => ({
        transaction_id: id,
        entries: [
          {
            amount,
            category: suggestion.category,
            title: suggestion.title,
            place: suggestion.place || null,
            event_name: suggestion.eventName || null,
            donor_name: null,
          },
        ],
      }))
    );
  }

  /**
   * 여러 거래를 골라 같은 내용으로 저장하는 모드를 켜거나 끈다.
   */
  function handleToggleBulkMode() {
    setIsBulkMode((prev) => !prev);
    setSelectedIds([]);
    setOpenId(null);
  }

  /**
   * 한 번에 지정할 거래를 고르거나 뺀다.
   */
  function handleToggleSelected(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }

  /**
   * 거래 한 줄과, 열려 있으면 그 자리의 입력칸을 렌더링한다.
   */
  function renderRow(row: EditorTransaction) {
    const isOpen = openId === row.id;

    return (
      <li key={row.id} className="p-3">
        <div className="flex items-start gap-3">
          {isBulkMode && !isConfirmed ? (
            <input
              type="checkbox"
              checked={selectedIds.includes(row.id)}
              onChange={() => handleToggleSelected(row.id)}
              aria-label={`${row.date} ${row.rawContent} 고르기`}
              className="mt-1 h-4 w-4 shrink-0"
            />
          ) : null}
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm text-[var(--color-text)]">
              <span className="min-w-0 break-words">
                <span className="mr-2 text-[var(--color-muted)]">{row.date.slice(5).replace('-', '/')}</span>
                {row.rawContent || '(내용 없음)'}
                <span className="ml-2 text-xs text-[var(--color-muted)]">{row.bankType}</span>
              </span>
              <span
                className={`font-semibold tabular-nums ${row.amount > 0 ? 'text-[var(--color-income)]' : 'text-[var(--color-expense)]'}`}
              >
                {row.amount > 0 ? '+' : ''}
                {formatAmount(row.amount)}
              </span>
            </p>
            {row.entries.length > 0 ? (
              row.entries.map((entry, index) => (
                <p key={index} className="mt-1 text-sm text-[var(--color-muted)]">
                  {entry.category} · {formatEntryTitle(entry.title, entry.place)}
                  {row.entries.length > 1 ? ` ${formatAmount(Math.abs(entry.amount))}` : ''}
                  {entry.eventName ? ` · ${entry.eventName}` : ''}
                  {entry.donorName ? ` · 후원자 ${entry.donorName}` : ''}
                </p>
              ))
            ) : row.suggestion.category ? (
              <p className="mt-1 text-sm text-[var(--color-primary)]">
                추천: {row.suggestion.category}
                {row.suggestion.title
                  ? ` · ${formatEntryTitle(row.suggestion.title, row.suggestion.place)}`
                  : ' (문구를 적어 주세요)'}
                {row.suggestion.eventName ? ` · ${row.suggestion.eventName}` : ''}
              </p>
            ) : (
              <p className="mt-1 text-sm text-[var(--color-danger)]">분류를 직접 골라 주세요.</p>
            )}
          </div>
          {isConfirmed || isBulkMode ? null : (
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpenId(isOpen ? null : row.id)}
              className={getButtonClassName({ variant: 'secondary', size: 'sm', className: 'shrink-0' })}
            >
              {row.entries.length > 0 ? '고치기' : '분류'}
            </button>
          )}
        </div>
        {isOpen ? (
          <div className="mt-3">
            <EntryForm
              targets={[row]}
              isSaving={saveMutation.isPending}
              onSave={saveMutation.mutate}
              onCancel={() => setOpenId(null)}
            />
          </div>
        ) : null}
      </li>
    );
  }

  return (
    <section className="mx-auto w-full max-w-5xl rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 sm:p-8">
      <Link href="/finance" prefetch={false} className="text-sm text-[var(--color-muted)] hover:underline">
        ← 재정보고 목록
      </Link>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[var(--color-text)]">{report.title}</h1>
          <p className="mt-1 text-sm text-[var(--color-muted)]">
            {report.start_date} ~ {report.end_date}
            {isConfirmed
              ? ` · ${report.confirmedDate} ${report.confirmedByName} 확정${report.isRevised ? ' (수정본)' : ''}`
              : ' · 작성 중'}
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            href={`/finance/${report.id}/report`}
            prefetch={false}
            className={getButtonClassName({ variant: isConfirmed ? 'primary' : 'secondary' })}
          >
            {isConfirmed ? '보고서 보기' : '미리 보기'}
          </Link>
          <button
            type="button"
            onClick={() => setIsConfirmModalOpen(true)}
            disabled={!isConfirmed && blockers.length > 0}
            className={getButtonClassName(
              isConfirmed ? { variant: 'secondary', tone: 'danger' } : { variant: 'primary' }
            )}
          >
            {isConfirmed ? '확정 취소' : '확정'}
          </button>
        </div>
      </div>

      {isConfirmed ? (
        <p className="mt-4 rounded-lg bg-[var(--color-success-soft)] p-3 text-sm text-[var(--color-success)]">
          확정한 보고서입니다. 거래나 기간을 고치려면 확정을 먼저 취소하세요.
        </p>
      ) : (
        <>
          {blockers.length > 0 ? (
            <div className="mt-4 rounded-lg bg-[var(--color-danger-soft)] p-3 text-sm text-[var(--color-danger)]">
              <p className="font-semibold">아직 확정할 수 없습니다.</p>
              <ul className="mt-1 list-disc pl-5">
                {blockers.map((blocker) => (
                  <li key={blocker}>{blocker}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <details className="mt-4 rounded-xl border border-[var(--color-border)] p-4">
            <summary className="cursor-pointer text-sm font-semibold text-[var(--color-text)]">
              제목·기간 고치기
            </summary>
            <div className="mt-3">
              <FinanceReportForm reportId={report.id} initialValues={report} />
            </div>
          </details>
        </>
      )}

      {!isConfirmed && rows.length > 1 ? (
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button
            type="button"
            aria-pressed={isBulkMode}
            onClick={handleToggleBulkMode}
            className={getButtonClassName({ variant: 'secondary' })}
          >
            {isBulkMode ? '여러 건 분류 그만하기' : '여러 건 한 번에 분류'}
          </button>
          {isBulkMode ? (
            <p className="text-sm text-[var(--color-muted)]">분류와 문구가 같은 거래를 모두 체크하세요.</p>
          ) : null}
        </div>
      ) : null}

      {unclassified.length > 0 ? (
        <>
          <div className="mt-8 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[var(--color-text)]">확인 필요 {unclassified.length}건</h2>
            {suggested.length > 0 ? (
              <button
                type="button"
                onClick={handleApplySuggestions}
                disabled={saveMutation.isPending}
                className={getButtonClassName({ variant: 'primary' })}
              >
                추천 모두 적용 ({suggested.length}건)
              </button>
            ) : null}
          </div>
          <ul className="mt-3 divide-y divide-[var(--color-border)] rounded-xl border border-[var(--color-border)]">
            {unclassified.map(renderRow)}
          </ul>
        </>
      ) : null}

      <h2 className="mt-8 text-base font-semibold text-[var(--color-text)]">분류한 거래 {classified.length}건</h2>
      {classified.length > 0 ? (
        <ul className="mt-3 divide-y divide-[var(--color-border)] rounded-xl border border-[var(--color-border)]">
          {classified.map(renderRow)}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-[var(--color-muted)]">
          {rows.length === 0 ? '이 기간의 거래가 없습니다. 거래내역을 먼저 올려 주세요.' : '아직 없습니다.'}
        </p>
      )}

      {selected.length > 0 ? (
        <div className="sticky bottom-4 mt-6 max-h-[70dvh] overflow-y-auto rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-surface)] p-4 shadow-lg">
          <p className="mb-3 text-sm font-semibold text-[var(--color-text)]">
            고른 {selected.length}건을 같은 내용으로 저장합니다.
          </p>
          {isMixedSelection ? (
            <p role="alert" className="text-sm text-[var(--color-danger)]">
              수입과 지출은 함께 지정할 수 없습니다. 한쪽만 골라 주세요.
            </p>
          ) : (
            <EntryForm
              key={selected[0].id}
              targets={selected}
              isSaving={saveMutation.isPending}
              onSave={saveMutation.mutate}
              onCancel={() => setSelectedIds([])}
            />
          )}
        </div>
      ) : null}

      <datalist id="finance-titles">
        {pastValues.titles.map((value) => (
          <option key={value} value={value} />
        ))}
      </datalist>
      <datalist id="finance-places">
        {pastValues.places.map((value) => (
          <option key={value} value={value} />
        ))}
      </datalist>
      <datalist id="finance-events">
        {pastValues.eventNames.map((value) => (
          <option key={value} value={value} />
        ))}
      </datalist>

      <ActionModal
        isOpen={isConfirmModalOpen}
        title={isConfirmed ? '확정 취소' : '보고서 확정'}
        message={
          isConfirmed
            ? '다시 확정할 때까지 선생님들에게 보이지 않습니다.\n다시 확정하면 수정본으로 표시됩니다.'
            : '확정하면 모든 선생님이 볼 수 있고, 이 기간의 거래는 고칠 수 없습니다.'
        }
        buttons={[
          { label: '닫기', autoClose: true, disabled: confirmMutation.isPending },
          {
            label: confirmMutation.isPending ? '처리 중...' : isConfirmed ? '확정 취소' : '확정',
            tone: isConfirmed ? 'danger' : 'primary',
            variant: 'solid',
            disabled: confirmMutation.isPending,
            onClick: () => confirmMutation.mutate(),
          },
        ]}
        onClose={() => setIsConfirmModalOpen(false)}
      />
    </section>
  );
}
