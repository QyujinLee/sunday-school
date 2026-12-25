import type { Metadata } from 'next';

import Link from 'next/link';
import { redirect } from 'next/navigation';

import { requireApprovedTeacher } from '@/lib/api-session';
import { getButtonClassName } from '@/lib/button';
import { isInPeriod } from '@/lib/finance/transactions';
import { getFinanceAdminOverview, getFinanceOverview } from '@/server/finance/service';
import { formatDateToKoreanYmd } from '@/utils/date';

import FinanceReportForm from './FinanceReportForm';
import FinanceUploadPanel from './FinanceUploadPanel';

export const metadata: Metadata = {
  title: '재정보고',
};

/**
 * 재정보고 목록을 렌더링한다. 업로드와 작성 중인 보고서는 관리자에게만 보낸다.
 */
export default async function FinancePage() {
  const guardResult = await requireApprovedTeacher();

  if (!guardResult.ok) {
    redirect('/');
  }

  const { isAdmin } = guardResult;
  const [{ reports, eventNames }, adminOverview] = await Promise.all([
    getFinanceOverview(isAdmin),
    isAdmin ? getFinanceAdminOverview() : null,
  ]);

  return (
    <main className="min-h-screen px-4 py-8 sm:px-6">
      <section className="mx-auto w-full max-w-5xl rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 sm:p-8">
        <h1 className="text-2xl font-bold text-[var(--color-text)]">재정보고</h1>
        <p className="mt-2 text-sm text-[var(--color-muted)]">확정된 보고서를 열어 PDF로 저장할 수 있습니다.</p>

        {adminOverview ? (
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            <FinanceUploadPanel uploadedUntil={adminOverview.uploadedUntil} />
            <section className="rounded-xl border border-[var(--color-border)] p-4">
              <h2 className="mb-3 text-base font-semibold text-[var(--color-text)]">새 보고서</h2>
              <FinanceReportForm key={adminOverview.nextReport.start_date} initialValues={adminOverview.nextReport} />
            </section>
          </div>
        ) : null}

        <h2 className="mt-8 text-base font-semibold text-[var(--color-text)]">보고서</h2>
        {reports.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--color-muted)]">
            {isAdmin ? '아직 만든 보고서가 없습니다.' : '아직 확정된 보고서가 없습니다.'}
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-[var(--color-border)] rounded-xl border border-[var(--color-border)]">
            {reports.map((report) => {
              const unclassifiedCount =
                adminOverview?.unclassifiedDates.filter((date) => isInPeriod(date, report)).length ?? 0;

              return (
                <li key={report.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <div>
                    <p className="font-semibold text-[var(--color-text)]">
                      {report.title}
                      {report.confirmedAt && report.isRevised ? (
                        <span className="ml-2 text-xs text-[var(--color-muted)]">수정본</span>
                      ) : null}
                    </p>
                    <p className="mt-1 text-sm text-[var(--color-muted)]">
                      {formatDateToKoreanYmd(report.startDate)} ~ {formatDateToKoreanYmd(report.endDate)}
                      {report.confirmedAt
                        ? ` · ${formatDateToKoreanYmd(report.confirmedAt)} 확정`
                        : ` · 작성 중${unclassifiedCount > 0 ? ` · 확인 필요 ${unclassifiedCount}건` : ''}`}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    {isAdmin ? (
                      <Link
                        href={`/finance/${report.id}`}
                        prefetch={false}
                        className={getButtonClassName({ variant: report.confirmedAt ? 'secondary' : 'primary' })}
                      >
                        {report.confirmedAt ? '관리' : '이어서 작성'}
                      </Link>
                    ) : null}
                    <Link
                      href={`/finance/${report.id}/report`}
                      prefetch={false}
                      className={getButtonClassName({ variant: report.confirmedAt ? 'primary' : 'secondary' })}
                    >
                      {report.confirmedAt ? '보고서 보기' : '미리 보기'}
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {eventNames.length > 0 ? (
          <>
            <h2 className="mt-8 text-base font-semibold text-[var(--color-text)]">행사 결산</h2>
            <ul className="mt-3 flex flex-wrap gap-2">
              {eventNames.map((eventName) => (
                <li key={eventName}>
                  <Link
                    href={{ pathname: '/finance/event-report', query: { event_name: eventName } }}
                    prefetch={false}
                    className={getButtonClassName({ variant: 'secondary' })}
                  >
                    {eventName}
                  </Link>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </section>
    </main>
  );
}
