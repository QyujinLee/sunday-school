import { requireAdminTeacher } from '@/lib/api-session';
import { FinanceError } from '@/lib/finance/transactions';
import { readBankExcel } from '@/server/finance/excel';
import { respondFinance } from '@/server/finance/respond';
import { uploadBankSheet } from '@/server/finance/service';

const MAX_FILE_BYTES = 1024 * 1024;

/**
 * 카카오뱅크 엑셀을 읽어 새 거래를 저장한다. dry_run=true면 결과만 돌려준다.
 */
export async function POST(request: Request) {
  const guardResult = await requireAdminTeacher();

  if (!guardResult.ok) {
    return guardResult.response;
  }

  return respondFinance(async () => {
    const formData = await request.formData().catch(() => null);
    const file = formData?.get('file');

    if (!(file instanceof File)) {
      throw new FinanceError('엑셀 파일을 선택해 주세요.', 400);
    }

    if (file.size > MAX_FILE_BYTES) {
      throw new FinanceError('파일이 1MB보다 큽니다. 조회기간을 줄여 다시 받아 주세요.', 400);
    }

    const sheet = await readBankExcel(Buffer.from(await file.arrayBuffer()));

    return {
      result: await uploadBankSheet(sheet, {
        dryRun: formData?.get('dry_run') === 'true',
        teacherName: guardResult.teacherName ?? '관리자',
      }),
    };
  });
}
