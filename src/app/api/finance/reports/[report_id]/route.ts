import { requireAdminTeacher } from '@/lib/api-session';
import { financeReportPatchSchema } from '@/lib/validation/finance';
import { respondFinance } from '@/server/finance/respond';
import { cancelReportConfirm, confirmReport, updateReport } from '@/server/finance/service';

type RouteContext = { params: Promise<{ report_id: string }> };

/**
 * 보고서의 제목·기간을 고치거나, 확정하거나, 확정을 취소한다.
 */
export async function PATCH(request: Request, { params }: RouteContext) {
  const guardResult = await requireAdminTeacher();

  if (!guardResult.ok) {
    return guardResult.response;
  }

  const { report_id: reportId } = await params;

  return respondFinance(async () => {
    const payload = financeReportPatchSchema.parse(await request.json().catch(() => null));

    if (payload.action === 'update') {
      await updateReport(reportId, payload.report);
    } else if (payload.action === 'confirm') {
      await confirmReport(reportId, guardResult.teacherName ?? '관리자');
    } else {
      await cancelReportConfirm(reportId);
    }
  });
}
