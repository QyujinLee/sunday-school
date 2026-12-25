import { decrypt } from 'officecrypto-tool';
import { readSheet } from 'read-excel-file/node';

import { FinanceError, type ParsedBankSheet, parseBankSheet } from '@/lib/finance/transactions';

/**
 * 비밀번호가 걸린 카카오뱅크 엑셀을 열어 거래내역으로 해석한다.
 * 라이브러리 오류 문구는 내보내지 않고, 원본과 비밀번호는 저장하거나 로그에 남기지 않는다.
 */
export async function readBankExcel(file: Buffer): Promise<ParsedBankSheet> {
  const password = process.env.FINANCE_EXCEL_PASSWORD;

  if (!password) {
    throw new FinanceError('서버에 엑셀 비밀번호(FINANCE_EXCEL_PASSWORD)가 설정되지 않았습니다.');
  }

  let decrypted: Buffer;

  try {
    // 비밀번호가 없는 엑셀은 그대로 돌려준다.
    decrypted = Buffer.from(await decrypt(file, { password }));
  } catch {
    throw new FinanceError('엑셀을 열 수 없습니다. 비밀번호가 다르거나 엑셀 파일이 아닙니다.');
  }

  let rows: unknown[][];

  try {
    rows = await readSheet(decrypted);
  } catch {
    throw new FinanceError('엑셀 내용을 읽을 수 없습니다. 카카오뱅크에서 받은 파일인지 확인해 주세요.');
  }

  return parseBankSheet(rows);
}
