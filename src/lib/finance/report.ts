import {
  CARRYOVER_CATEGORY,
  DONATION_CATEGORY,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  OTHER_INCOME_CATEGORY,
  getEventNameByCategory,
} from '@/lib/finance/categories';
import { findMissingRanges } from '@/lib/finance/transactions';
import { addDays, formatDateToKoreanYmd, getKoreanDateParts } from '@/utils/date';

export type FinanceEntryInput = {
  amount: number;
  category: string;
  title: string;
  place: string | null;
  donorName: string | null;
};

export type ReportTransaction = {
  transactedAt: Date;
  amount: number;
  balanceAfter: number;
  rawContent: string;
  entries: FinanceEntryInput[];
};

export type ReportLine = {
  dateLabel: string;
  title: string;
  /** 화면 표시용 금액. 지출도 양수다. 환불처럼 방향이 반대인 줄만 음수가 된다. */
  amount: number;
};

export type ReportGroup = {
  name: string;
  total: number;
  lines: ReportLine[];
};

export type FinanceReportSummary = {
  openingBalance: number;
  incomeTotal: number;
  expenseTotal: number;
  closingBalance: number;
  incomeGroups: ReportGroup[];
  otherIncomeGroup: ReportGroup | null;
  expenseGroups: ReportGroup[];
};

const UNCLASSIFIED_GROUP = '미분류';

/**
 * 문구 뒤에 장소를 괄호로 붙인다.
 */
export function formatEntryTitle(title: string, place: string | null): string {
  return place ? `${title}(${place})` : title;
}

/**
 * 보고서에 표시할 월/일을 만든다. 헌금은 늦게 입금되므로 통장 문구 앞에 적힌 날짜를 우선한다.
 */
export function getEntryDateLabel(
  transaction: Pick<ReportTransaction, 'transactedAt' | 'rawContent'>,
  category: string
) {
  const written = category.includes('헌금') ? transaction.rawContent.match(/^(\d{1,2})\/(\d{1,2})(?!\d)/) : null;

  if (
    written &&
    Number(written[1]) >= 1 &&
    Number(written[1]) <= 12 &&
    Number(written[2]) >= 1 &&
    Number(written[2]) <= 31
  ) {
    return `${Number(written[1])}/${Number(written[2])}`;
  }

  const { month, day } = getKoreanDateParts(transaction.transactedAt);
  return `${month}/${day}`;
}

/**
 * 묶음 이름별로 줄을 모은다. 이름이 처음 나온 순서를 유지한다.
 */
function pushLine(groups: Map<string, ReportGroup>, name: string, line: ReportLine) {
  const group = groups.get(name) ?? { name, total: 0, lines: [] };
  group.total += line.amount;
  group.lines.push(line);
  groups.set(name, group);
}

/**
 * 정해진 분류 순서로 묶음을 정렬한다. 목록에 없는 묶음(미분류)은 뒤에 둔다.
 */
function sortGroups(groups: Map<string, ReportGroup>, order: readonly string[]): ReportGroup[] {
  const getOrder = (name: string) => (order.includes(name) ? order.indexOf(name) : order.length);
  return [...groups.values()].sort((a, b) => getOrder(a.name) - getOrder(b.name));
}

/**
 * 기간 안의 거래(시간순)로 보고서를 계산한다. previousBalance는 기간 직전 잔액이다.
 */
export function buildFinanceReport(transactions: ReportTransaction[], previousBalance: number): FinanceReportSummary {
  const income = new Map<string, ReportGroup>();
  const events = new Map<string, ReportGroup>();
  const expense = new Map<string, ReportGroup>();
  const mergedIncomeLines = new Map<string, ReportLine>();
  let openingBalance = previousBalance;
  let incomeTotal = 0;
  let expenseTotal = 0;

  for (const transaction of transactions) {
    const isIncome = transaction.amount > 0;

    if (transaction.entries.length === 0) {
      const amount = Math.abs(transaction.amount);
      pushLine(isIncome ? income : expense, UNCLASSIFIED_GROUP, {
        dateLabel: getEntryDateLabel(transaction, ''),
        title: '분류하지 않은 거래',
        amount,
      });
      if (isIncome) incomeTotal += amount;
      else expenseTotal += amount;
      continue;
    }

    for (const entry of transaction.entries) {
      if (entry.category === CARRYOVER_CATEGORY) {
        openingBalance += entry.amount;
        continue;
      }

      const amount = isIncome ? entry.amount : -entry.amount;
      const line = {
        dateLabel: getEntryDateLabel(transaction, entry.category),
        title: formatEntryTitle(entry.title, entry.place),
        amount,
      };

      if (!isIncome) {
        expenseTotal += amount;
        const eventName = getEventNameByCategory(entry.category, transaction.transactedAt);
        pushLine(eventName ? events : expense, eventName || entry.category, line);
        continue;
      }

      incomeTotal += amount;

      // 문구가 같은 후원금은 한 줄로 합친다. 누가 냈는지는 보고서에 싣지 않는다.
      const mergeKey = entry.category === DONATION_CATEGORY ? line.title : null;
      const mergedLine = mergeKey ? mergedIncomeLines.get(mergeKey) : undefined;

      if (mergedLine) {
        mergedLine.amount += amount;
        income.get(entry.category)!.total += amount;
        continue;
      }

      pushLine(income, entry.category, line);
      if (mergeKey) mergedIncomeLines.set(mergeKey, line);
    }
  }

  const otherIncomeGroup = income.get(OTHER_INCOME_CATEGORY) ?? null;
  income.delete(OTHER_INCOME_CATEGORY);

  return {
    openingBalance,
    incomeTotal,
    expenseTotal,
    closingBalance: openingBalance + incomeTotal - expenseTotal,
    incomeGroups: sortGroups(income, INCOME_CATEGORIES),
    otherIncomeGroup,
    expenseGroups: [...events.values(), ...sortGroups(expense, EXPENSE_CATEGORIES)],
  };
}

/**
 * 기간 직전의 통장 잔액을 구한다. 앞 거래가 없으면 기간 첫 거래의 거래 전 잔액을 쓴다.
 */
export function getPreviousBalance(
  sortedTransactions: Array<Pick<ReportTransaction, 'transactedAt' | 'amount' | 'balanceAfter'>>,
  startDate: Date
): number {
  const nextIndex = sortedTransactions.findIndex((row) => row.transactedAt >= startDate);

  if (nextIndex < 0) {
    return sortedTransactions.at(-1)?.balanceAfter ?? 0;
  }

  return sortedTransactions[nextIndex].balanceAfter - sortedTransactions[nextIndex].amount;
}

type ReportPeriod = { startDate: Date; endDate: Date };

type ConfirmCheckInput = {
  report: ReportPeriod;
  otherReports: ReportPeriod[];
  uploads: ReportPeriod[];
  unclassifiedCount: number;
  now: Date;
};

/**
 * 보고서를 확정할 수 없는 이유를 모두 모은다. 비어 있으면 확정할 수 있다.
 */
export function getConfirmBlockers({
  report,
  otherReports,
  uploads,
  unclassifiedCount,
  now,
}: ConfirmCheckInput): string[] {
  const blockers: string[] = [];
  const previousEnd = otherReports
    .filter((other) => other.endDate < report.startDate)
    .reduce((latest, other) => Math.max(latest, other.endDate.getTime()), -Infinity);
  const nextStart = otherReports
    .filter((other) => other.startDate > report.endDate)
    .reduce((earliest, other) => Math.min(earliest, other.startDate.getTime()), Infinity);

  if (unclassifiedCount > 0) {
    blockers.push(`분류하지 않은 거래가 ${unclassifiedCount}건 있습니다.`);
  }

  if (now < addDays(report.endDate, 1)) {
    blockers.push('보고 기간이 아직 끝나지 않았습니다.');
  }

  for (const range of findMissingRanges(report, uploads)) {
    const [start, end] = [formatDateToKoreanYmd(range.startDate), formatDateToKoreanYmd(range.endDate)];
    blockers.push(`${start === end ? start : `${start} ~ ${end}`} 거래내역을 아직 올리지 않았습니다.`);
  }

  if (Number.isFinite(previousEnd) && addDays(new Date(previousEnd), 1).getTime() !== report.startDate.getTime()) {
    blockers.push(`앞 보고서가 ${formatDateToKoreanYmd(new Date(previousEnd))}에 끝나 기간이 이어지지 않습니다.`);
  }

  if (Number.isFinite(nextStart) && addDays(report.endDate, 1).getTime() !== nextStart) {
    blockers.push(`다음 보고서가 ${formatDateToKoreanYmd(new Date(nextStart))}에 시작해 기간이 이어지지 않습니다.`);
  }

  return blockers;
}
