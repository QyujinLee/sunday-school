'use client';

import { useState } from 'react';

import FormField, { INPUT_CLASS_NAME } from '@/components/common/FormField';
import { getButtonClassName } from '@/lib/button';
import { DONATION_CATEGORY, getCategoriesForAmount, getEventNameByCategory } from '@/lib/finance/categories';
import { formatAmount } from '@/lib/finance/client';
import type { FinanceEntryPayload } from '@/lib/validation/finance';
import type { EditorEntry, EditorTransaction } from '@/server/finance/service';
import { toKstDateFromYmd } from '@/utils/date';

type EntryLine = Omit<EditorEntry, 'amount'> & { amountText: string };

export type EntryItem = { transaction_id: string; entries: FinanceEntryPayload[] };

type EntryFormProps = {
  /** 두 건 이상이면 같은 내용을 한 번에 지정하고, 나누기는 할 수 없다. */
  targets: EditorTransaction[];
  isSaving: boolean;
  onSave: (items: EntryItem[]) => void;
  onCancel: () => void;
};

/**
 * 숫자가 아닌 글자를 뺀 금액을 정수로 읽는다.
 */
function readAmount(text: string): number {
  return Number(text.replace(/\D/g, ''));
}

/**
 * 저장된 줄이 있으면 그 내용으로, 없으면 추천 내용으로 입력칸을 채운다.
 */
function toInitialLines(target: EditorTransaction): EntryLine[] {
  if (target.entries.length > 0) {
    return target.entries.map(({ amount, ...entry }) => ({ ...entry, amountText: formatAmount(Math.abs(amount)) }));
  }

  return [{ ...target.suggestion, donorName: '', amountText: formatAmount(Math.abs(target.amount)) }];
}

/**
 * 거래의 분류·문구·장소·행사·후원자를 입력받는다. 한 거래는 여러 줄로 나눌 수 있다.
 */
export default function EntryForm({ targets, isSaving, onSave, onCancel }: EntryFormProps) {
  const [target] = targets;
  const isBulk = targets.length > 1;
  const [lines, setLines] = useState(() => (isBulk ? toInitialLines(target).slice(0, 1) : toInitialLines(target)));
  const isSplit = lines.length > 1;
  const remaining = Math.abs(target.amount) - lines.reduce((sum, line) => sum + readAmount(line.amountText), 0);
  const categories = getCategoriesForAmount(target.amount, !isBulk && target.isFirstDeposit);

  /**
   * 한 줄의 일부 값만 바꾼다.
   */
  function handleChangeLine(index: number, change: Partial<EntryLine>) {
    setLines((prev) => prev.map((line, lineIndex) => (lineIndex === index ? { ...line, ...change } : line)));
  }

  /**
   * 분류를 바꾼다. 행사 분류를 고르면 행사 이름을 채우고, 다른 분류로 바꾸면 자동으로 채운 이름만 지운다.
   */
  function handleChangeCategory(index: number, category: string) {
    const transactedAt = toKstDateFromYmd(target.date);
    const line = lines[index];
    const isAutoName = line.eventName === getEventNameByCategory(line.category, transactedAt);
    const eventName = getEventNameByCategory(category, transactedAt) || (isAutoName ? '' : line.eventName);
    handleChangeLine(index, { category: category as EntryLine['category'], eventName });
  }

  /**
   * 남은 금액으로 새 줄을 추가한다.
   */
  function handleAddLine() {
    setLines((prev) => [
      ...prev,
      { ...prev[0], category: '', title: '', donorName: '', amountText: remaining > 0 ? formatAmount(remaining) : '' },
    ]);
  }

  /**
   * 입력한 줄을 거래마다 저장할 형태로 바꿔 넘긴다.
   */
  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    onSave(
      targets.map((item) => ({
        transaction_id: item.id,
        entries: lines.map((line) => ({
          amount: isSplit ? Math.sign(item.amount) * readAmount(line.amountText) : item.amount,
          category: line.category,
          title: line.title,
          place: line.place,
          event_name: line.eventName,
          donor_name: line.category === DONATION_CATEGORY ? line.donorName : null,
        })),
      }))
    );
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-4 rounded-lg bg-[var(--color-surface-soft)] p-4">
      {lines.map((line, index) => (
        <fieldset
          key={index}
          className={`grid gap-3 sm:grid-cols-2 lg:grid-cols-3 ${index > 0 ? 'border-t border-[var(--color-border)] pt-4' : ''}`}
        >
          {isSplit ? (
            <div className="flex items-end gap-2">
              <FormField label={`금액 ${index + 1}`} required className="flex-1">
                <input
                  inputMode="numeric"
                  required
                  value={line.amountText}
                  onChange={(event) => handleChangeLine(index, { amountText: event.target.value })}
                  onBlur={() => handleChangeLine(index, { amountText: formatAmount(readAmount(line.amountText)) })}
                  className={INPUT_CLASS_NAME}
                />
              </FormField>
              <button
                type="button"
                onClick={() => setLines((prev) => prev.filter((_, lineIndex) => lineIndex !== index))}
                className={getButtonClassName({ variant: 'secondary', tone: 'danger' })}
              >
                줄 삭제
              </button>
            </div>
          ) : null}
          <FormField label="분류" required>
            <select
              required
              value={line.category}
              onChange={(event) => handleChangeCategory(index, event.target.value)}
              className={INPUT_CLASS_NAME}
            >
              <option value="">선택</option>
              {categories.map((category) => (
                <option key={category}>{category}</option>
              ))}
            </select>
          </FormField>
          <FormField label="보고서 문구" required>
            <input
              required
              maxLength={100}
              list="finance-titles"
              placeholder="예: 교사 음료 구매비용"
              value={line.title}
              onChange={(event) => handleChangeLine(index, { title: event.target.value })}
              className={INPUT_CLASS_NAME}
            />
          </FormField>
          <FormField label="장소" showOptional hint="괄호는 자동으로 붙습니다.">
            <input
              maxLength={50}
              list="finance-places"
              value={line.place}
              onChange={(event) => handleChangeLine(index, { place: event.target.value })}
              className={INPUT_CLASS_NAME}
            />
          </FormField>
          <FormField label="행사 이름" showOptional hint="따로 결산할 행사일 때만 적습니다.">
            <input
              maxLength={50}
              list="finance-events"
              placeholder="예: 2026 여름성경학교"
              value={line.eventName}
              onChange={(event) => handleChangeLine(index, { eventName: event.target.value })}
              className={INPUT_CLASS_NAME}
            />
          </FormField>
          {line.category === DONATION_CATEGORY ? (
            <FormField
              label="후원자"
              showOptional
              hint="행사 결산에만 나옵니다. 이름을 밝히지 않으면 '익명'으로 적습니다."
            >
              <input
                maxLength={50}
                value={line.donorName}
                onChange={(event) => handleChangeLine(index, { donorName: event.target.value })}
                className={INPUT_CLASS_NAME}
              />
            </FormField>
          ) : null}
        </fieldset>
      ))}

      {isSplit && remaining !== 0 ? (
        <p role="status" className="text-sm text-[var(--color-danger)]">
          {remaining > 0
            ? `아직 ${formatAmount(remaining)}원이 남았습니다.`
            : `거래금액보다 ${formatAmount(-remaining)}원 많습니다.`}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={isSaving || (isSplit && remaining !== 0)}
          className={getButtonClassName({ variant: 'primary' })}
        >
          {isSaving ? '저장 중...' : isBulk ? `${targets.length}건 저장` : '저장'}
        </button>
        {isBulk ? null : (
          <button type="button" onClick={handleAddLine} className={getButtonClassName({ variant: 'secondary' })}>
            거래 나누기
          </button>
        )}
        <button type="button" onClick={onCancel} className={getButtonClassName({ variant: 'secondary' })}>
          닫기
        </button>
      </div>
    </form>
  );
}
