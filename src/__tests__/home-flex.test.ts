import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Prisma } from '@prisma/client';
import { db, openAccountDatabase } from '@/lib/db';
import { completedInRange, defaultFlex, flexProgress } from '@/lib/flex';
import { TaskStatus, type Task } from '@/lib/types';
import { guardPlan, StudyProtected } from '@/lib/study-access';
import { bookPlan, savePlan } from '@/services/flex-service';
import { TaskService } from '@/services/task-service';
import { operate, readClock } from '@/services/study-service';
import { SyncService } from '@/lib/sync-service';

const day = '2026-12-24';
const rule = defaultFlex('2026-12-21');
const set = (date: string) => vi.setSystemTime(new Date(date));
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  set(day + 'T16:00:00');
  openAccountDatabase('p', 'kid');
  await Promise.all(db.tables.map((t) => t.clear()));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function prepare(status: TaskStatus, date = day, minutes = 0) {
  const id = await savePlan({ title: '英语听力', minutes: 25, schedule: rule });
  const key = await TaskService.create({
    title: '英语听力',
    est_time: 25,
    date,
    act_time: minutes,
    status,
    template_id: id,
    study: { period: { from: rule.start, to: '2026-12-27', target: 1 } },
  });
  const task = (await TaskService.getById(key))!;
  return { id, key, task };
}

function guard(prior: Task, payload: Task, action: 'create' | 'update' = 'update') {
  const tx = {
    habitTemplate: { findFirst: async () => ({ schedule: rule }) },
    task: {
      findUnique: async () => (action === 'create' ? null : prior),
      findMany: async () => [{ ...prior, local_id: prior.id }],
    },
  } as unknown as Prisma.TransactionClient;
  return guardPlan(tx, 'kid', {
    action,
    table: 'tasks',
    recordId: payload.id!,
    payload,
    created_at: payload.updated_at,
  });
}

it.each([0, 7])('家长当天重新安排用时 %i 分钟的练习，复用原任务且不能篡改记录', async (minutes) => {
  const { id, key, task } = await prepare(TaskStatus.DEFERRED, day, minutes);
  const [a, b] = await Promise.all([bookPlan(id), bookPlan(id)]);
  expect([a, b]).toEqual([key, key]);
  expect(await db.tasks.count()).toBe(1);
  const updated = (await TaskService.getById(key))!;
  expect(updated).toMatchObject({
    status: minutes ? TaskStatus.PAUSED : TaskStatus.PENDING,
    act_time: minutes,
    study: task.study,
  });
  expect(await readClock()).toBeUndefined();
  await expect(guard(task, updated)).resolves.toBe('booking');
  for (const tamper of [
    { act_time: minutes + 2 },
    { date: '2026-12-25' },
    { status: TaskStatus.RUNNING },
    { status: TaskStatus.COMPLETED },
    { study: { ...task.study, signed: true } },
  ])
    await expect(guard(task, { ...updated, ...tamper })).rejects.toThrow(StudyProtected);
});

it.each([TaskStatus.DEFERRED, TaskStatus.PAUSED, TaskStatus.PENDING])(
  '家长跨天续排 %s 时只安排剩余用时，历史保留且进度不重复',
  async (status) => {
    const minutes = status === TaskStatus.PENDING ? 0 : 7;
    const { id, key, task } = await prepare(status, '2026-12-23', minutes);
    const next = await bookPlan(id);
    const prior = (await TaskService.getById(key))!;
    if (status !== TaskStatus.DEFERRED) await expect(guard(task, prior)).resolves.toBe('booking');
    expect(prior).toMatchObject({ date: task.date, act_time: minutes, status: TaskStatus.DEFERRED });
    const current = (await TaskService.getById(next))!;
    expect(current).toMatchObject({
      date: day,
      est_time: 25 - minutes,
      act_time: 0,
      status: TaskStatus.PENDING,
      study: { period: { previousId: key, priorMinutes: minutes } },
    });
    await expect(guard(prior, current, 'create')).resolves.toBeUndefined();
    await expect(
      guard(
        prior,
        { ...current, study: { period: { ...current.study!.period!, priorMinutes: 200 } } },
        'create',
      ),
    ).rejects.toThrow(StudyProtected);
    const rows = [prior, { ...current, act_time: 6, status: TaskStatus.COMPLETED }];
    expect(completedInRange(rows)).toMatchObject([{ act_time: minutes + 6 }]);
    expect(flexProgress(rule, rows, day)).toMatchObject({ done: 1, left: 0, canAdd: false });
  },
);

it('家长不能结束孩子的计时或重开已完成的练习', async () => {
  const { id, task } = await prepare(TaskStatus.RUNNING, '2026-12-23', 3);
  await expect(bookPlan(id)).rejects.toThrow('计时');
  await expect(guard(task, { ...task, status: TaskStatus.DEFERRED })).rejects.toThrow(StudyProtected);
  expect(await db.tasks.count()).toBe(1);
  const done = await prepare(TaskStatus.COMPLETED);
  await expect(bookPlan(done.id)).rejects.toThrow('目标');
  await expect(guard(done.task, { ...done.task, status: TaskStatus.PENDING })).rejects.toThrow(
    StudyProtected,
  );
});

it('孩子端收到家长当天的重新安排，恢复本机暂停的番茄钟但不启动', async () => {
  openAccountDatabase('kid');
  const id = await savePlan({ title: '听力', minutes: 25, schedule: rule });
  const key = await bookPlan(id);
  await operate(key, 'start');
  set(day + 'T16:07:00');
  await operate(key, 'pause');
  const clock = await readClock();
  await TaskService.releasePlan(key);
  expect(await readClock()).toBeUndefined();
  const task = await db.tasks.get(key);
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      Response.json({
        userId: 'kid',
        revision: 4,
        data: {
          tasks: [{ ...task, status: TaskStatus.PAUSED }],
          habit_templates: await db.habit_templates.toArray(),
          execution_logs: await db.execution_logs.toArray(),
          goals: [],
          goal_comments: [],
          daily_anchors: [],
        },
      }),
    ),
  );
  expect(await SyncService.pullHome('kid')).toBe(true);
  expect(await readClock()).toEqual(clock);
  expect((await readClock())?.left).toBe(18 * 60000);
  expect((await readClock())?.deadline).toBeUndefined();
});

it('重新联网同步家长安排时不会替换孩子正在使用的计时器', async () => {
  openAccountDatabase('other-kid');
  const id = await savePlan({ title: '听力', minutes: 25, schedule: rule });
  const key = await bookPlan(id);
  await operate(key, 'start');
  set(day + 'T16:03:00');
  await operate(key, 'pause');
  await TaskService.releasePlan(key);
  const running = await TaskService.create({ title: '口算', status: TaskStatus.PENDING, est_time: 10 });
  await operate(running, 'start');
  const clock = await readClock();
  const data = {
    tasks: [{ ...(await db.tasks.get(key)), status: TaskStatus.PAUSED }, await db.tasks.get(running)],
    habit_templates: await db.habit_templates.toArray(),
    execution_logs: await db.execution_logs.toArray(),
    goals: [],
    goal_comments: [],
    daily_anchors: [],
  };
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(Response.json({ userId: 'other-kid', revision: 8, data })),
  );
  await expect(SyncService.pullHome('other-kid')).rejects.toThrow('offline');
  expect(await readClock()).toEqual(clock);
  expect(await SyncService.pullHome('other-kid')).toBe(true);
  expect(await readClock()).toEqual(clock);
  expect((await readClock())?.taskId).toBe(running);
  expect((await db.tasks.get(key))?.act_time).toBe(3);
});
