import { requireAdminTeacher } from '@/lib/api-session';
import { financeEntriesSchema } from '@/lib/validation/finance';
import { respondFinance } from '@/server/finance/respond';
import { saveEntries } from '@/server/finance/service';

/**
 * 고른 거래들의 보고서 줄(분류·문구·장소·행사·후원자)을 저장한다.
 */
export async function PUT(request: Request) {
  const guardResult = await requireAdminTeacher();

  if (!guardResult.ok) {
    return guardResult.response;
  }

  return respondFinance(async () => {
    const { items } = financeEntriesSchema.parse(await request.json().catch(() => null));
    await saveEntries(items, guardResult.teacherName ?? '관리자');
  });
}
