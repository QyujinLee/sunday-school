import { z } from 'zod';

import { DONATION_CATEGORY, getCategoriesForAmount } from '@/lib/finance/categories';
import { isValidYmdDate } from '@/lib/validation/student';

const optionalText = (label: string) =>
  z
    .string()
    .trim()
    .max(50, `${label}은(는) 50자까지 쓸 수 있습니다.`)
    .nullish()
    .transform((value) => value || null);

const ymdSchema = z.string().refine(isValidYmdDate, '날짜 형식이 올바르지 않습니다.');

export const financeEntrySchema = z.object({
  amount: z.number().int('금액은 정수로 입력해 주세요.'),
  category: z.string().min(1, '분류를 선택해 주세요.'),
  title: z.string().trim().min(1, '보고서 문구를 입력해 주세요.').max(100, '보고서 문구는 100자까지 쓸 수 있습니다.'),
  place: optionalText('장소'),
  event_name: optionalText('행사 이름'),
  donor_name: optionalText('후원자'),
});

export const financeEntriesSchema = z.object({
  items: z
    .array(
      z.object({
        transaction_id: z.string().min(1),
        entries: z.array(financeEntrySchema).min(1, '줄을 하나 이상 입력해 주세요.').max(20),
      })
    )
    .min(1)
    .max(500)
    .refine(
      (items) => new Set(items.map((item) => item.transaction_id)).size === items.length,
      '같은 거래가 두 번 들어 있습니다.'
    ),
});

export const financeReportSchema = z
  .object({
    title: z.string().trim().min(1, '제목을 입력해 주세요.').max(50, '제목은 50자까지 쓸 수 있습니다.'),
    start_date: ymdSchema,
    end_date: ymdSchema,
  })
  .refine((value) => value.start_date <= value.end_date, '종료일이 시작일보다 빠릅니다.');

export const financeReportPatchSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('update'), report: financeReportSchema }),
  z.object({ action: z.literal('confirm') }),
  z.object({ action: z.literal('cancel_confirm') }),
]);

export type FinanceEntryPayload = z.infer<typeof financeEntrySchema>;
export type FinanceReportPayload = z.infer<typeof financeReportSchema>;

/**
 * 한 거래의 줄들이 거래금액·입출금 방향·분류와 맞는지 확인하고, 문제가 있으면 안내 문구를 반환한다.
 */
export function getEntriesError(
  transactionAmount: number,
  isFirstDeposit: boolean,
  entries: FinanceEntryPayload[]
): string | null {
  const categories: readonly string[] = getCategoriesForAmount(transactionAmount, isFirstDeposit);

  if (entries.some((entry) => entry.amount === 0 || entry.amount > 0 !== transactionAmount > 0)) {
    return '나눈 금액은 0보다 커야 합니다.';
  }

  if (entries.reduce((sum, entry) => sum + entry.amount, 0) !== transactionAmount) {
    return '나눈 금액의 합이 거래금액과 다릅니다.';
  }

  if (entries.some((entry) => !categories.includes(entry.category))) {
    return '이 거래에 쓸 수 없는 분류입니다.';
  }

  if (entries.some((entry) => entry.donor_name && entry.category !== DONATION_CATEGORY)) {
    return '후원자는 후원금에만 적을 수 있습니다.';
  }

  return null;
}
