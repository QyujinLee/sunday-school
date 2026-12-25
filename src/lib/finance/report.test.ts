import { describe, expect, it } from 'vitest';

import {
  type FinanceEntryInput,
  type ReportTransaction,
  buildEventReport,
  buildFinanceReport,
  getConfirmBlockers,
  getPreviousBalance,
  isEventSettled,
} from '@/lib/finance/report';
import { toKstDateFromYmd } from '@/utils/date';

const EVENT = '2026 여름성경학교';
const period = (start: string, end: string) => ({ startDate: toKstDateFromYmd(start), endDate: toKstDateFromYmd(end) });
const entry = (amount: number, category: string, title: string, extra: Partial<FinanceEntryInput> = {}) => ({
  amount,
  category,
  title,
  place: null,
  eventName: null,
  donorName: null,
  ...extra,
});

/**
 * 잔액을 이어 가며 가짜 거래 목록을 만든다.
 */
function fakeTransactions(
  rows: Array<[ymd: string, rawContent: string, entries: FinanceEntryInput[], amount?: number]>
) {
  let balance = 0;

  return rows.map(([ymd, rawContent, entries, amount]): ReportTransaction => {
    const total = amount ?? entries.reduce((sum, item) => sum + item.amount, 0);
    balance += total;
    return { transactedAt: toKstDateFromYmd(ymd), rawContent, entries, amount: total, balanceAfter: balance };
  });
}

const TRANSACTIONS = fakeTransactions([
  ['2026-07-29', '가짜이름', [entry(50000, '이월금', '이전 통장 이월금')]],
  ['2026-08-03', '8/2 주정헌금', [entry(10000, '주정 헌금', '주정 헌금')]],
  [
    '2026-08-05',
    '가짜이름1',
    [entry(30000, '후원금', '여름성경학교 후원금', { eventName: EVENT, donorName: '가나다' })],
  ],
  ['2026-08-06', '가짜이름2', [entry(20000, '후원금', '여름성경학교 후원금', { eventName: EVENT, donorName: '익명' })]],
  [
    '2026-08-08',
    '펜션',
    [
      entry(-40000, '행사·선물', '펜션 숙박비용', { eventName: EVENT, place: '가짜펜션' }),
      entry(-5000, '간식·식비', '음료 구매비용'),
    ],
  ],
  ['2026-08-22', '', [entry(100, '기타 수입(이자·캐시백)', '예금이자')]],
  ['2026-09-01', '모름', [], -1000],
]);

describe('buildFinanceReport', () => {
  const report = buildFinanceReport(TRANSACTIONS, 0);

  it('이월금을 수입에서 빼고, 이월금 + 수입 - 지출이 통장 잔액과 같다', () => {
    expect(report).toMatchObject({ openingBalance: 50000, incomeTotal: 60100, expenseTotal: 46000 });
    expect(report.closingBalance).toBe(TRANSACTIONS.at(-1)!.balanceAfter);
  });

  it('같은 행사 후원금은 한 줄로 합치고 후원자 이름은 싣지 않는다', () => {
    expect(report.incomeGroups[0]).toEqual({
      name: '후원금',
      total: 50000,
      lines: [{ dateLabel: '8/5', title: '여름성경학교 후원금', amount: 50000 }],
    });
    expect(JSON.stringify(report)).not.toContain('가나다');
  });

  it('헌금 날짜는 통장 문구에 적힌 날을 쓰고, 기타 수입은 따로 묶는다', () => {
    expect(report.incomeGroups[1].lines[0].dateLabel).toBe('8/2');
    expect(report.otherIncomeGroup?.total).toBe(100);
  });

  it('나눈 거래는 줄마다 행사와 분류로 묶고, 분류하지 않은 거래는 맨 뒤에 둔다', () => {
    expect(report.expenseGroups.map((group) => [group.name, group.total])).toEqual([
      [EVENT, 40000],
      ['간식·식비', 5000],
      ['미분류', 1000],
    ]);
    expect(report.expenseGroups[0].lines[0].title).toBe('펜션 숙박비용(가짜펜션)');
  });

  it('통장 원문은 결과에 넣지 않는다', () => {
    expect(JSON.stringify(report)).not.toContain('가짜이름');
  });
});

describe('buildEventReport', () => {
  it('행사 줄만 모아 후원자 이름과 함께 결산한다', () => {
    const summary = buildEventReport(TRANSACTIONS, EVENT);

    expect(summary).toMatchObject({ incomeTotal: 50000, expenseTotal: 40000 });
    expect(summary.incomeLines.map((line) => line.title)).toEqual([
      '여름성경학교 후원금 - 가나다',
      '여름성경학교 후원금 - 익명',
    ]);
  });
});

describe('getPreviousBalance', () => {
  it('앞 보고서의 마지막 잔액과 이어진다', () => {
    expect(getPreviousBalance(TRANSACTIONS, toKstDateFromYmd('2026-07-29'))).toBe(0);
    expect(getPreviousBalance(TRANSACTIONS, toKstDateFromYmd('2026-08-07'))).toBe(TRANSACTIONS[3].balanceAfter);
    expect(getPreviousBalance(TRANSACTIONS, toKstDateFromYmd('2026-10-01'))).toBe(TRANSACTIONS.at(-1)!.balanceAfter);
    expect(getPreviousBalance([], toKstDateFromYmd('2026-10-01'))).toBe(0);
  });
});

describe('getConfirmBlockers', () => {
  const ready = {
    report: period('2026-10-01', '2026-12-31'),
    otherReports: [period('2026-07-29', '2026-09-30')],
    uploads: [period('2026-08-01', '2026-12-31')],
    unclassifiedCount: 0,
    now: toKstDateFromYmd('2027-01-01'),
  };

  it('모든 조건을 채우면 막지 않는다', () => {
    expect(getConfirmBlockers(ready)).toEqual([]);
  });

  it.each([
    ['미분류 거래', { unclassifiedCount: 2 }, '2건'],
    ['끝나지 않은 기간', { now: new Date('2026-12-31T23:59:59+09:00') }, '아직 끝나지'],
    ['올리지 않은 기간', { uploads: [period('2026-10-01', '2026-12-26')] }, '2026-12-27 ~ 2026-12-31'],
    ['앞 보고서와의 빈틈', { otherReports: [period('2026-07-29', '2026-09-29')] }, '앞 보고서'],
    ['다음 보고서와의 빈틈', { otherReports: [period('2027-01-02', '2027-03-31')] }, '다음 보고서'],
  ])('%s이면 막는다', (_label, change, message) => {
    const blockers = getConfirmBlockers({ ...ready, ...change });

    expect(blockers).toHaveLength(1);
    expect(blockers[0]).toContain(message);
  });
});

describe('isEventSettled', () => {
  it('행사 거래가 모두 확정된 기간에 있을 때만 참이다', () => {
    const dates = [toKstDateFromYmd('2026-07-30'), new Date('2026-09-30T23:59:59+09:00')];

    expect(isEventSettled(dates, [period('2026-07-29', '2026-09-30')])).toBe(true);
    expect(isEventSettled([...dates, toKstDateFromYmd('2026-10-01')], [period('2026-07-29', '2026-09-30')])).toBe(
      false
    );
    expect(isEventSettled([], [])).toBe(false);
  });
});
