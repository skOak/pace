import type { PrismaClient } from '@prisma/client';
import { afterEach, expect, it, vi } from 'vitest';
import { ensureHomeHabits, startHomeHabits } from '@/lib/home-habits';
import { db, openAccountDatabase } from '@/lib/db';
import { HabitService } from '@/services/habit-service';

const thursday = new Date('2026-12-24T15:00:00');
const daily = {
  id: 'daily',
  title: '百词斩打卡',
  frequency_type: 'Weekly' as const,
  frequency_rule: [1, 2, 3, 4, 5, 6, 7],
  estimated_duration: 15,
  tags: ['英语'],
  status: 'active' as const,
  generated_count: 1,
};

function fixture(userId: string, templates: object[], existing: string[] = []) {
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([{ revision: 5 }]),
    systemConfig: {
      findUnique: vi.fn().mockResolvedValue(null),
      upsert: vi.fn(),
    },
    habitTemplate: {
      findMany: vi.fn().mockResolvedValue(templates),
      update: vi.fn(),
    },
    task: {
      findMany: vi.fn().mockResolvedValue(existing.map((template_id) => ({ template_id }))),
      create: vi.fn(),
    },
    homeAccount: { update: vi.fn(), findMany: vi.fn().mockResolvedValue([{ userId }]) },
  };
  const store = {
    ...tx,
    $transaction: vi.fn(async (fn) => fn(tx)),
  } as unknown as PrismaClient;
  return { store, tx };
}

afterEach(() => {
  vi.useRealTimers();
});

it('家庭服务首次启动只生成今天到期的固定习惯，整批只增加一次版本', async () => {
  const { store, tx } = fixture('one', [
    daily,
    {
      ...daily,
      id: 'month',
      frequency_type: 'Monthly',
      frequency_rule: [24],
      end_type: 'date',
      end_date: '2026-12-24',
    },
    { ...daily, id: 'wrongday', frequency_rule: [7] },
    { ...daily, id: 'paused', status: 'paused' },
    { ...daily, id: 'flex', frequency_type: 'Flexible' },
    { ...daily, id: 'last', end_type: 'occurrences', end_occurrences: 1 },
    { ...daily, id: 'past', end_type: 'date', end_date: '2026-12-23' },
  ]);
  await ensureHomeHabits(store, 'one', thursday);
  await ensureHomeHabits(store, 'one', thursday);
  expect(tx.task.create).toHaveBeenCalledTimes(2);
  expect(tx.task.create.mock.calls[0][0].data).toMatchObject({
    userId: 'one',
    title: daily.title,
    date: '2026-12-24',
    status: 'PENDING',
    act_time: 0,
    est_time: 15,
    template_id: 'daily',
    tags: ['英语'],
  });
  expect(tx.task.create.mock.calls[0][0].data.local_id).toBeLessThan(0);
  expect(tx.task.create.mock.calls[1][0].data.template_id).toBe('month');
  expect(tx.habitTemplate.update.mock.calls.map(([op]) => op.data)).toEqual([
    { generated_count: 2 },
    { generated_count: 2 },
    { status: 'archived' },
    { status: 'archived' },
  ]);
  expect(tx.homeAccount.update).toHaveBeenCalledTimes(1);
  expect(tx.homeAccount.update.mock.calls[0][0].data.revision).toEqual({ increment: 1 });
});

it('已加入、已跳过或已完成都不重复生成，重启后不恢复主动删除的任务', async () => {
  const { store, tx } = fixture('two', [daily], ['daily']);
  await ensureHomeHabits(store, 'two', thursday);
  expect(tx.task.create).not.toHaveBeenCalled();
  expect(tx.habitTemplate.update).not.toHaveBeenCalled();
  expect(tx.homeAccount.update).not.toHaveBeenCalled();
  tx.systemConfig.findUnique.mockResolvedValue({ value: '2026-12-24' });
  await ensureHomeHabits(store, 'three', thursday);
  expect(tx.habitTemplate.findMany).toHaveBeenCalledTimes(1);
});

it('打烊后不新增待办，零点无人打开页面也能生成新一天的任务', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-24T23:59:59'));
  const { store, tx } = fixture('night', [daily]);
  await startHomeHabits(store);
  expect(tx.task.create.mock.calls[0][0].data.status).toBe('EXPIRED');
  await vi.advanceTimersByTimeAsync(1100);
  expect(tx.task.create.mock.calls[1][0].data).toMatchObject({ date: '2026-12-25', status: 'PENDING' });
  expect(tx.homeAccount.findMany).toHaveBeenCalledTimes(2);
});

it('家庭客户端不再自行冷启动生成，手动连点也只记一次', async () => {
  openAccountDatabase('habit-parent', 'habit-child');
  const id = await HabitService.create(daily);
  expect(await HabitService.bootstrapSync('2026-12-24')).toBe(false);
  expect(await db.tasks.count()).toBe(0);
  const template = (await HabitService.getById(id))!;
  const [a, b] = await Promise.all([1, 2].map(() => HabitService.generateTaskForDay(template, '2026-12-24')));
  expect(a).toBe(b);
  expect(await db.tasks.count()).toBe(1);
  expect((await HabitService.getById(id))?.generated_count).toBe(2);
});

it('启动时数据库未就绪，一分钟后重试，失败不占用当天的生成机会', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(thursday);
  const { store, tx } = fixture('retry', [daily]);
  tx.$queryRaw.mockRejectedValueOnce(new Error('offline'));
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await startHomeHabits(store);
    expect(tx.systemConfig.upsert).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60001);
    expect(tx.task.create).toHaveBeenCalledTimes(1);
    expect(tx.systemConfig.upsert).toHaveBeenCalledTimes(1);
  } finally {
    log.mockRestore();
  }
});
