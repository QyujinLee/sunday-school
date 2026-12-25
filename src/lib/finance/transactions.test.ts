import { describe, expect, it } from 'vitest';

import {
  type BankTransaction,
  FinanceError,
  findMissingRanges,
  parseBankSheet,
  planUpload,
} from '@/lib/finance/transactions';
import { formatDateToKoreanYmd, toKstDateFromYmd } from '@/utils/date';

type FakeRow = [dateTime: string, amount: number, content?: string];

/**
 * 첫 거래부터 잔액을 계산해 카카오뱅크 모양의 가짜 시트를 만든다.
 */
function fakeSheet(period: string, requestedAt: string, rows: FakeRow[], openingBalance = 0): unknown[][] {
  let balance = openingBalance;
  const format = (value: number) => value.toLocaleString('en-US');

  return [
    [null, '카카오뱅크 거래내역'],
    [null, '성명', '가짜이름', null, '조회기간', period],
    [null, '계좌번호', '****-**-***1234', null, '요청일시', requestedAt],
    [null, '거래일시', '구분', '거래금액', '거래 후 잔액', '거래구분', '내용', '메모'],
    ...rows.map(([dateTime, amount, content = '가짜 내용']) => {
      balance += amount;
      return [null, dateTime, amount > 0 ? '입금' : '출금', format(amount), format(balance), '일반이체', content, null];
    }),
  ];
}

const withId = (rows: BankTransaction[]) => rows.map((row, index) => ({ ...row, id: `saved-${index}` }));
const period = (start: string, end: string) => ({ startDate: toKstDateFromYmd(start), endDate: toKstDateFromYmd(end) });

const AUG_TO_NOV: FakeRow[] = [
  ['2026.08.02 10:00:00', 100000],
  ['2026.08.09 10:00:00', -30000],
  ['2026.09.30 23:59:59', 5000],
  ['2026.10.04 00:00:00', 7000],
  ['2026.11.29 10:00:00', -2000],
];
const DEC_BEFORE_UPLOAD: FakeRow[] = [
  ['2026.12.06 10:00:00', 3000],
  ['2026.12.27 09:00:00', -1000],
];
const DEC_AFTER_UPLOAD: FakeRow[] = [
  ['2026.12.27 21:00:00', 4000],
  ['2026.12.31 23:00:00', -500],
];
const OCT_TO_NOV = AUG_TO_NOV.slice(3);

describe('parseBankSheet', () => {
  it('한국시간으로 해석하고 같은 시각의 거래는 파일 순서를 남긴다', () => {
    const parsed = parseBankSheet(
      fakeSheet('2026.08.01 - 2026.08.31', '2026.09.01 09:00:00', [
        ['2026.08.02 13:04:05', 100000],
        ['2026.08.02 13:04:05', -30000],
      ])
    );

    expect(parsed.accountLastDigits).toBe('1234');
    expect(parsed.transactions[0].transactedAt.toISOString()).toBe('2026-08-02T04:04:05.000Z');
    expect(parsed.transactions.map((row) => [row.sameTimeOrder, row.amount, row.balanceAfter])).toEqual([
      [0, 100000, 100000],
      [1, -30000, 70000],
    ]);
  });

  it('조회 종료일에 받은 파일은 전날까지만 받은 것으로 본다', () => {
    const sameDay = parseBankSheet(fakeSheet('2026.10.01 - 2026.12.31', '2026.12.27 10:00:00', []));
    const nextDay = parseBankSheet(fakeSheet('2026.10.01 - 2026.12.31', '2027.01.01 00:00:01', []));

    expect(formatDateToKoreanYmd(sameDay.endDate)).toBe('2026-12-26');
    expect(formatDateToKoreanYmd(nextDay.endDate)).toBe('2026-12-31');
  });

  it('최근 거래부터 적힌 파일도 오래된 순서로 읽는다', () => {
    const sheet = fakeSheet('2026.08.01 - 2026.11.30', '2026.12.01 09:00:00', AUG_TO_NOV);
    const reversed = [...sheet.slice(0, 4), ...sheet.slice(4).reverse()];

    expect(parseBankSheet(reversed).transactions).toEqual(parseBankSheet(sheet).transactions);
  });

  it.each([
    ['제목 줄이 없음', (sheet: unknown[][]) => sheet.splice(3, 1)],
    ['날짜 형식 오류', (sheet: unknown[][]) => (sheet[4][1] = '2026-08-02')],
    ['달력에 없는 날짜', (sheet: unknown[][]) => (sheet[4][1] = '2026.02.30 10:00:00')],
    ['금액 형식 오류', (sheet: unknown[][]) => (sheet[4][3] = '1,00')],
    ['구분과 부호 불일치', (sheet: unknown[][]) => (sheet[4][2] = '출금')],
    ['중간 거래 누락', (sheet: unknown[][]) => sheet.splice(5, 1)],
    ['조회기간 밖의 거래', (sheet: unknown[][]) => (sheet[1][5] = '2026.08.05 - 2026.11.30')],
    ['요청일시 없음', (sheet: unknown[][]) => (sheet[2][5] = null)],
  ])('%s이면 거부한다', (_label, breakSheet) => {
    const sheet = fakeSheet('2026.08.01 - 2026.11.30', '2026.12.01 09:00:00', AUG_TO_NOV);
    breakSheet(sheet);

    expect(() => parseBankSheet(sheet)).toThrow(FinanceError);
  });
});

describe('planUpload', () => {
  const thirdQuarter = [period('2026-08-01', '2026-09-30')];
  const saved = withId(
    parseBankSheet(fakeSheet('2026.08.01 - 2026.09.30', '2026.10.01 09:00:00', AUG_TO_NOV.slice(0, 3))).transactions
  );
  const augToNov = parseBankSheet(fakeSheet('2026.08.01 - 2026.11.30', '2026.12.01 09:00:00', AUG_TO_NOV));

  it('3분기 확정 뒤 8~11월 파일을 올리면 10~11월만 추가한다', () => {
    const plan = planUpload(saved, augToNov.transactions, thirdQuarter);

    expect(plan.duplicateCount).toBe(3);
    expect(plan.newTransactions.map((row) => formatDateToKoreanYmd(row.transactedAt))).toEqual([
      '2026-10-04',
      '2026-11-29',
    ]);
  });

  it('확정한 기간에 처음 보는 거래가 있으면 막는다', () => {
    expect(() => planUpload(saved.slice(0, 2), augToNov.transactions, thirdQuarter)).toThrow('확정을 취소');
  });

  it('기존 거래와 이어지지 않으면 막는다', () => {
    const december = parseBankSheet(
      fakeSheet('2026.12.01 - 2026.12.31', '2027.01.03 09:00:00', DEC_BEFORE_UPLOAD, 80000)
    );

    expect(() => planUpload(saved, december.transactions, [])).toThrow('빠진 거래');
  });

  it('내용만 바뀐 거래는 원문만 갱신하고 확정한 기간은 그대로 둔다', () => {
    const renamed = augToNov.transactions.map((row) => ({ ...row, rawContent: '고친 내용' }));
    const all = withId(augToNov.transactions);

    expect(planUpload(all, renamed, thirdQuarter)).toMatchObject({
      newTransactions: [],
      contentUpdates: [
        { id: 'saved-3', rawContent: '고친 내용' },
        { id: 'saved-4', rawContent: '고친 내용' },
      ],
    });
  });

  it('같은 분기를 세 번 나눠 올려도 거래가 겹치거나 빠지지 않는다', () => {
    const files = [
      augToNov,
      parseBankSheet(
        fakeSheet('2026.10.01 - 2026.12.31', '2026.12.27 10:00:00', [...OCT_TO_NOV, ...DEC_BEFORE_UPLOAD], 75000)
      ),
      parseBankSheet(
        fakeSheet(
          '2026.10.01 - 2026.12.31',
          '2027.01.03 09:00:00',
          [...OCT_TO_NOV, ...DEC_BEFORE_UPLOAD, ...DEC_AFTER_UPLOAD],
          75000
        )
      ),
    ];
    const fourthQuarter = period('2026-10-01', '2026-12-31');
    let stored: Array<BankTransaction & { id: string }> = [];
    const results = files.map((file, index) => {
      const plan = planUpload(stored, file.transactions, []);
      stored = withId([...stored, ...plan.newTransactions]);
      const missing = findMissingRanges(fourthQuarter, files.slice(0, index + 1));
      return [plan.newTransactions.length, missing.map((range) => formatDateToKoreanYmd(range.startDate))];
    });

    expect(results).toEqual([
      [5, ['2026-12-01']],
      [2, ['2026-12-27']],
      [2, []],
    ]);
    expect(stored).toHaveLength(9);
  });
});

describe('findMissingRanges', () => {
  it('앞, 중간, 뒤의 빈 구간을 모두 찾는다', () => {
    const missing = findMissingRanges(period('2026-07-01', '2026-09-30'), [
      period('2026-09-01', '2026-09-10'),
      period('2026-07-05', '2026-08-15'),
      period('2026-07-10', '2026-07-20'),
      period('2026-12-31', '2026-12-30'),
    ]);

    expect(missing.map((range) => [range.startDate, range.endDate].map(formatDateToKoreanYmd))).toEqual([
      ['2026-07-01', '2026-07-04'],
      ['2026-08-16', '2026-08-31'],
      ['2026-09-11', '2026-09-30'],
    ]);
  });
});
