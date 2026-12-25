import { describe, expect, it } from 'vitest';

import {
  type FinanceSuggestion,
  buildExpenseTitle,
  getAutoEntry,
  getHistoryKey,
  suggestEntry,
} from '@/lib/finance/suggest';
import { toKstDateFromYmd } from '@/utils/date';

const target = (rawContent: string, amount = -10000, bankType = '일반이체') => ({
  transactedAt: toKstDateFromYmd('2026-08-02'),
  rawContent,
  amount,
  bankType,
});
const suggest = (...args: Parameters<typeof target>) => suggestEntry(target(...args), new Map(), false);

describe('getAutoEntry', () => {
  it.each([
    ['8/2 주일헌금', 10000, '일반입금', '주정 헌금'],
    ['주정 헌금', 10000, '일반입금', '주정 헌금'],
    ['', 100, '예금이자', '예금이자'],
    ['8/2 감사헌금', 10000, '일반입금', undefined],
    ['8/2 주일 감사헌금', 10000, '일반입금', undefined],
    ['주일학교 부활절 헌금', 10000, '일반입금', undefined],
    ['지원금', 10000, '일반입금', undefined],
    ['주일헌금', -10000, '일반이체', undefined],
  ])('"%s" %d원 %s의 자동 문구는 %s이다', (content, amount, bankType, title) => {
    expect(getAutoEntry(target(content, amount, bankType))?.title).toBe(title);
  });
});

describe('buildExpenseTitle', () => {
  it.each([
    ['피자, 치킨 구매', '간식·식비', '피자·치킨 구매비용'],
    ['교사 커피', '교사 섬김', '교사 음료 구매비용'],
    ['교사 커피, 빵', '교사 섬김', '교사 커피·빵 구매비용'],
    ['어린이날 선물', '행사·선물', '어린이날 선물 구매비용'],
    ['여름성경학교 교사 강습비', '여름성경학교', '여름성경학교 교사 강습비용'],
    ['여름성경학교 펜션 예약', '여름성경학교', '여름성경학교 펜션 예약비용'],
    ['유아부 후원', '후원', '유아부 후원'],
    ['여름성경학교 감사헌금', '여름성경학교', '여름성경학교 감사헌금'],
    ['교사 회비', '교사 섬김', '교사 회비'],
    ['성탄행사 식비', '성탄 행사', '성탄행사 식비'],
    ['교사 회식', '교사 섬김', '교사 회식비용'],
    ['성탄 행사 준비', '성탄 행사', '성탄 행사 준비비용'],
  ] as const)('"%s"(%s)의 문구는 "%s"이다', (content, category, title) => {
    expect(buildExpenseTitle(content, category)).toBe(title);
  });
});

describe('suggestEntry', () => {
  it.each([
    ['교사 스승의 날 선물', '교사 섬김'],
    ['달란트 시장 간식', '달란트 시장'],
    ['유아부 후원', '후원'],
    ['여름성경학교 교사 회식', '교사 섬김'],
    ['여름성경학교 교사 강습비', '여름성경학교'],
    ['성탄 행사 선물', '성탄 행사'],
    ['커피', '교사 섬김'],
    ['커피, 김밥', '간식·식비'],
    ['스티커 구매', '교재·비품'],
    ['가짜상점', ''],
  ])('지출 "%s"의 분류를 추천한다', (content, category) => {
    expect(suggest(content).category).toBe(category);
  });

  it.each([
    ['8/2 주정헌금', '주정 헌금', '주정 헌금'],
    ['8/2 감사헌금', '감사·절기 헌금', '감사 헌금'],
    ['가짜이름', '', ''],
  ])('수입 "%s"의 분류와 문구를 추천한다', (content, category, title) => {
    expect(suggest(content, 10000)).toMatchObject({ category, title });
  });

  it('이자·캐시백은 은행 거래구분으로 정한다', () => {
    expect(suggest('', 100, '예금이자')).toMatchObject({ category: '기타 수입(이자·캐시백)', title: '예금이자' });
    expect(suggest('', 100, '캐시백')).toMatchObject({ title: '체크카드 캐시백' });
  });

  it('성경학교 거래에는 그해 행사 이름을 붙인다', () => {
    expect(suggest('여름성경학교 교재').eventName).toBe('2026 여름성경학교');
    expect(suggest('여름성경학교 교사 회식').eventName).toBe('');
  });

  it('작년 기록을 추천할 때 행사 연도를 올해로 바꾸고, 1월의 성탄 지출은 지난해 행사로 본다', () => {
    const past: FinanceSuggestion = { category: '간식·식비', title: '간식', place: '', eventName: '2025 가을소풍' };
    const history = new Map([[getHistoryKey(target('소풍 간식')), past]]);
    const january = { ...target('성탄 소품'), transactedAt: toKstDateFromYmd('2027-01-03') };

    expect(suggestEntry(target('소풍 간식'), history, false).eventName).toBe('2026 가을소풍');
    expect(suggestEntry(january, new Map(), false).eventName).toBe('2026 성탄 행사');
  });

  it('지난 기록을 단어 규칙보다 먼저 쓰되 앞의 날짜는 무시하고 입출금은 구분한다', () => {
    const past: FinanceSuggestion = { category: '행사·선물', title: '간식 구매비용', place: '가짜마트', eventName: '' };
    const history = new Map([[getHistoryKey(target('7/5 간식')), past]]);

    expect(suggestEntry(target('8/9  간식'), history, false)).toEqual(past);
    expect(suggestEntry(target('간식', 10000), history, false).category).toBe('');
  });

  it('통장의 첫 입금은 이월금으로, 알 수 없는 카드 결제는 장소만 추천한다', () => {
    expect(suggestEntry(target('가짜이름', 10000), new Map(), true).category).toBe('이월금');
    expect(suggest('가짜상점', -1000, '체크카드결제')).toMatchObject({ category: '', title: '', place: '가짜상점' });
  });
});
