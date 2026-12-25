import { describe, expect, it } from 'vitest';

import {
  type FinanceEntryPayload,
  financeEntriesSchema,
  financeReportSchema,
  getEntriesError,
} from '@/lib/validation/finance';

const entry = (amount: number, category: string, donorName: string | null = null): FinanceEntryPayload => ({
  amount,
  category,
  title: '가짜 문구',
  place: null,
  event_name: null,
  donor_name: donorName,
});

describe('getEntriesError', () => {
  it('합계·방향·분류가 맞으면 통과한다', () => {
    expect(getEntriesError(-5000, false, [entry(-3000, '간식·식비'), entry(-2000, '교재·비품')])).toBeNull();
    expect(getEntriesError(5000, false, [entry(5000, '후원금', '익명')])).toBeNull();
    expect(getEntriesError(5000, true, [entry(5000, '이월금')])).toBeNull();
  });

  it.each([
    ['합계 불일치', -5000, [entry(-3000, '간식·식비')]],
    ['반대 방향으로 합계를 맞춤', -5000, [entry(-6000, '간식·식비'), entry(1000, '간식·식비')]],
    ['지출에 수입 분류', -5000, [entry(-5000, '후원금')]],
    ['첫 입금이 아닌 이월금', 5000, [entry(5000, '이월금')]],
    ['후원금이 아닌데 후원자', 5000, [entry(5000, '지원금', '가나다')]],
  ])('%s이면 막는다', (_label, amount, entries) => {
    expect(getEntriesError(amount, false, entries)).not.toBeNull();
  });
});

describe('재정 입력 스키마', () => {
  it('빈 칸은 null로 바꾸고 같은 거래를 두 번 보내면 거부한다', () => {
    const item = { transaction_id: 'a', entries: [{ ...entry(100, '후원금'), place: ' ' }] };

    expect(financeEntriesSchema.parse({ items: [item] }).items[0].entries[0].place).toBeNull();
    expect(financeEntriesSchema.safeParse({ items: [item, item] }).success).toBe(false);
  });

  it('종료일이 시작일보다 빠르거나 없는 날짜면 거부한다', () => {
    const report = { title: '가짜', start_date: '2026-10-01', end_date: '2026-12-31' };

    expect(financeReportSchema.safeParse(report).success).toBe(true);
    expect(financeReportSchema.safeParse({ ...report, end_date: '2026-09-30' }).success).toBe(false);
    expect(financeReportSchema.safeParse({ ...report, end_date: '2026-11-31' }).success).toBe(false);
  });
});
