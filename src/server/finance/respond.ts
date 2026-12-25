import { NextResponse } from 'next/server';

import { ZodError } from 'zod';

import { FinanceError } from '@/lib/finance/transactions';

/**
 * 재정 API 작업을 실행하고, 사용자에게 보여줄 수 있는 오류만 안내 문구와 함께 응답한다.
 * 그 밖의 오류는 그대로 던져 내용이 응답에 섞이지 않게 한다.
 */
export async function respondFinance(work: () => Promise<Record<string, unknown> | void>) {
  try {
    return NextResponse.json({ message: 'ok', ...(await work()) });
  } catch (error) {
    if (error instanceof FinanceError) {
      return NextResponse.json({ message: 'finance_error', description: error.message }, { status: error.status });
    }

    if (error instanceof ZodError) {
      const description = error.issues[0]?.message ?? '입력값을 확인해 주세요.';
      return NextResponse.json({ message: 'invalid_input', description }, { status: 400 });
    }

    throw error;
  }
}
