import { NextRequest } from 'next/server';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const getTokenMock = vi.hoisted(() => vi.fn());
const syncTeacherSnapshotMock = vi.hoisted(() => vi.fn());

vi.mock('next-auth/jwt', () => ({
  getToken: getTokenMock,
  encode: vi.fn(async () => 'reissued-session-token'),
}));

vi.mock('@/lib/auth', () => ({
  DEFAULT_TOKEN_MAX_AGE_SECONDS: 60,
  syncTeacherSnapshot: syncTeacherSnapshotMock,
}));

const { proxy } = await import('@/proxy');

const SITE_ORIGIN = 'https://sunday.example.com';

/**
 * 테스트용 요청 객체를 만든다.
 */
function request(pathname: string): NextRequest {
  return new NextRequest(`${SITE_ORIGIN}${pathname}`);
}

/**
 * 응답의 리다이렉트 대상 경로(쿼리 포함)를 반환한다.
 */
function redirectTarget(response: Response): string | null {
  const location = response.headers.get('location');

  return location ? location.replace(SITE_ORIGIN, '') : null;
}

beforeEach(() => {
  getTokenMock.mockReset();
  syncTeacherSnapshotMock.mockReset();
  syncTeacherSnapshotMock.mockResolvedValue(false);
  vi.stubEnv('NEXTAUTH_URL', SITE_ORIGIN);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('proxy - 미로그인', () => {
  beforeEach(() => {
    getTokenMock.mockResolvedValue(null);
  });

  it('보호된 경로는 원래 경로를 callback_url에 담아 로그인으로 보낸다', async () => {
    const response = await proxy(request('/students'));

    expect(response.status).toBe(307);
    expect(redirectTarget(response)).toBe('/login?callback_url=%2Fstudents');
  });

  it('쿼리스트링도 callback_url에 보존한다', async () => {
    const response = await proxy(request('/attendance?attendance_tab=this_week'));

    expect(redirectTarget(response)).toBe('/login?callback_url=%2Fattendance%3Fattendance_tab%3Dthis_week');
  });

  it('로그인 페이지는 통과시킨다', async () => {
    expect(redirectTarget(await proxy(request('/login')))).toBeNull();
  });

  it('홈(/)도 로그인으로 보낸다 - 비로그인에게 메뉴의 외부 링크(회의록 등)가 노출되지 않도록', async () => {
    expect(redirectTarget(await proxy(request('/')))).toBe('/login?callback_url=%2F');
  });

  it('인증 API 경로는 검사하지 않는다', async () => {
    expect(redirectTarget(await proxy(request('/api/auth/callback/google')))).toBeNull();
    expect(getTokenMock).not.toHaveBeenCalled();
  });

  it('게스트 경로는 로그인 없이 통과시킨다', async () => {
    expect(redirectTarget(await proxy(request('/guest')))).toBeNull();
    expect(redirectTarget(await proxy(request('/guest/students')))).toBeNull();
  });

  it('게스트 접두사만 같은 경로는 통과시키지 않는다', async () => {
    expect(redirectTarget(await proxy(request('/guestbook')))).toBe('/login?callback_url=%2Fguestbook');
  });
});

describe('proxy - 게스트 경로', () => {
  it('승인 대기 교사도 게스트 경로는 그대로 볼 수 있다', async () => {
    getTokenMock.mockResolvedValue({ approvalStatus: 'PENDING', role: 'TEACHER' });

    expect(redirectTarget(await proxy(request('/guest/dashboard')))).toBeNull();
  });

  it('승인된 교사도 게스트 경로는 그대로 볼 수 있다', async () => {
    getTokenMock.mockResolvedValue({ approvalStatus: 'APPROVED', role: 'TEACHER' });

    expect(redirectTarget(await proxy(request('/guest')))).toBeNull();
  });

  it('게스트 경로는 실데이터 경로를 열어주지 않는다', async () => {
    getTokenMock.mockResolvedValue(null);

    expect(redirectTarget(await proxy(request('/students')))).toBe('/login?callback_url=%2Fstudents');
    expect(redirectTarget(await proxy(request('/signup-management')))).toBe('/login?callback_url=%2Fsignup-management');
  });
});

describe('proxy - 승인 상태 분기', () => {
  it('승인 대기 교사는 /pending으로 보낸다', async () => {
    getTokenMock.mockResolvedValue({ approvalStatus: 'PENDING', role: 'TEACHER' });

    expect(redirectTarget(await proxy(request('/students')))).toBe('/pending');
  });

  it('거절된 교사는 /rejected로 보낸다', async () => {
    getTokenMock.mockResolvedValue({ approvalStatus: 'REJECTED', role: 'TEACHER' });

    expect(redirectTarget(await proxy(request('/students')))).toBe('/rejected');
  });

  it('승인 대기 교사가 /rejected에 접근하면 /pending으로 되돌린다', async () => {
    getTokenMock.mockResolvedValue({ approvalStatus: 'PENDING', role: 'TEACHER' });

    expect(redirectTarget(await proxy(request('/rejected')))).toBe('/pending');
  });

  it('승인 대기 교사는 자신의 상태 페이지에는 머무를 수 있다', async () => {
    getTokenMock.mockResolvedValue({ approvalStatus: 'PENDING', role: 'TEACHER' });

    expect(redirectTarget(await proxy(request('/pending')))).toBeNull();
  });

  it('승인된 교사가 상태 페이지에 접근하면 홈으로 보낸다', async () => {
    getTokenMock.mockResolvedValue({ approvalStatus: 'APPROVED', role: 'TEACHER' });

    expect(redirectTarget(await proxy(request('/pending')))).toBe('/');
  });

  it('승인된 교사가 로그인 페이지에 접근하면 홈으로 보낸다', async () => {
    getTokenMock.mockResolvedValue({ approvalStatus: 'APPROVED', role: 'TEACHER' });

    expect(redirectTarget(await proxy(request('/login')))).toBe('/');
  });
});

describe('proxy - 비활성 교사', () => {
  it('비활성 교사는 /inactive로 보낸다', async () => {
    getTokenMock.mockResolvedValue({ approvalStatus: 'APPROVED', role: 'TEACHER', isActive: false });

    expect(redirectTarget(await proxy(request('/students')))).toBe('/inactive');
    expect(redirectTarget(await proxy(request('/')))).toBe('/inactive');
  });

  it('비활성 관리자도 관리자 경로에 접근할 수 없다', async () => {
    getTokenMock.mockResolvedValue({ approvalStatus: 'APPROVED', role: 'ADMIN', isActive: false });

    expect(redirectTarget(await proxy(request('/signup-management')))).toBe('/inactive');
  });

  it('비활성 교사는 /inactive에 머무를 수 있다', async () => {
    getTokenMock.mockResolvedValue({ approvalStatus: 'APPROVED', role: 'TEACHER', isActive: false });

    expect(redirectTarget(await proxy(request('/inactive')))).toBeNull();
  });

  it('비활성 교사가 로그인 페이지에 접근하면 /inactive로 보낸다', async () => {
    getTokenMock.mockResolvedValue({ approvalStatus: 'APPROVED', role: 'TEACHER', isActive: false });

    expect(redirectTarget(await proxy(request('/login')))).toBe('/inactive');
  });

  it('활성 교사가 /inactive에 접근하면 홈으로 보낸다', async () => {
    getTokenMock.mockResolvedValue({ approvalStatus: 'APPROVED', role: 'TEACHER', isActive: true });

    expect(redirectTarget(await proxy(request('/inactive')))).toBe('/');
  });

  it('isActive가 없는 이전 토큰은 활성으로 본다 - 배포 직후 동기화 전까지 차단하지 않도록', async () => {
    getTokenMock.mockResolvedValue({ approvalStatus: 'APPROVED', role: 'TEACHER' });

    expect(redirectTarget(await proxy(request('/students')))).toBeNull();
  });

  it('승인 대기 상태가 비활성보다 우선한다', async () => {
    getTokenMock.mockResolvedValue({ approvalStatus: 'PENDING', role: 'TEACHER', isActive: false });

    expect(redirectTarget(await proxy(request('/inactive')))).toBe('/pending');
  });
});

describe('proxy - 관리자 전용 경로', () => {
  it('일반 교사의 /signup-management 접근을 차단한다', async () => {
    getTokenMock.mockResolvedValue({ approvalStatus: 'APPROVED', role: 'TEACHER' });

    expect(redirectTarget(await proxy(request('/signup-management')))).toBe('/');
  });

  it('관리자는 /signup-management에 접근할 수 있다', async () => {
    getTokenMock.mockResolvedValue({ approvalStatus: 'APPROVED', role: 'ADMIN' });

    expect(redirectTarget(await proxy(request('/signup-management')))).toBeNull();
  });

  it('승인된 교사는 홈(/)에 그대로 들어갈 수 있다', async () => {
    getTokenMock.mockResolvedValue({ approvalStatus: 'APPROVED', role: 'TEACHER' });

    expect(redirectTarget(await proxy(request('/')))).toBeNull();
  });

  it('승인된 일반 교사는 일반 경로를 통과한다', async () => {
    getTokenMock.mockResolvedValue({ approvalStatus: 'APPROVED', role: 'TEACHER' });

    expect(redirectTarget(await proxy(request('/students')))).toBeNull();
  });
});

describe('proxy - 캐노니컬 도메인', () => {
  it('다른 도메인으로 들어오면 NEXTAUTH_URL 도메인으로 되돌린다', async () => {
    getTokenMock.mockResolvedValue({ approvalStatus: 'APPROVED', role: 'ADMIN' });

    const response = await proxy(new NextRequest('https://other.example.com/students?grade_tab=1학년'));

    expect(response.headers.get('location')).toBe(`${SITE_ORIGIN}/students?grade_tab=1%ED%95%99%EB%85%84`);
  });
});

describe('proxy - API 요청', () => {
  // fetch는 리다이렉트를 따라가 상태 페이지 HTML을 200으로 받으므로, API는 리다이렉트 대신 상태 코드로 응답해야
  // 화면이 실패를 알 수 있다(저장되지 않았는데 성공 토스트가 뜨던 문제).
  it('비로그인 API 요청은 로그인 리다이렉트 대신 401을 반환한다', async () => {
    getTokenMock.mockResolvedValue(null);

    const response = await proxy(request('/api/students'));

    expect(response.status).toBe(401);
    expect(redirectTarget(response)).toBeNull();
    expect(await response.json()).toEqual({ message: 'unauthorized' });
  });

  it.each([
    ['승인 대기', { approvalStatus: 'PENDING', role: 'TEACHER' }],
    ['거절', { approvalStatus: 'REJECTED', role: 'TEACHER' }],
    ['비활성', { approvalStatus: 'APPROVED', role: 'TEACHER', isActive: false }],
  ])('%s 교사의 API 요청은 상태 페이지 리다이렉트 대신 403을 반환한다', async (_label, token) => {
    getTokenMock.mockResolvedValue(token);

    expect((await proxy(request('/api/finance/transactions'))).status).toBe(403);

    const response = await proxy(request('/api/attendance/interactive'));

    expect(response.status).toBe(403);
    expect(redirectTarget(response)).toBeNull();
    expect(await response.json()).toEqual({ message: 'forbidden' });
  });

  it('동기화로 차단된 API 요청도 403과 함께 쿠키를 다시 발급한다', async () => {
    getTokenMock.mockResolvedValue({ approvalStatus: 'APPROVED', role: 'TEACHER' });
    syncTeacherSnapshotMock.mockImplementation(async (token: Record<string, unknown>) => {
      delete token.approvalStatus;
      delete token.role;
      return true;
    });

    const response = await proxy(request('/api/students'));

    expect(response.status).toBe(403);
    expect(response.headers.get('set-cookie')).toContain('reissued-session-token');
  });

  it('승인된 활성 교사의 API 요청은 통과시킨다', async () => {
    getTokenMock.mockResolvedValue({ approvalStatus: 'APPROVED', role: 'TEACHER', isActive: true });

    const response = await proxy(request('/api/students'));

    expect(response.status).toBe(200);
    expect(redirectTarget(response)).toBeNull();
  });

  it('/api로 시작하기만 하는 페이지 경로는 API로 보지 않는다', async () => {
    getTokenMock.mockResolvedValue(null);

    expect(redirectTarget(await proxy(request('/apiary')))).toBe('/login?callback_url=%2Fapiary');
  });
});

describe('proxy - 토큰 동기화와 쿠키 재발급', () => {
  it('동기화 주기 안이면 쿠키를 다시 발급하지 않는다', async () => {
    getTokenMock.mockResolvedValue({ approvalStatus: 'APPROVED', role: 'TEACHER' });

    const response = await proxy(request('/students'));

    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('동기화로 승인 상태가 바뀌면 이번 요청부터 반영하고 쿠키를 다시 발급한다', async () => {
    getTokenMock.mockResolvedValue({ approvalStatus: 'APPROVED', role: 'TEACHER' });
    syncTeacherSnapshotMock.mockImplementation(async (token: Record<string, unknown>) => {
      token.approvalStatus = 'REJECTED';
      return true;
    });

    const response = await proxy(request('/students'));

    expect(redirectTarget(response)).toBe('/rejected');
    expect(response.headers.get('set-cookie')).toContain('__Secure-next-auth.session-token=reissued-session-token');
  });

  it('승인 대기 중 승인되면 /pending에서 홈으로 보내고 쿠키를 다시 발급한다', async () => {
    getTokenMock.mockResolvedValue({ approvalStatus: 'PENDING', role: 'TEACHER' });
    syncTeacherSnapshotMock.mockImplementation(async (token: Record<string, unknown>) => {
      token.approvalStatus = 'APPROVED';
      return true;
    });

    const response = await proxy(request('/pending'));

    expect(redirectTarget(response)).toBe('/');
    expect(response.headers.get('set-cookie')).toContain('reissued-session-token');
  });

  it('삭제돼 승인 정보가 비워진 토큰은 /pending으로 보낸다', async () => {
    getTokenMock.mockResolvedValue({ approvalStatus: 'APPROVED', role: 'TEACHER' });
    syncTeacherSnapshotMock.mockImplementation(async (token: Record<string, unknown>) => {
      delete token.approvalStatus;
      delete token.role;
      return true;
    });

    expect(redirectTarget(await proxy(request('/students')))).toBe('/pending');
  });
});
