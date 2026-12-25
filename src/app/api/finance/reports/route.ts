import { requireAdminTeacher } from '@/lib/api-session';
import { financeReportSchema } from '@/lib/validation/finance';
import { respondFinance } from '@/server/finance/respond';
import { createReport } from '@/server/finance/service';

/**
 * 기간을 정해 작성 중인 보고서를 만든다.
 */
export async function POST(request: Request) {
  const guardResult = await requireAdminTeacher();

  if (!guardResult.ok) {
    return guardResult.response;
  }

  return respondFinance(async () => {
    const payload = financeReportSchema.parse(await request.json().catch(() => null));
    return { report_id: await createReport(payload) };
  });
}
