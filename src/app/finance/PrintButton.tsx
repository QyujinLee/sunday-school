'use client';

import { getButtonClassName } from '@/lib/button';

/**
 * 브라우저 인쇄 창을 연다. PDF 파일 이름이 되도록 문서 제목을 보고서 제목으로 바꾼다.
 */
export default function PrintButton({ fileName }: { fileName: string }) {
  /**
   * 문서 제목을 바꾼 뒤 인쇄 창을 연다.
   */
  function handleClick() {
    document.title = fileName;
    window.print();
  }

  return (
    <button type="button" onClick={handleClick} className={getButtonClassName({ variant: 'primary' })}>
      PDF로 저장
    </button>
  );
}
