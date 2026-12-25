import { isValidYmdDate } from '@/lib/validation/student';
import { addDays, formatDateToKoreanYmd, toKstDateFromYmd } from '@/utils/date';

export type BankTransaction = {
  transactedAt: Date;
  sameTimeOrder: number;
  amount: number;
  balanceAfter: number;
  bankType: string;
  rawContent: string;
};

export type ParsedBankSheet = {
  accountLastDigits: string | null;
  /** 빠짐없이 받은 기간. 조회기간이 하루뿐이고 당일에 받았다면 endDate가 startDate보다 앞선다. */
  startDate: Date;
  endDate: Date;
  transactions: BankTransaction[];
};

type DateRange = { startDate: Date; endDate: Date };

const REQUIRED_HEADERS = ['거래일시', '구분', '거래금액', '거래 후 잔액', '거래구분', '내용'] as const;
const DATE_TIME_REGEX = /^(\d{4})\.(\d{2})\.(\d{2}) ([01]\d|2[0-3]):([0-5]\d):([0-5]\d)$/;
const PERIOD_REGEX = /^(\d{4})\.(\d{2})\.(\d{2})\s*[-~]\s*(\d{4})\.(\d{2})\.(\d{2})$/;
const INT32_MAX = 2_147_483_647;

/**
 * 사용자에게 그대로 보여줄 수 있는 재정 처리 오류.
 */
export class FinanceError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409 | 422 = 422
  ) {
    super(message);
    this.name = 'FinanceError';
  }
}

/**
 * 셀 값을 앞뒤 공백이 없는 문자열로 변환한다.
 */
function toText(cell: unknown): string {
  return cell === null || cell === undefined ? '' : String(cell).trim();
}

/**
 * 연·월·일을 KST 자정 Date로 변환한다. 달력에 없는 날짜면 null을 반환한다.
 */
function toDate(year: string, month: string, day: string): Date | null {
  const ymd = `${year}-${month}-${day}`;
  return isValidYmdDate(ymd) ? toKstDateFromYmd(ymd) : null;
}

/**
 * `2026.01.02 13:04:05` 형식의 한국시간 문자열을 Date로 변환한다.
 */
function parseDateTime(text: string): Date | null {
  const matched = text.match(DATE_TIME_REGEX);
  const date = matched ? toDate(matched[1], matched[2], matched[3]) : null;

  if (!matched || !date) {
    return null;
  }

  return new Date(date.getTime() + (Number(matched[4]) * 3600 + Number(matched[5]) * 60 + Number(matched[6])) * 1000);
}

/**
 * `-50,000` 형식의 금액을 정수로 변환한다.
 */
function parseAmount(text: string): number | null {
  if (!/^-?(\d+|\d{1,3}(,\d{3})+)$/.test(text)) {
    return null;
  }

  const amount = Number(text.replace(/,/g, ''));
  return Math.abs(amount) <= INT32_MAX ? amount : null;
}

/**
 * 거래를 구분하는 키를 만든다. 내용은 은행 앱에서 고칠 수 있어 비교하지 않는다.
 */
export function getTransactionKey(transaction: Pick<BankTransaction, 'transactedAt' | 'amount' | 'balanceAfter'>) {
  return `${transaction.transactedAt.getTime()}|${transaction.amount}|${transaction.balanceAfter}`;
}

/**
 * 거래를 일시 순서로, 같은 시각이면 파일 순서로 정렬한다.
 */
export function sortTransactions<T extends Pick<BankTransaction, 'transactedAt' | 'sameTimeOrder'>>(rows: T[]): T[] {
  return [...rows].sort(
    (a, b) => a.transactedAt.getTime() - b.transactedAt.getTime() || a.sameTimeOrder - b.sameTimeOrder
  );
}

/**
 * 직전 잔액 + 거래금액 = 거래 후 잔액이 끝까지 이어지는지 확인하고, 처음 어긋난 거래를 반환한다.
 */
export function findBrokenBalance<T extends Pick<BankTransaction, 'amount' | 'balanceAfter'>>(sorted: T[]): T | null {
  return (
    sorted.find((row, index) => index > 0 && sorted[index - 1].balanceAfter + row.amount !== row.balanceAfter) ?? null
  );
}

/**
 * 카카오뱅크 거래내역 시트를 해석한다. 형식이 다르거나 검산이 맞지 않으면 FinanceError를 던진다.
 */
export function parseBankSheet(rows: unknown[][]): ParsedBankSheet {
  const headerIndex = rows.findIndex((row) => row.some((cell) => toText(cell) === '거래일시'));

  if (headerIndex < 0) {
    throw new FinanceError('카카오뱅크 거래내역 파일이 아닙니다. 제목 줄을 찾지 못했습니다.');
  }

  const header = rows[headerIndex].map(toText);
  const missingHeader = REQUIRED_HEADERS.find((name) => !header.includes(name));

  if (missingHeader) {
    throw new FinanceError(`거래내역 파일에 '${missingHeader}' 칸이 없습니다.`);
  }

  const infoCells = rows.slice(0, headerIndex).flat().map(toText);
  const period = infoCells.map((text) => text.match(PERIOD_REGEX)).find(Boolean);
  const requestedAt = infoCells.map(parseDateTime).find(Boolean);
  const periodStart = period ? toDate(period[1], period[2], period[3]) : null;
  const periodEnd = period ? toDate(period[4], period[5], period[6]) : null;

  if (!periodStart || !periodEnd || !requestedAt) {
    throw new FinanceError('거래내역 파일에서 조회기간이나 요청일시를 찾지 못했습니다.');
  }

  const accountIndex = infoCells.indexOf('계좌번호');
  const accountLastDigits = accountIndex < 0 ? null : (infoCells[accountIndex + 1]?.match(/\d{4}$/)?.[0] ?? null);
  const readCell = (row: unknown[], name: string) => toText(row[header.indexOf(name)]);

  const parsedRows = rows
    .slice(headerIndex + 1)
    .map((row, index) => ({ row, lineNumber: headerIndex + index + 2 }))
    .filter(({ row }) => row.some((cell) => toText(cell) !== ''))
    .map(({ row, lineNumber }) => {
      const transactedAt = parseDateTime(readCell(row, '거래일시'));
      const amount = parseAmount(readCell(row, '거래금액'));
      const balanceAfter = parseAmount(readCell(row, '거래 후 잔액'));
      const direction = readCell(row, '구분');

      if (!transactedAt || amount === null || balanceAfter === null) {
        throw new FinanceError(`엑셀 ${lineNumber}행의 날짜나 금액 형식이 올바르지 않습니다.`);
      }

      if ((direction !== '입금' && direction !== '출금') || amount === 0 || (direction === '입금') !== amount > 0) {
        throw new FinanceError(`엑셀 ${lineNumber}행의 입금·출금 구분과 금액이 맞지 않습니다.`);
      }

      return {
        transactedAt,
        amount,
        balanceAfter,
        bankType: readCell(row, '거래구분'),
        rawContent: readCell(row, '내용'),
      };
    });

  // 최근 거래부터 적힌 파일이면 오래된 순서로 뒤집는다.
  if (parsedRows.length > 1 && parsedRows[0].transactedAt > parsedRows[parsedRows.length - 1].transactedAt) {
    parsedRows.reverse();
  }

  const orderByTime = new Map<number, number>();
  const transactions = parsedRows.map((row) => {
    const time = row.transactedAt.getTime();
    const sameTimeOrder = orderByTime.get(time) ?? 0;
    orderByTime.set(time, sameTimeOrder + 1);
    return { ...row, sameTimeOrder };
  });

  const periodLimit = addDays(periodEnd, 1);
  if (transactions.some((row) => row.transactedAt < periodStart || row.transactedAt >= periodLimit)) {
    throw new FinanceError('조회기간을 벗어난 거래가 있습니다. 파일을 다시 받아 주세요.');
  }

  if (findBrokenBalance(sortTransactions(transactions))) {
    throw new FinanceError('파일 안의 잔액이 이어지지 않습니다. 파일을 고치지 말고 다시 받아 주세요.');
  }

  if (new Set(transactions.map(getTransactionKey)).size !== transactions.length) {
    throw new FinanceError('일시·금액·잔액이 모두 같은 거래가 있어 구분할 수 없습니다.');
  }

  // 요청한 날은 그 뒤에 거래가 더 생길 수 있어 전날까지만 다 받은 것으로 본다.
  const dayBeforeRequest = addDays(toKstDateFromYmd(formatDateToKoreanYmd(requestedAt)), -1);

  return {
    accountLastDigits,
    startDate: periodStart,
    endDate: periodEnd < dayBeforeRequest ? periodEnd : dayBeforeRequest,
    transactions,
  };
}

/**
 * 거래가 기간(시작일 0시 ~ 종료일 자정 직전)에 들어가는지 확인한다.
 */
export function isInPeriod(transactedAt: Date, period: DateRange): boolean {
  return transactedAt >= period.startDate && transactedAt < addDays(period.endDate, 1);
}

/**
 * 저장된 거래와 새 파일을 비교해 새로 저장할 거래와 원문만 바꿀 거래를 고른다.
 * 확정한 기간에 처음 보는 거래가 있거나 합친 잔액이 이어지지 않으면 FinanceError를 던진다.
 */
export function planUpload<T extends BankTransaction & { id: string }>(
  existing: T[],
  incoming: BankTransaction[],
  confirmedPeriods: DateRange[]
): {
  newTransactions: BankTransaction[];
  contentUpdates: Array<{ id: string; rawContent: string; bankType: string }>;
  duplicateCount: number;
} {
  const existingByKey = new Map(existing.map((row) => [getTransactionKey(row), row]));
  const isConfirmed = (row: BankTransaction) => confirmedPeriods.some((period) => isInPeriod(row.transactedAt, period));
  const newTransactions = incoming.filter((row) => !existingByKey.has(getTransactionKey(row)));
  const lockedTransaction = newTransactions.find(isConfirmed);

  if (lockedTransaction) {
    throw new FinanceError(
      `이미 확정한 기간(${formatDateToKoreanYmd(lockedTransaction.transactedAt)})에 처음 보는 거래가 있습니다. 그 보고서의 확정을 취소한 뒤 다시 올려 주세요.`,
      409
    );
  }

  const brokenTransaction = findBrokenBalance(sortTransactions([...existing, ...newTransactions]));
  if (brokenTransaction) {
    throw new FinanceError(
      `${formatDateToKoreanYmd(brokenTransaction.transactedAt)} 거래 앞에 빠진 거래가 있습니다. 지난번에 올린 기간과 이어지도록 조회기간을 넓혀 다시 받아 주세요.`
    );
  }

  const contentUpdates = incoming.flatMap((row) => {
    const saved = existingByKey.get(getTransactionKey(row));
    const isChanged = saved && (saved.rawContent !== row.rawContent || saved.bankType !== row.bankType);
    return isChanged && !isConfirmed(row) ? [{ id: saved.id, rawContent: row.rawContent, bankType: row.bankType }] : [];
  });

  return { newTransactions, contentUpdates, duplicateCount: incoming.length - newTransactions.length };
}

/**
 * 보고 기간 중 엑셀로 받지 않은 구간을 반환한다.
 */
export function findMissingRanges(period: DateRange, uploads: DateRange[]): DateRange[] {
  const missing: DateRange[] = [];
  let cursor = period.startDate;

  for (const upload of [...uploads].sort((a, b) => a.startDate.getTime() - b.startDate.getTime())) {
    if (cursor > period.endDate) {
      break;
    }

    if (upload.endDate < cursor || upload.endDate < upload.startDate) {
      continue;
    }

    if (upload.startDate > period.endDate) {
      break;
    }

    if (upload.startDate > cursor) {
      missing.push({ startDate: cursor, endDate: addDays(upload.startDate, -1) });
    }

    cursor = addDays(upload.endDate, 1);
  }

  if (cursor <= period.endDate) {
    missing.push({ startDate: cursor, endDate: period.endDate });
  }

  return missing;
}
