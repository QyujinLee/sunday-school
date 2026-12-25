import type { FinanceEntry, FinanceReport, FinanceTransaction, Prisma } from '@prisma/client';

import { CARRYOVER_CATEGORY, type FinanceCategory } from '@/lib/finance/categories';
import {
  buildEventReport,
  buildFinanceReport,
  getConfirmBlockers,
  getPreviousBalance,
  isEventSettled,
} from '@/lib/finance/report';
import {
  type FinanceHistory,
  type FinanceSuggestion,
  getAutoEntry,
  getHistoryKey,
  suggestEntry,
} from '@/lib/finance/suggest';
import { FinanceError, type ParsedBankSheet, isInPeriod, planUpload } from '@/lib/finance/transactions';
import { prisma } from '@/lib/prisma';
import { type FinanceEntryPayload, type FinanceReportPayload, getEntriesError } from '@/lib/validation/finance';
import {
  addDays,
  formatDateToKoreanYmd,
  getKoreanQuarter,
  getKoreanYear,
  getQuarterEndDateKst,
  toKstDateFromYmd,
} from '@/utils/date';

type Db = Prisma.TransactionClient;
type TransactionWithEntries = FinanceTransaction & { entries: FinanceEntry[] };

const FINANCE_LOCK_KEY = 20261226;
const TRANSACTION_ORDER = [
  { transactedAt: 'asc' },
  { sameTimeOrder: 'asc' },
] satisfies Prisma.FinanceTransactionOrderByWithRelationInput[];
const WITH_ENTRIES = { entries: { orderBy: { position: 'asc' } } } satisfies Prisma.FinanceTransactionInclude;

/**
 * 재정 쓰기 작업을 한 번에 하나씩만 실행한다.
 * 확정하는 사이에 다른 관리자가 거래를 추가하거나 분류를 바꿔 확정 내용이 달라지는 것을 막는다.
 */
function withFinanceLock<T>(work: (db: Db) => Promise<T>): Promise<T> {
  return prisma.$transaction(
    async (db) => {
      await db.$executeRaw`SELECT pg_advisory_xact_lock(${FINANCE_LOCK_KEY})`;
      return work(db);
    },
    { maxWait: 10_000, timeout: 20_000 }
  );
}

/**
 * 기간에 들어가는 거래만 찾는 Prisma 조건을 만든다.
 */
function inPeriodWhere(period: Pick<FinanceReport, 'startDate' | 'endDate'>) {
  return { transactedAt: { gte: period.startDate, lt: addDays(period.endDate, 1) } };
}

/**
 * 통장의 첫 거래이면서 거래 전 잔액이 0원인 입금(이월금 후보)의 id를 반환한다.
 */
async function findFirstDepositId(db: Db): Promise<string | null> {
  const first = await db.financeTransaction.findFirst({ orderBy: TRANSACTION_ORDER });
  return first && first.amount > 0 && first.amount === first.balanceAfter ? first.id : null;
}

/**
 * 아직 분류하지 않은 거래 중 물어볼 필요가 없는 것을 자동으로 분류하고 건수를 반환한다.
 */
async function saveAutoEntries(db: Db, confirmedReports: FinanceReport[]): Promise<number> {
  const unclassified = await db.financeTransaction.findMany({ where: { entries: { none: {} } } });
  const firstDepositId = await findFirstDepositId(db);
  const data = unclassified.flatMap((row) => {
    const entry = getAutoEntry(row);
    const isLocked =
      row.id === firstDepositId || confirmedReports.some((report) => isInPeriod(row.transactedAt, report));
    return entry && !isLocked
      ? [{ ...entry, transactionId: row.id, amount: row.amount, updatedByName: '자동 분류' }]
      : [];
  });

  await db.financeEntry.createMany({ data });
  return data.length;
}

/**
 * 거래내역 파일을 저장된 거래와 비교한다. dryRun이면 결과만 계산하고 저장하지 않는다.
 */
export async function uploadBankSheet(sheet: ParsedBankSheet, options: { dryRun: boolean; teacherName: string }) {
  return withFinanceLock(async (db) => {
    const existing = await db.financeTransaction.findMany({ orderBy: TRANSACTION_ORDER });
    const confirmedReports = await db.financeReport.findMany({ where: { confirmedAt: { not: null } } });
    const plan = planUpload(existing, sheet.transactions, confirmedReports);
    let autoCount = 0;

    if (!options.dryRun) {
      await db.financeTransaction.createMany({ data: plan.newTransactions });

      for (const { id, ...data } of plan.contentUpdates) {
        await db.financeTransaction.update({ where: { id }, data });
      }

      await db.financeUpload.create({
        data: { startDate: sheet.startDate, endDate: sheet.endDate, uploadedByName: options.teacherName },
      });
      autoCount = await saveAutoEntries(db, confirmedReports);
    }

    return {
      start_date: formatDateToKoreanYmd(sheet.startDate),
      end_date: formatDateToKoreanYmd(sheet.endDate),
      account_last_digits: sheet.accountLastDigits,
      new_count: plan.newTransactions.length,
      duplicate_count: plan.duplicateCount,
      updated_count: plan.contentUpdates.length,
      auto_count: autoCount,
    };
  });
}

/**
 * 고른 거래들의 보고서 줄을 새 내용으로 바꾼다. 하나라도 문제가 있으면 아무것도 저장하지 않는다.
 */
export async function saveEntries(
  items: Array<{ transaction_id: string; entries: FinanceEntryPayload[] }>,
  teacherName: string
) {
  await withFinanceLock(async (db) => {
    const ids = items.map((item) => item.transaction_id);
    const transactions = await db.financeTransaction.findMany({ where: { id: { in: ids } } });
    const transactionById = new Map(transactions.map((row) => [row.id, row]));
    const confirmedReports = await db.financeReport.findMany({ where: { confirmedAt: { not: null } } });
    const firstDepositId = await findFirstDepositId(db);

    for (const item of items) {
      const transaction = transactionById.get(item.transaction_id);

      if (!transaction) {
        throw new FinanceError('거래를 찾을 수 없습니다. 화면을 새로고침해 주세요.', 404);
      }

      if (confirmedReports.some((report) => isInPeriod(transaction.transactedAt, report))) {
        throw new FinanceError('이미 확정한 보고서의 거래는 고칠 수 없습니다. 확정을 먼저 취소해 주세요.', 409);
      }

      const message = getEntriesError(transaction.amount, transaction.id === firstDepositId, item.entries);

      if (message) {
        throw new FinanceError(message, 400);
      }
    }

    await db.financeEntry.deleteMany({ where: { transactionId: { in: ids } } });
    await db.financeEntry.createMany({
      data: items.flatMap((item) =>
        item.entries.map((entry, position) => ({
          transactionId: item.transaction_id,
          position,
          amount: entry.amount,
          category: entry.category,
          title: entry.title,
          place: entry.place,
          eventName: entry.event_name,
          donorName: entry.donor_name,
          updatedByName: teacherName,
        }))
      ),
    });
  });
}

/**
 * 보고서 기간이 다른 보고서와 겹치지 않는지 확인하고 저장할 값으로 바꾼다.
 */
async function toReportData(db: Db, payload: FinanceReportPayload, reportId?: string) {
  const startDate = toKstDateFromYmd(payload.start_date);
  const endDate = toKstDateFromYmd(payload.end_date);
  const overlapping = await db.financeReport.findFirst({
    where: { startDate: { lte: endDate }, endDate: { gte: startDate }, id: reportId ? { not: reportId } : undefined },
  });

  if (overlapping) {
    throw new FinanceError(`'${overlapping.title}'와 기간이 겹칩니다.`, 409);
  }

  return { title: payload.title, startDate, endDate };
}

/**
 * 작성 중인 보고서를 만들고 id를 반환한다.
 */
export async function createReport(payload: FinanceReportPayload): Promise<string> {
  return withFinanceLock(async (db) => {
    const report = await db.financeReport.create({ data: await toReportData(db, payload) });
    return report.id;
  });
}

/**
 * 잠금 안에서 보고서를 다시 읽는다.
 */
async function getReportOrThrow(db: Db, reportId: string): Promise<FinanceReport> {
  const report = await db.financeReport.findUnique({ where: { id: reportId } });

  if (!report) {
    throw new FinanceError('보고서를 찾을 수 없습니다.', 404);
  }

  return report;
}

/**
 * 작성 중인 보고서의 제목과 기간을 고친다.
 */
export async function updateReport(reportId: string, payload: FinanceReportPayload) {
  await withFinanceLock(async (db) => {
    const report = await getReportOrThrow(db, reportId);

    if (report.confirmedAt) {
      throw new FinanceError('확정한 보고서는 고칠 수 없습니다. 확정을 먼저 취소해 주세요.', 409);
    }

    await db.financeReport.update({ where: { id: reportId }, data: await toReportData(db, payload, reportId) });
  });
}

/**
 * 보고서를 확정할 수 없는 이유를 DB 상태로 확인한다.
 */
async function findConfirmBlockers(db: Db, report: FinanceReport): Promise<string[]> {
  const otherReports = await db.financeReport.findMany({ where: { id: { not: report.id } } });
  const uploads = await db.financeUpload.findMany();
  const unclassifiedCount = await db.financeTransaction.count({
    where: { ...inPeriodWhere(report), entries: { none: {} } },
  });

  return getConfirmBlockers({ report, otherReports, uploads, unclassifiedCount, now: new Date() });
}

/**
 * 보고서를 확정한다. 이 기간의 거래는 확정을 취소할 때까지 바꿀 수 없다.
 */
export async function confirmReport(reportId: string, teacherName: string) {
  await withFinanceLock(async (db) => {
    const report = await getReportOrThrow(db, reportId);

    if (report.confirmedAt) {
      throw new FinanceError('이미 확정한 보고서입니다.', 409);
    }

    const [blocker] = await findConfirmBlockers(db, report);

    if (blocker) {
      throw new FinanceError(blocker, 409);
    }

    await db.financeReport.update({
      where: { id: reportId },
      data: { confirmedAt: new Date(), confirmedByName: teacherName, confirmCount: { increment: 1 } },
    });
  });
}

/**
 * 확정을 취소한다. 다시 확정할 때까지 일반 교사에게 보이지 않는다.
 */
export async function cancelReportConfirm(reportId: string) {
  await withFinanceLock(async (db) => {
    await getReportOrThrow(db, reportId);
    await db.financeReport.update({
      where: { id: reportId },
      data: { confirmedAt: null, confirmedByName: null },
    });
  });
}

/**
 * 재정보고 목록을 조회한다. 일반 교사에게는 확정된 보고서와 모두 확정된 행사만 돌려준다.
 */
export async function getFinanceOverview(isAdmin: boolean) {
  const reports = await prisma.financeReport.findMany({
    where: isAdmin ? undefined : { confirmedAt: { not: null } },
    orderBy: { startDate: 'desc' },
  });
  const eventEntries = await prisma.financeEntry.findMany({
    where: { eventName: { not: null } },
    select: { eventName: true, transaction: { select: { transactedAt: true } } },
    orderBy: { transaction: { transactedAt: 'desc' } },
  });
  const confirmedReports = reports.filter((report) => report.confirmedAt);
  const datesByEvent = new Map<string, Date[]>();

  for (const { eventName, transaction } of eventEntries) {
    datesByEvent.set(eventName!, [...(datesByEvent.get(eventName!) ?? []), transaction.transactedAt]);
  }

  return {
    reports: reports.map((report) => ({
      id: report.id,
      title: report.title,
      startDate: report.startDate,
      endDate: report.endDate,
      confirmedAt: report.confirmedAt,
      isRevised: report.confirmCount > 1,
    })),
    eventNames: [...datesByEvent]
      .filter(([, dates]) => isAdmin || isEventSettled(dates, confirmedReports))
      .map(([eventName]) => eventName),
  };
}

/**
 * 관리자 화면에만 필요한 정보(미분류 건수, 마지막으로 받은 날, 새 보고서 기본값)를 조회한다.
 */
export async function getFinanceAdminOverview() {
  const [unclassified, latestUpload, latestReport, firstTransaction] = await Promise.all([
    prisma.financeTransaction.findMany({ where: { entries: { none: {} } }, select: { transactedAt: true } }),
    prisma.financeUpload.findFirst({ orderBy: { endDate: 'desc' } }),
    prisma.financeReport.findFirst({ orderBy: { endDate: 'desc' } }),
    prisma.financeTransaction.findFirst({ orderBy: TRANSACTION_ORDER }),
  ]);
  const startDate = latestReport
    ? addDays(latestReport.endDate, 1)
    : toKstDateFromYmd(formatDateToKoreanYmd(firstTransaction?.transactedAt ?? new Date()));

  return {
    unclassifiedDates: unclassified.map((row) => row.transactedAt),
    uploadedUntil: latestUpload ? formatDateToKoreanYmd(latestUpload.endDate) : null,
    nextReport: {
      title: `${getKoreanYear(startDate)}년 ${getKoreanQuarter(startDate)}분기 주일학교 재정보고`,
      start_date: formatDateToKoreanYmd(startDate),
      end_date: formatDateToKoreanYmd(getQuarterEndDateKst(startDate)),
    },
  };
}

export type EditorEntry = {
  amount: number;
  category: string;
  title: string;
  place: string;
  eventName: string;
  donorName: string;
};

export type EditorTransaction = {
  id: string;
  /** 한국시간 기준 yyyy-mm-dd */
  date: string;
  amount: number;
  bankType: string;
  rawContent: string;
  isFirstDeposit: boolean;
  entries: EditorEntry[];
  updatedByName: string | null;
  suggestion: FinanceSuggestion;
};

/**
 * 지난 분류를 모아 추천에 쓸 기록을 만든다. 여러 줄로 나눈 거래는 다시 쓰기 어려워 뺀다.
 */
function buildHistory(transactions: TransactionWithEntries[]): FinanceHistory {
  const history: FinanceHistory = new Map();

  for (const transaction of transactions) {
    const [entry, ...rest] = transaction.entries;

    if (entry && rest.length === 0 && entry.category !== CARRYOVER_CATEGORY) {
      history.set(getHistoryKey(transaction), {
        category: entry.category as FinanceCategory,
        title: entry.title,
        place: entry.place ?? '',
        eventName: entry.eventName ?? '',
      });
    }
  }

  return history;
}

/**
 * 관리자용 분류 화면에 필요한 보고서, 거래, 추천 문구, 확정을 막는 이유를 조회한다.
 */
export async function getReportEditor(reportId: string) {
  const report = await prisma.financeReport.findUnique({ where: { id: reportId } });

  if (!report) {
    return null;
  }

  const [allTransactions, firstDepositId, blockers] = await Promise.all([
    prisma.financeTransaction.findMany({ orderBy: TRANSACTION_ORDER, include: WITH_ENTRIES }),
    findFirstDepositId(prisma),
    report.confirmedAt ? [] : findConfirmBlockers(prisma, report),
  ]);
  const history = buildHistory(allTransactions);
  const allEntries = allTransactions.flatMap((row) => row.entries);
  const unique = (values: Array<string | null>) => [...new Set(values.filter((value) => value !== null))].reverse();

  return {
    report: {
      id: report.id,
      title: report.title,
      start_date: formatDateToKoreanYmd(report.startDate),
      end_date: formatDateToKoreanYmd(report.endDate),
      confirmedByName: report.confirmedByName,
      confirmedDate: report.confirmedAt ? formatDateToKoreanYmd(report.confirmedAt) : null,
      isRevised: report.confirmCount > 1,
    },
    blockers,
    pastValues: {
      titles: unique(allEntries.map((entry) => entry.title)),
      places: unique(allEntries.map((entry) => entry.place)),
      eventNames: unique(allEntries.map((entry) => entry.eventName)),
    },
    transactions: allTransactions
      .filter((row) => isInPeriod(row.transactedAt, report))
      .map(
        (row): EditorTransaction => ({
          id: row.id,
          date: formatDateToKoreanYmd(row.transactedAt),
          amount: row.amount,
          bankType: row.bankType,
          rawContent: row.rawContent,
          isFirstDeposit: row.id === firstDepositId,
          entries: row.entries.map((entry) => ({
            amount: entry.amount,
            category: entry.category,
            title: entry.title,
            place: entry.place ?? '',
            eventName: entry.eventName ?? '',
            donorName: entry.donorName ?? '',
          })),
          updatedByName: row.entries[0]?.updatedByName ?? null,
          suggestion: suggestEntry(row, history, row.id === firstDepositId),
        })
      ),
  };
}

/**
 * 인쇄용 보고서를 계산한다. 일반 교사에게는 확정된 보고서만 돌려준다.
 */
export async function getPrintableReport(reportId: string, isAdmin: boolean) {
  const report = await prisma.financeReport.findUnique({ where: { id: reportId } });

  if (!report || (!isAdmin && !report.confirmedAt)) {
    return null;
  }

  const transactions = await prisma.financeTransaction.findMany({
    where: { transactedAt: { lt: addDays(report.endDate, 1) } },
    orderBy: TRANSACTION_ORDER,
    include: WITH_ENTRIES,
  });

  return {
    title: report.title,
    startDate: report.startDate,
    endDate: report.endDate,
    confirmedAt: report.confirmedAt,
    isRevised: report.confirmCount > 1,
    summary: buildFinanceReport(
      transactions.filter((row) => isInPeriod(row.transactedAt, report)),
      getPreviousBalance(transactions, report.startDate)
    ),
  };
}

/**
 * 행사 결산을 계산한다. 일반 교사에게는 행사 거래가 모두 확정된 뒤에만 돌려준다.
 */
export async function getPrintableEventReport(eventName: string, isAdmin: boolean) {
  const transactions = await prisma.financeTransaction.findMany({
    where: { entries: { some: { eventName } } },
    orderBy: TRANSACTION_ORDER,
    include: WITH_ENTRIES,
  });
  const confirmedReports = await prisma.financeReport.findMany({ where: { confirmedAt: { not: null } } });
  const isSettled = isEventSettled(
    transactions.map((row) => row.transactedAt),
    confirmedReports
  );

  if (transactions.length === 0 || (!isAdmin && !isSettled)) {
    return null;
  }

  return { eventName, isSettled, summary: buildEventReport(transactions, eventName) };
}
