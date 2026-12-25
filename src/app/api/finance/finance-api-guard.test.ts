import { beforeEach, describe, expect, it, vi } from 'vitest';

const getServerSessionMock = vi.hoisted(() => vi.fn());
const service = vi.hoisted(() => ({
  uploadBankSheet: vi.fn(),
  saveEntries: vi.fn(),
  createReport: vi.fn(),
  updateReport: vi.fn(),
  confirmReport: vi.fn(),
  cancelReportConfirm: vi.fn(),
}));

vi.mock('next-auth', () => ({ getServerSession: getServerSessionMock }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@/server/finance/service', () => service);

const { POST: upload } = await import('@/app/api/finance/transactions/route');
const { PUT: saveEntries } = await import('@/app/api/finance/entries/route');
const { POST: createReport } = await import('@/app/api/finance/reports/route');
const { PATCH: patchReport } = await import('@/app/api/finance/reports/[report_id]/route');

const jsonRequest = (body: unknown) =>
  new Request('http://localhost/api/finance', { method: 'POST', body: JSON.stringify(body) });
const patch = (body: unknown) => patchReport(jsonRequest(body), { params: Promise.resolve({ report_id: 'r1' }) });

/**
 * 승인된 교사 세션을 권한만 바꿔 흉내 낸다.
 */
function signInAs(role: 'ADMIN' | 'TEACHER') {
  getServerSessionMock.mockResolvedValue({
    user: { id: 't1', name: '가짜교사', role, approvalStatus: 'APPROVED', isActive: true },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('재정 쓰기 API 권한', () => {
  it.each([
    ['업로드', () => upload(jsonRequest({}))],
    ['분류 저장', () => saveEntries(jsonRequest({}))],
    ['보고서 만들기', () => createReport(jsonRequest({}))],
    ['확정', () => patch({ action: 'confirm' })],
    ['확정 취소', () => patch({ action: 'cancel_confirm' })],
  ])('일반 교사의 %s 요청은 403이고 아무것도 실행하지 않는다', async (_label, call) => {
    signInAs('TEACHER');

    expect((await call()).status).toBe(403);
    Object.values(service).forEach((mock) => expect(mock).not.toHaveBeenCalled());
  });

  it('관리자는 확정할 수 있고, 잘못된 입력은 400이다', async () => {
    signInAs('ADMIN');

    expect((await patch({ action: 'confirm' })).status).toBe(200);
    expect(service.confirmReport).toHaveBeenCalledWith('r1', '가짜교사');
    expect((await patch({ action: 'delete' })).status).toBe(400);
    expect((await saveEntries(jsonRequest({ items: [] }))).status).toBe(400);
    expect((await upload(jsonRequest({}))).status).toBe(400);
  });
});
