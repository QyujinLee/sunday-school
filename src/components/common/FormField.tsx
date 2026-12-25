import type { ReactNode } from 'react';

/** 입력칸(input·select) 공통 모양. 새 폼도 이 값을 쓴다. 아이폰은 16px보다 작은 칸을 누르면 화면을 확대하므로 좁은 화면에서는 16px로 둔다. */
export const INPUT_CLASS_NAME =
  'w-full min-w-0 rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-surface)] px-3 py-2 text-base sm:text-sm text-[var(--color-text)] outline-none transition focus:border-[var(--color-primary)]';

type FormFieldProps = {
  label: string;
  required?: boolean;
  showOptional?: boolean;
  error?: string;
  hint?: string;
  className?: string;
  children: ReactNode;
};

/**
 * 라벨, 필수·선택 표시, 입력칸, 안내와 오류 문구를 한 묶음으로 렌더링한다.
 */
export default function FormField({
  label,
  required = false,
  showOptional = false,
  error,
  hint,
  className = '',
  children,
}: FormFieldProps) {
  return (
    <label className={`grid content-start gap-1.5 ${className}`}>
      <span className="text-sm font-medium text-[var(--color-text)]">
        {label}
        {required ? (
          <span className="ml-1 text-[var(--color-primary)]">*</span>
        ) : showOptional ? (
          <span className="ml-1 text-xs text-[var(--color-muted)]">(선택)</span>
        ) : null}
      </span>
      {children}
      {hint ? <span className="text-xs text-[var(--color-muted)]">{hint}</span> : null}
      {error ? <span className="text-xs text-[var(--color-danger)]">{error}</span> : null}
    </label>
  );
}
