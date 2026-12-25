import { afterEach, expect, test, describe, vi } from 'vitest';
import { POST } from '../app/api/sync/push/route';

// Mock NEXT server and Auth
vi.mock('next/headers', () => ({
  cookies: vi.fn().mockReturnValue({
    get: vi.fn().mockReturnValue({ value: 'fake-token' }),
  }),
}));

vi.mock('../lib/auth', () => ({
  verifyToken: vi.fn(() => Promise.resolve({ uid: 'user_123' })),
}));

// Mock Prisma
const mockUpsert = vi.fn();
const findTask = vi.fn().mockResolvedValue(null);
const revision = { updateMany: vi.fn(), findUnique: vi.fn() };
const mockDeleteMany = vi.fn();
vi.mock('../lib/prisma', () => ({
  default: {
    $transaction: vi.fn(async (callback) => {
      const tx = {
        homeAccount: revision,
        task: { findUnique: findTask, upsert: mockUpsert, deleteMany: mockDeleteMany },
      };
      return callback(tx);
    }),
  },
}));

describe('Sync API /api/sync/push', () => {
  test('Should process empty ops correctly', async () => {
    const req = new Request('http://localhost/api/sync/push', {
      method: 'POST',
      body: JSON.stringify({ ops: [] }),
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.count).toBe(0);
    expect(json.success).toBe(true);
  });

  test('Should process valid queue items', async () => {
    const ops = [
      { table: 'tasks', action: 'create', recordId: 8, payload: { title: 'Hello', act_time: 1 } },
      { table: 'tasks', action: 'delete', recordId: 9 },
    ];
    const req = new Request('http://localhost/api/sync/push', {
      method: 'POST',
      body: JSON.stringify({ ops }),
    });
    const res = await POST(req);
    expect(res.status).toBe(200);

    expect(mockUpsert).toHaveBeenCalled();
    expect(mockDeleteMany).toHaveBeenCalledWith({
      where: { userId: 'user_123', local_id: 9 },
    });
  });
});

describe('家庭账号增量同步', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });
  function push(batch: string, account = 'user_123') {
    vi.stubEnv('PACE_DEPLOYMENT', 'home');
    return POST(
      new Request('http://localhost/api/sync/push', {
        method: 'POST',
        body: JSON.stringify({
          account,
          revision: 3,
          batch,
          ops: [{ table: 'tasks', recordId: 8, action: 'create', payload: { title: '作业' } }],
        }),
      }),
    );
  }
  test('同一请求重试不会写两次，另一设备的旧版本不能覆盖已提交的修改', async () => {
    mockUpsert.mockClear();
    revision.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValue({ count: 0 });
    revision.findUnique.mockResolvedValue({ revision: 4, lastBatch: 'first' });
    expect((await push('first')).status).toBe(200);
    expect((await push('first')).status).toBe(200);
    expect((await push('other')).status).toBe(409);
    expect(mockUpsert).toHaveBeenCalledTimes(1);
  });
  test('未刷新页面切换账号时拒绝旧账号的上传', async () => {
    expect((await push('other', 'another')).status).toBe(403);
    expect(mockUpsert).not.toHaveBeenCalled();
  });
  test('普通同步保留重开、积分和续做记录，不能伪造加练来源', async () => {
    vi.stubEnv('PACE_DEPLOYMENT', 'home');
    revision.updateMany.mockResolvedValue({ count: 1 });
    const saved = {
      rewarded: true,
      continuation: { previousId: -2, priorMinutes: 19.5, originalEstimate: 30 },
      actions: [{ kind: 'reopen', source: -2, by: 'parent' }],
    };
    findTask.mockResolvedValueOnce({ study: saved });
    const res = await POST(new Request('http://localhost/api/sync/push', {
      method: 'POST',
      body: JSON.stringify({
        account: 'user_123',
        revision: 1,
        batch: 'recomplete',
        ops: [{
          table: 'tasks', recordId: 3, action: 'update',
          payload: { status: 'COMPLETED', study: { rewarded: false, actions: [], extraOf: 42 } },
        }],
      }),
    }));
    expect(res.status).toBe(200);
    expect(mockUpsert.mock.calls[0][0].update.study).toEqual(saved);
  });
  test('普通同步不能伪造家长签字、修改来源或清除真实签字', async () => {
    vi.stubEnv('PACE_DEPLOYMENT', 'home');
    revision.updateMany.mockResolvedValue({ count: 1 });
    findTask
      .mockResolvedValueOnce({ study: { createdBy: 'child' } })
      .mockResolvedValueOnce({ study: { createdBy: 'parent', signed: true } });
    const res = await POST(
      new Request('http://localhost/api/sync/push', {
        method: 'POST',
        body: JSON.stringify({
          account: 'user_123',
          revision: 1,
          batch: 'edits',
          ops: [
            {
              table: 'tasks',
              recordId: 1,
              action: 'update',
              payload: { study: { signed: true, createdBy: 'parent' } },
            },
            {
              table: 'tasks',
              recordId: 2,
              action: 'update',
              payload: { study: { signed: false, createdBy: 'child' } },
            },
          ],
        }),
      }),
    );
    expect(res.status).toBe(200);
    expect(mockUpsert.mock.calls[0][0].update.study).toEqual({ createdBy: 'child' });
    expect(mockUpsert.mock.calls[1][0].update.study).toEqual({ createdBy: 'parent', signed: true });
  });
});
