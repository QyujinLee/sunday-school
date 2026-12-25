import type { Metadata } from 'next';

import { notFound } from 'next/navigation';

import { requireApprovedTeacher } from '@/lib/api-session';
import { getPrintableEventReport } from '@/server/finance/service';

import ReportPaper, { LineRows, ReportColumn } from '../ReportPaper';

type EventReportPageProps = { searchParams: Promise<{ event_name?: string | string[] }> };

export const metadata: Metadata = {
  title: '행사 결산',
};

/**
 * 행사별 결산을 A4 양식으로 렌더링한다. 행사 거래가 모두 확정되기 전에는 관리자만 볼 수 있다.
 */
export default async function EventReportPage({ searchParams }: EventReportPageProps) {
  const [{ event_name: eventName }, guardResult] = await Promise.all([searchParams, requireApprovedTeacher()]);
  const report =
    guardResult.ok && typeof eventName === 'string'
      ? await getPrintableEventReport(eventName, guardResult.isAdmin)
      : null;

  if (!report) {
    notFound();
  }

  const { summary } = report;

  return (
    <ReportPaper
      title={`${report.eventName} 결산`}
      notice={report.isSettled ? undefined : '아직 확정하지 않은 거래가 있어 관리자에게만 보입니다.'}
      summary={[
        { label: '행사 수입', amount: summary.incomeTotal, tone: 'income' },
        { label: '행사 지출', amount: summary.expenseTotal, tone: 'expense' },
        { label: '남은 금액', amount: summary.incomeTotal - summary.expenseTotal, isStrong: true },
      ]}
    >
      <ReportColumn tone="income" title="수입 내역" totalLabel="수입 합계" total={summary.incomeTotal}>
        <table className="mb-3 w-full border-collapse">
          <LineRows lines={summary.incomeLines} />
        </table>
      </ReportColumn>
      <ReportColumn tone="expense" title="지출 내역" totalLabel="지출 합계" total={summary.expenseTotal}>
        <table className="mb-3 w-full border-collapse">
          <LineRows lines={summary.expenseLines} />
        </table>
      </ReportColumn>
    </ReportPaper>
  );
}
