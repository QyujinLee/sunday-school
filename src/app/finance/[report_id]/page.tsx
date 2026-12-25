import type { Metadata } from 'next';

import { notFound, redirect } from 'next/navigation';

import { requireAdminTeacher } from '@/lib/api-session';
import { getReportEditor } from '@/server/finance/service';

import ReportEditor from './ReportEditor';

type ReportEditorPageProps = { params: Promise<{ report_id: string }> };

export const metadata: Metadata = {
  title: '재정보고 작성',
};

/**
 * 관리자 전용 보고서 작성 화면을 렌더링한다. 통장 거래 원본은 이 화면에만 보낸다.
 */
export default async function ReportEditorPage({ params }: ReportEditorPageProps) {
  const guardResult = await requireAdminTeacher();

  if (!guardResult.ok) {
    redirect('/finance');
  }

  const { report_id: reportId } = await params;
  const editor = await getReportEditor(reportId);

  if (!editor) {
    notFound();
  }

  return (
    <main className="min-h-screen px-4 py-8 sm:px-6">
      <ReportEditor {...editor} />
    </main>
  );
}
