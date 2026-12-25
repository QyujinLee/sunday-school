import type { ReactNode } from 'react';

import Link from 'next/link';

import { getButtonClassName } from '@/lib/button';
import { formatAmount } from '@/lib/finance/client';
import type { ReportGroup, ReportLine } from '@/lib/finance/report';

import PrintButton from './PrintButton';

type Tone = 'income' | 'expense' | 'neutral';

const TONE_CLASS: Record<Tone, { text: string; head: string; total: string }> = {
  income: {
    text: 'text-[var(--color-income)]',
    head: 'bg-[var(--color-income-soft)] text-[var(--color-income)]',
    total: 'border-[var(--color-income)]',
  },
  expense: {
    text: 'text-[var(--color-expense)]',
    head: 'bg-[var(--color-expense-soft)] text-[var(--color-expense)]',
    total: 'border-[var(--color-expense)]',
  },
  neutral: {
    text: 'text-[var(--color-neutral)]',
    head: 'bg-[var(--color-neutral-soft)] text-[var(--color-neutral)]',
    total: 'border-[var(--color-neutral)]',
  },
};

type SummaryCell = { label: string; amount: number; tone?: Tone; isStrong?: boolean };

/**
 * 분류 묶음 하나를 소계와 함께 표로 렌더링한다.
 */
export function GroupTable({ group, tone }: { group: ReportGroup; tone: Tone }) {
  return (
    <table className="mb-3 w-full border-collapse">
      <thead className="table-row-group">
        <tr className={`break-inside-avoid break-after-avoid ${TONE_CLASS[tone].head}`}>
          <th scope="colgroup" colSpan={2} className="px-1.5 py-1 text-left font-bold">
            {group.name}
          </th>
          <td className="px-1.5 py-1 text-right font-bold tabular-nums">{formatAmount(group.total)}</td>
        </tr>
      </thead>
      <LineRows lines={group.lines} />
    </table>
  );
}

/**
 * 날짜·내용·금액 줄을 렌더링한다. 줄 중간에서 쪽이 나뉘지 않게 한다.
 */
export function LineRows({ lines }: { lines: ReportLine[] }) {
  return (
    <tbody>
      {lines.map((line, index) => (
        <tr key={index} className="break-inside-avoid border-b border-[var(--color-border)]">
          <td className="w-12 px-1.5 py-1 align-top whitespace-nowrap">{line.dateLabel}</td>
          <td className="px-1.5 py-1 break-words">{line.title}</td>
          <td className="px-1.5 py-1 text-right align-top whitespace-nowrap tabular-nums">
            {formatAmount(line.amount)}
          </td>
        </tr>
      ))}
    </tbody>
  );
}

/**
 * 수입 또는 지출 내역 한 칸을 제목·내용·합계로 렌더링한다.
 */
export function ReportColumn({
  tone,
  title,
  totalLabel,
  total,
  children,
}: {
  tone: 'income' | 'expense';
  title: string;
  totalLabel: string;
  total: number;
  children: ReactNode;
}) {
  return (
    <section className="min-w-0">
      <h2 className={`mb-2 text-[11pt] font-bold ${TONE_CLASS[tone].text}`}>{title}</h2>
      {children}
      <p
        className={`flex break-inside-avoid justify-between border-t-2 px-1.5 pt-1.5 text-[10.5pt] font-bold ${TONE_CLASS[tone].total}`}
      >
        <span>{totalLabel}</span>
        <span className="tabular-nums">{formatAmount(total)}</span>
      </p>
    </section>
  );
}

/**
 * 재정보고와 행사 결산이 함께 쓰는 A4 문서 틀을 렌더링한다. 인쇄할 때는 종이 부분만 남는다.
 */
export default function ReportPaper({
  title,
  badge,
  period,
  notice,
  summary,
  footer,
  children,
}: {
  title: string;
  badge?: string;
  period?: string;
  notice?: string;
  summary: SummaryCell[];
  footer?: string;
  children: ReactNode;
}) {
  return (
    <main className="min-h-screen px-4 py-8 sm:px-6 print:min-h-0 print:p-0">
      <div className="mx-auto mb-4 flex max-w-[210mm] items-center justify-between gap-3 print:hidden">
        <Link href="/finance" prefetch={false} className={getButtonClassName({ variant: 'secondary' })}>
          목록으로
        </Link>
        <PrintButton fileName={title} />
      </div>
      <article className="paper mx-auto max-w-[210mm] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 text-[9.5pt] leading-snug text-[var(--color-text)] sm:p-[14mm] print:max-w-none print:border-0 print:p-0">
        <header className="flex items-end justify-between gap-4 border-b-2 border-[var(--color-income)] pb-3">
          <h1 className="text-[19pt] leading-tight font-bold text-[var(--color-income)]">
            {title}
            {badge ? <span className="ml-2 text-[10pt] text-[var(--color-expense)]">{badge}</span> : null}
          </h1>
          <p className="shrink-0 text-right text-[var(--color-muted)]">
            서광주일학교
            {period ? (
              <>
                <br />
                {period}
              </>
            ) : null}
          </p>
        </header>
        {notice ? <p className="mt-3 font-bold text-[var(--color-expense)]">{notice}</p> : null}
        <dl className="my-5 flex flex-wrap border border-[var(--color-border-strong)] print:flex-nowrap">
          {summary.map((cell) => (
            <div
              key={cell.label}
              className={`min-w-[45%] flex-1 p-3 sm:min-w-0 print:min-w-0 ${cell.isStrong ? 'bg-[var(--color-income)] text-[var(--color-surface)]' : ''}`}
            >
              <dt className={`text-[8.5pt] ${cell.isStrong ? '' : 'text-[var(--color-muted)]'}`}>{cell.label}</dt>
              <dd className={`text-[13.5pt] font-bold tabular-nums ${cell.tone ? TONE_CLASS[cell.tone].text : ''}`}>
                {formatAmount(cell.amount)}
              </dd>
            </div>
          ))}
        </dl>
        <div className="grid gap-8 sm:grid-cols-2 print:grid-cols-2">{children}</div>
        {footer ? <footer className="mt-6">{footer}</footer> : null}
      </article>
    </main>
  );
}
