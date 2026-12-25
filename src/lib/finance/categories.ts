export const INCOME_CATEGORIES = [
  '지원금',
  '후원금',
  '주정 헌금',
  '감사·절기 헌금',
  '회비',
  '기타 수입(이자·캐시백)',
] as const;

export const EXPENSE_CATEGORIES = [
  '교사 섬김',
  '간식·식비',
  '행사·선물',
  '교재·비품',
  '달란트',
  '감사·경조',
  '유아부 후원',
  '기타 지출',
] as const;

/** 통장의 첫 입금(이전 통장에서 옮긴 돈). 수입 합계에 넣지 않고 이월금으로 더한다. */
export const CARRYOVER_CATEGORY = '이월금';
export const DONATION_CATEGORY = '후원금';
export const OTHER_INCOME_CATEGORY = '기타 수입(이자·캐시백)';

export type FinanceCategory =
  | (typeof INCOME_CATEGORIES)[number]
  | (typeof EXPENSE_CATEGORIES)[number]
  | typeof CARRYOVER_CATEGORY;

/**
 * 거래 방향(입금/출금)에 맞는 분류 목록을 반환한다. 이월금은 통장의 첫 입금에만 허용한다.
 */
export function getCategoriesForAmount(amount: number, isFirstDeposit: boolean): readonly FinanceCategory[] {
  if (amount < 0) {
    return EXPENSE_CATEGORIES;
  }

  return isFirstDeposit ? [CARRYOVER_CATEGORY, ...INCOME_CATEGORIES] : INCOME_CATEGORIES;
}
