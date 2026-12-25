import { describe, expect, it } from 'vitest';

import { changeCategory } from '@/lib/finance/categories';
import { toKstDateFromYmd } from '@/utils/date';

describe('changeCategory', () => {
  const date = toKstDateFromYmd('2026-08-08');

  it.each([
    ['행사 분류를 고르면 행사 이름을 채운다', '', '', '여름성경학교', '2026 여름성경학교'],
    ['다른 분류로 바꾸면 자동으로 채운 이름을 지운다', '여름성경학교', '2026 여름성경학교', '간식·식비', ''],
    ['직접 적은 이름은 남긴다', '간식·식비', '2026 야외예배', '행사·선물', '2026 야외예배'],
  ])('%s', (_label, category, eventName, next, expected) => {
    expect(changeCategory({ category, eventName, title: '문구' }, next, date)).toEqual({
      category: next,
      eventName: expected,
      title: '문구',
    });
  });
});
