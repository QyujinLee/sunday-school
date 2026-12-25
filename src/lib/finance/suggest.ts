import {
  CARRYOVER_CATEGORY,
  type FinanceCategory,
  OTHER_INCOME_CATEGORY,
  getEventNameByCategory,
} from '@/lib/finance/categories';
import { getKoreanYear } from '@/utils/date';

export type FinanceSuggestion = {
  category: FinanceCategory | '';
  title: string;
  place: string;
  eventName: string;
};

type SuggestTarget = {
  transactedAt: Date;
  amount: number;
  bankType: string;
  rawContent: string;
};

export type FinanceHistory = Map<string, FinanceSuggestion>;

// 위에서부터 처음 맞는 규칙을 쓴다. 단어가 겹치는 거래가 많아 순서가 결과를 바꾼다.
const EXPENSE_RULES: ReadonlyArray<[RegExp, FinanceCategory]> = [
  [/회식/, '교사 섬김'],
  [/성경학교|강습|수련회|캠프/, '여름성경학교'],
  [/성탄|크리스마스/, '성탄 행사'],
  [/달란트/, '달란트 시장'],
  [/후원/, '후원'],
  [/교사|선생|스승/, '교사 섬김'],
  [/감사|축의금|조의금/, '감사·경조'],
  [/생일|선물|꽃|케이크|케잌|케익|어린이날|부활절|졸업|행사/, '행사·선물'],
  [/간식|식비|식사|음료|카페|주스|쥬스|피자|치킨|김밥|잼|빵|떡|과자|마트/, '간식·식비'],
  [/커피/, '교사 섬김'],
  [/교재|재료|스티커|문구|웨건|비품|인쇄|프린트/, '교재·비품'],
];

const INCOME_RULES: ReadonlyArray<[RegExp, FinanceCategory, string]> = [
  [/성탄.*헌금/, '감사·절기 헌금', '성탄 헌금'],
  [/감사.*헌금/, '감사·절기 헌금', '감사 헌금'],
  [/(주일|주정).*헌금/, '주정 헌금', '주정 헌금'],
  [/지원/, '지원금', '지원금'],
  [/후원/, '후원금', '후원금'],
];

/**
 * 통장 원문에서 앞의 날짜와 반복 공백을 떼어, 지난 기록과 비교할 문구를 만든다.
 */
export function normalizeContent(rawContent: string): string {
  return rawContent
    .replace(/^\d{1,2}\/\d{1,2}\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 입금과 출금을 나눠 지난 기록을 찾는 키를 만든다.
 */
export function getHistoryKey(target: Pick<SuggestTarget, 'amount' | 'rawContent'>): string {
  return `${target.amount > 0 ? '+' : '-'}${normalizeContent(target.rawContent)}`;
}

const PURCHASED_ITEM =
  /(선물|꽃|케이크|케잌|케익|간식|음료|커피|주스|쥬스|피자|치킨|김밥|잼|빵|떡|과자|교재|재료|스티커|문구|웨건|비품|소품|상품|물품|용품|준비물|의상|장식)$/;

/**
 * 통장 내용으로 지출 문구를 만든다(예: "피자, 치킨 구매" → "피자·치킨 구매비용"). 사람이 고칠 수 있게 입력칸에 채운다.
 */
export function buildExpenseTitle(content: string, category: FinanceCategory): string {
  const title = content.replace(/\s*,\s*/g, '·');

  if (category === '교사 섬김' && /커피|음료/.test(title) && !title.includes('·')) {
    return '교사 음료 구매비용';
  }

  if (/(구매|예약|대여|수리|인쇄|주차|강습|식사|회식|준비)$/.test(title)) {
    return `${title}비용`;
  }

  if (/비$/.test(title) && !/(회비|식비)$/.test(title)) {
    return `${title}용`;
  }

  // 헌금·후원처럼 사는 물건이 아닌 지출에 '구매비용'을 붙이지 않도록, 물건으로 끝날 때만 붙인다.
  return PURCHASED_ITEM.test(title) ? `${title} 구매비용` : title;
}

/**
 * 물어볼 필요가 없는 입금(이자·캐시백·주정 헌금)의 분류와 문구를 반환한다. 그 밖의 거래는 null이다.
 */
export function getAutoEntry(
  target: Pick<SuggestTarget, 'amount' | 'bankType' | 'rawContent'>
): Pick<FinanceSuggestion, 'category' | 'title'> | null {
  if (target.amount <= 0) {
    return null;
  }

  if (/예금이자|캐시백/.test(target.bankType)) {
    const title = target.bankType.includes('캐시백') ? '체크카드 캐시백' : '예금이자';
    return { category: OTHER_INCOME_CATEGORY, title };
  }

  // '주일학교 부활절 헌금' 같은 다른 헌금을 묻지 않고 저장하지 않도록, 내용이 정확히 같을 때만 자동으로 분류한다.
  return /^(주일|주정) ?헌금$/.test(normalizeContent(target.rawContent))
    ? { category: '주정 헌금', title: '주정 헌금' }
    : null;
}

/**
 * 거래의 분류와 문구를 추천한다. 사람이 확인해 저장하기 전까지는 분류된 것으로 보지 않는다.
 * 용도를 알 수 없으면 짐작하지 않고 분류를 비워 둔다.
 */
export function suggestEntry(
  target: SuggestTarget,
  history: FinanceHistory,
  isFirstDeposit: boolean
): FinanceSuggestion {
  const empty: FinanceSuggestion = { category: '', title: '', place: '', eventName: '' };

  if (isFirstDeposit) {
    return { ...empty, category: CARRYOVER_CATEGORY, title: '이전 통장 이월금' };
  }

  const autoEntry = getAutoEntry(target);

  if (autoEntry) {
    return { ...empty, ...autoEntry };
  }

  const content = normalizeContent(target.rawContent);
  const past = content ? history.get(getHistoryKey(target)) : undefined;

  if (past) {
    // 작년 기록을 그대로 쓰면 올해 지출이 작년 행사에 들어가므로 연도를 거래에 맞춘다.
    const eventName =
      getEventNameByCategory(past.category, target.transactedAt) ||
      past.eventName.replace(/^\d{4}(?= )/, String(getKoreanYear(target.transactedAt)));
    return { ...past, eventName };
  }

  if (target.amount > 0) {
    const rule = INCOME_RULES.find(([pattern]) => pattern.test(content));
    return rule ? { ...empty, category: rule[1], title: rule[2] } : empty;
  }

  const category = EXPENSE_RULES.find(([pattern]) => pattern.test(content))?.[1];

  if (category) {
    return {
      ...empty,
      category,
      title: buildExpenseTitle(content, category),
      eventName: getEventNameByCategory(category, target.transactedAt),
    };
  }

  // 단어로 알 수 없는 카드 결제는 가게 이름일 가능성이 커 장소에만 채운다.
  return target.bankType === '체크카드결제' ? { ...empty, place: content } : empty;
}
