/**
 * 재정 API를 호출한다. 실패하면 서버가 보낸 안내 문구를 담은 오류를 던진다.
 */
export async function requestFinance<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: 'same-origin', ...init }).catch(() => {
    throw new Error('네트워크 상태를 확인한 뒤 다시 시도해 주세요.');
  });
  const body = (await response.json().catch(() => null)) as (T & { description?: string }) | null;

  if (!response.ok || !body) {
    const fallback =
      response.status === 401 || response.status === 403
        ? '권한이 없습니다. 다시 로그인해 주세요.'
        : '잠시 후 다시 시도해 주세요.';
    throw new Error(body?.description ?? fallback);
  }

  return body;
}

/**
 * JSON 본문을 보내는 요청 옵션을 만든다.
 */
export function jsonInit(method: 'POST' | 'PUT' | 'PATCH', body: unknown): RequestInit {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

/**
 * 금액에 천 단위 쉼표를 붙인다.
 */
export function formatAmount(amount: number): string {
  return amount.toLocaleString('ko-KR');
}
