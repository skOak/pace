import { expect, it, vi } from 'vitest';
import type { Prisma } from '@prisma/client';
import { canManageStudy, guardPlan, StudyProtected } from '@/lib/study-access';
import { mergeIndependentChanges } from '@/lib/sync-service';
import type { SyncQueueItem } from '@/lib/types';

const prior = {
  id: 11,
  title: '背古诗',
  status: 'PENDING',
  act_time: 0,
  is_school_done: false,
  date: '2026-12-21',
  comments: null,
};
const op: SyncQueueItem = {
  table: 'tasks',
  action: 'update',
  recordId: '11',
  before: prior,
  payload: { ...prior, title: '背古诗两首' },
  created_at: prior.date,
};

it('只能由当前关联的家长访问所选孩子', async () => {
  const findFirst = vi.fn().mockResolvedValueOnce({ childId: 'one' }).mockResolvedValue(null);
  const tx = { familyLink: { findFirst } } as unknown as Prisma.TransactionClient;
  expect(await canManageStudy(tx, 'p', 'HOME_CHILD', 'one')).toBe(false);
  expect(await canManageStudy(tx, 'p', 'HOME_PARENT', 'p')).toBe(false);
  expect(findFirst).not.toHaveBeenCalled();
  expect(await canManageStudy(tx, 'p', 'HOME_PARENT', 'one')).toBe(true);
  expect(findFirst).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { guardians: { some: { parentId: 'p' } }, childId: 'one', child: { role: 'HOME_CHILD' } },
    }),
  );
  expect(await canManageStudy(tx, 'p', 'HOME_PARENT', 'two')).toBe(false);
});

it('家长可以改计划，不能改写计时、打卡、签字或删除进行中的任务', async () => {
  const findUnique = vi.fn().mockResolvedValue(prior);
  const tx = { task: { findUnique } } as unknown as Prisma.TransactionClient;
  await expect(guardPlan(tx, 'one', op)).resolves.toBeUndefined();
  for (const patch of [
    { act_time: 1 },
    { status: 'COMPLETED' },
    { study: { signed: true } },
    { study: { pomodoros: 1 } },
  ]) {
    await expect(guardPlan(tx, 'one', { ...op, payload: { ...prior, ...patch } })).rejects.toThrow(
      StudyProtected,
    );
  }
  await expect(guardPlan(tx, 'one', { ...op, table: 'execution_logs' })).rejects.toThrow(StudyProtected);
  findUnique.mockResolvedValue({ ...prior, status: 'RUNNING' });
  await expect(guardPlan(tx, 'one', { ...op, action: 'delete' })).rejects.toThrow(StudyProtected);
});

it('不同任务的并发修改可合并，保留另一台设备正在计时的任务', () => {
  const running = { id: 12, status: 'RUNNING' };
  const snapshot = { tasks: [prior, running] };
  expect(
    mergeIndependentChanges(snapshot, [
      op,
      { ...op, action: 'create', recordId: '-8', payload: { title: '数学' } },
    ]),
  ).toBe(true);
  expect(snapshot.tasks).toContainEqual(running);
  expect(snapshot.tasks).toContainEqual(op.payload);
  expect(snapshot.tasks).toContainEqual({ id: -8, title: '数学' });
});

it('同一项被启动、删除或占用时停止自动合并', () => {
  expect(mergeIndependentChanges({ tasks: [{ ...prior, status: 'RUNNING' }] }, [op])).toBe(false);
  expect(mergeIndependentChanges({ tasks: [] }, [op])).toBe(false);
  expect(mergeIndependentChanges({ tasks: [prior] }, [{ ...op, action: 'create' }])).toBe(false);
});
