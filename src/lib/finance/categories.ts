import { getKoreanDateParts } from '@/utils/date';

export const INCOME_CATEGORIES = [
  '지원금',
  '후원금',
  '주정 헌금',
  '감사·절기 헌금',
  '회비',
  '기타 수입(이자·캐시백)',
] as const;

export const EXPENSE_CATEGORIES = [
  '여름성경학교',
  '성탄 행사',
  '교사 섬김',
  '간식·식비',
  '행사·선물',
  '교재·비품',
  '달란트 시장',
  '감사·경조',
  '후원',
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
 * 해마다 하는 행사 분류면 행사 이름(예: 2026 여름성경학교)을, 아니면 빈 문자열을 반환한다.
 * 성탄 행사는 1월에 정산하는 일이 있어 1월 거래를 지난해 행사로 본다.
 */
export function getEventNameByCategory(category: string, transactedAt: Date): string {
  const { year, month } = getKoreanDateParts(transactedAt);

  if (category === '여름성경학교') {
    return `${year} ${category}`;
  }

  return category === '성탄 행사' ? `${month === 1 ? year - 1 : year} ${category}` : '';
}

/**
 * 거래 방향(입금/출금)에 맞는 분류 목록을 반환한다. 이월금은 통장의 첫 입금에만 허용한다.
 */
export function getCategoriesForAmount(amount: number, isFirstDeposit: boolean): readonly FinanceCategory[] {
  if (amount < 0) {
    return EXPENSE_CATEGORIES;
  }

  return isFirstDeposit ? [CARRYOVER_CATEGORY, ...INCOME_CATEGORIES] : INCOME_CATEGORIES;
}

/**
 * 분류를 바꾼 값을 만든다. 행사 분류를 고르면 행사 이름을 채우고, 다른 분류로 바꾸면 자동으로 채운 이름만 지운다.
 */
export function changeCategory<T extends { category: string; eventName: string }>(
  value: T,
  category: T['category'],
  transactedAt: Date
): T {
  const isAutoName = value.eventName === getEventNameByCategory(value.category, transactedAt);
  const eventName = getEventNameByCategory(category, transactedAt) || (isAutoName ? '' : value.eventName);
  return { ...value, category, eventName };
}
