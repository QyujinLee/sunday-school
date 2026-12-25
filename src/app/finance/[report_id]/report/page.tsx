import type { Metadata } from 'next';

import { notFound } from 'next/navigation';

import { requireApprovedTeacher } from '@/lib/api-session';
import { getPrintableReport } from '@/server/finance/service';
import { getKoreanDateParts } from '@/utils/date';

import ReportPaper, { GroupTable, ReportColumn } from '../../ReportPaper';

type ReportPageProps = { params: Promise<{ report_id: string }> };

export const metadata: Metadata = {
  title: '재정보고서',
};

/**
 * 재정보고서를 A4 양식으로 렌더링한다. 확정 전에는 관리자만 볼 수 있다.
 */
export default async function ReportPage({ params }: ReportPageProps) {
  const [{ report_id: reportId }, guardResult] = await Promise.all([params, requireApprovedTeacher()]);
  const report = guardResult.ok ? await getPrintableReport(reportId, guardResult.isAdmin) : null;

  if (!report) {
    notFound();
  }

  const { summary } = report;
  const [start, end] = [report.startDate, report.endDate].map(getKoreanDateParts);
  const confirmed = report.confirmedAt ? getKoreanDateParts(report.confirmedAt) : null;
  const endYear = start.year === end.year ? '' : `${end.year}. `;

  return (
    <ReportPaper
      title={report.title}
      badge={confirmed && report.isRevised ? '수정본' : undefined}
      period={`${start.year}. ${start.month}. ${start.day}. ~ ${endYear}${end.month}. ${end.day}.`}
      notice={confirmed ? undefined : '작성 중인 보고서입니다. 확정 전이라 내용이 바뀔 수 있습니다.'}
      summary={[
        { label: '이전 분기 이월금', amount: summary.openingBalance },
        { label: '이번 분기 수입', amount: summary.incomeTotal, tone: 'income' },
        { label: '이번 분기 지출', amount: summary.expenseTotal, tone: 'expense' },
        { label: '현재 잔액', amount: summary.closingBalance, isStrong: true },
      ]}
      footer={confirmed ? `${confirmed.year}년 ${confirmed.month}월 ${confirmed.day}일 확인` : undefined}
    >
      <ReportColumn tone="income" title="수입 내역" totalLabel="수입 합계" total={summary.incomeTotal}>
        {summary.incomeGroups.map((group) => (
          <GroupTable key={group.name} group={group} tone="income" />
        ))}
        {summary.otherIncomeGroup ? <GroupTable group={summary.otherIncomeGroup} tone="neutral" /> : null}
      </ReportColumn>
      <ReportColumn tone="expense" title="지출 내역" totalLabel="지출 합계" total={summary.expenseTotal}>
        {summary.expenseGroups.map((group) => (
          <GroupTable key={group.name} group={group} tone="expense" />
        ))}
      </ReportColumn>
    </ReportPaper>
  );
}
