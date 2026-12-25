import { describe, expect, it } from 'vitest';

import { getEventNameByCategory } from '@/lib/finance/categories';
import { toKstDateFromYmd } from '@/utils/date';

describe('getEventNameByCategory', () => {
  it.each([
    ['여름성경학교', '2026-08-08', '2026 여름성경학교'],
    ['야외예배', '2026-05-10', '2026 야외예배'],
    ['성탄 행사', '2026-12-20', '2026 성탄 행사'],
    ['성탄 행사', '2027-01-03', '2026 성탄 행사'],
    ['간식·식비', '2026-08-08', ''],
  ])('%s(%s)의 행사 이름은 "%s"이다', (category, ymd, expected) => {
    expect(getEventNameByCategory(category, toKstDateFromYmd(ymd))).toBe(expected);
  });
});
