import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { db } from '@/lib/db';
import { completedInRange, defaultFlex, flexProgress, periodAt } from '@/lib/flex';
import {
  canPostpone,
  ConfirmationRequired,
  fullEstimate,
  planTaskAction,
  remainingEstimate,
} from '@/lib/task-actions';
import { TaskStatus, type Task } from '@/lib/types';
import { applyTaskAction } from '@/services/task-action-service';
import { bookPlan, savePlan } from '@/services/flex-service';
import { GoalService } from '@/services/goal-service';
import { operate, readClock, undoFinish } from '@/services/study-service';
import { TaskService } from '@/services/task-service';
import { TaskExecutionService } from '@/services/task-execution-service';

const today = '2026-12-25';
const yesterday = '2026-12-24';
const tomorrow = '2026-12-26';
const at = (day: string, hour = 18) => new Date(day + 'T' + hour + ':00:00');
const context = { now: at(today), by: 'parent' as const };
const done = (patch: Partial<Task> = {}): Task => ({
  id: -2,
  title: '听力',
  date: yesterday,
  tags: ['英语'],
  est_time: 30,
  act_time: 19.5,
  is_school_done: false,
  status: TaskStatus.COMPLETED,
  created_at: at(yesterday).toISOString(),
  updated_at: at(yesterday).toISOString(),
  ...patch,
});

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(at(today));
  await Promise.all([
    db.tasks.clear(),
    db.habit_templates.clear(),
    db.settings.clear(),
    db.execution_logs.clear(),
    db.daily_anchors.clear(),
    db.sync_queue.clear(),
  ]);
});
afterEach(() => {
  vi.useRealTimers();
});

it.each(['once', 'week', 'fortnight', 'month'] as const)(
  '%s 弹性计划重开上一次练习，只撤回一次，原用时留在原日',
  (cycle) => {
    const rule = defaultFlex('2026-12-21', cycle);
    const source = done({ template_id: 'listen', study: { period: periodAt(rule, yesterday) } });
    const { original, next } = planTaskAction(
      source,
      { kind: 'reopen', reason: '  昨天只做一半 ' },
      { ...context, rule, rows: [source] },
    );
    expect(source.status).toBe(TaskStatus.COMPLETED);
    expect(original).toMatchObject({ status: 'DEFERRED', date: yesterday, act_time: 19.5 });
    expect(next).toMatchObject({
      date: today,
      est_time: 11,
      act_time: 0,
      template_id: 'listen',
      study: {
        period: { previousId: -2, priorMinutes: 19.5 },
        actions: [{ kind: 'reopen', by: 'parent', reason: '昨天只做一半' }],
      },
    });
    expect(flexProgress(rule, [original, next!], today)).toMatchObject({
      done: 0,
      canAdd: false,
      carry: undefined,
    });
    const finished = { ...next!, id: 3, status: TaskStatus.COMPLETED, act_time: 10.5 };
    expect(flexProgress(rule, [original, finished], today)?.done).toBe(1);
    expect(completedInRange([original, finished])).toMatchObject([{ est_time: 30, act_time: 30 }]);
    expect(completedInRange([finished])[0].act_time).toBe(10.5);
    expect(fullEstimate(finished)).toBe(30);
  },
);

it('周六起算的计划周一仍可重开周日练习，周六不可再重开上周五的练习', () => {
  const rule = { ...defaultFlex('2026-12-21'), cycleStart: 6 };
  const source = (date: string) => done({ date, template_id: 'a', study: { period: periodAt(rule, date) } });
  const sunday = source('2026-12-27');
  const friday = source('2027-01-01');
  const action = { kind: 'reopen' as const };
  const result = planTaskAction(sunday, action, { ...context, now: at('2026-12-28'), rule, rows: [sunday] });
  expect(result.next?.study?.period).toMatchObject({ from: '2026-12-26', to: '2027-01-01' });
  expect(() =>
    planTaskAction(friday, action, { ...context, now: at('2027-01-02'), rule, rows: [friday] }),
  ).toThrow('跨期');
});

it('跨期或已结束只能独立加练，保留长线目标', () => {
  const rule = defaultFlex('2026-12-14');
  const date = '2026-12-20';
  const source = done({
    date,
    template_id: 't',
    goal_id: 'reading',
    is_session: true,
    study: { period: periodAt(rule, date) },
  });
  const ctx = { ...context, rule, rows: [source] };
  expect(() => planTaskAction(source, { kind: 'reopen' }, ctx)).toThrow('跨期');
  expect(() => planTaskAction(source, { kind: 'reopen' }, context)).toThrow('跨期');
  const { original, next } = planTaskAction(source, { kind: 'repeat' }, ctx);
  expect(original.status).toBe('COMPLETED');
  expect(next).toMatchObject({
    goal_id: 'reading',
    is_session: true,
    est_time: 30,
    act_time: 0,
    study: { extraOf: -2 },
  });
  expect(next?.template_id).toBeUndefined();
  expect(next?.study?.period).toBeUndefined();
});

it('同计划已有安排、放回未做完或已达到当天上限均拒绝重开', () => {
  const rule = { ...defaultFlex(yesterday), target: 2 };
  const source = done({ template_id: 't', study: { period: periodAt(rule, today) } });
  for (const status of [TaskStatus.PENDING, TaskStatus.DEFERRED, TaskStatus.COMPLETED]) {
    const other = { ...source, id: 14, date: today, status };
    expect(() =>
      planTaskAction(source, { kind: 'reopen' }, { ...context, rule, rows: [source, other] }),
    ).toThrow('上限');
  }
});

it('固定习惯仅当天可重新开启，保留原任务和用时，再做一次不增加打卡', () => {
  const old = done({ template_id: 'daily' });
  expect(() => planTaskAction(old, { kind: 'reopen' }, context)).toThrow('当天');
  const { original, next } = planTaskAction(
    { ...old, date: today },
    { kind: 'reopen', minutes: 15 },
    context,
  );
  expect(original).toMatchObject({ id: -2, status: 'PAUSED', act_time: 19.5, template_id: 'daily' });
  expect(remainingEstimate(original)).toBe(15);
  expect(next).toBeUndefined();
  expect(canPostpone(original)).toBe(false);
  expect(planTaskAction(old, { kind: 'repeat' }, context).next?.template_id).toBeUndefined();
});

it('校内完成的时长不混入在家专注时间', async () => {
  const school = done({ date: today, is_school_done: true, act_time: 20, est_time: 0 });
  await db.tasks.put(school);
  await applyTaskAction(school, { kind: 'reopen' });
  expect(await TaskService.dayPlan(today)).toMatchObject({
    previousMinutes: 0,
    tasks: [{ status: 'PENDING', act_time: 0, est_time: 20, is_school_done: false }],
  });
  expect((await db.tasks.get(-2))?.act_time).toBe(20);
});

it('未开始和已暂停的作业可改期，多次顺延后仍按一天一条计时，目标只累计实际投入', async () => {
  const task = done({ date: today, status: TaskStatus.PAUSED, goal_id: 'goal', is_session: true });
  await db.tasks.put(task);
  await applyTaskAction(task, { kind: 'later', day: tomorrow });
  expect(await TaskService.dayPlan(today)).toEqual({ tasks: [], previousMinutes: 19.5 });
  const [part] = await TaskService.getByDate(tomorrow);
  expect(part).toMatchObject({
    act_time: 0,
    est_time: 11,
    goal_id: 'goal',
    study: { continuation: { previousId: -2, priorMinutes: 19.5 }, createdBy: 'child' },
  });
  vi.setSystemTime(at(tomorrow));
  await applyTaskAction(part, { kind: 'later', day: '2026-12-29', minutes: 12 });
  const [last] = await TaskService.getByDate('2026-12-29');
  expect(last.est_time).toBe(12);
  await db.tasks.update(last.id!, { act_time: 7, status: TaskStatus.COMPLETED });
  const tasks = await db.tasks.toArray();
  expect(completedInRange(tasks)).toMatchObject([{ est_time: 30, act_time: 26.5 }]);
  expect(await GoalService.getGoalProgress('goal')).toBe(26.5);
  expect(fullEstimate(last)).toBe(30);
});

it('重开需要确认已签字或已奖励的任务，重新完成后要签字，不能用快速撤销绕过', async () => {
  const source = done({ study: { signed: true, rewarded: true, sign: true } });
  await db.tasks.put(source);
  await expect(applyTaskAction(source, { kind: 'reopen' })).rejects.toBeInstanceOf(ConfirmationRequired);
  expect(await db.tasks.get(-2)).toEqual(source);
  await applyTaskAction(source, { kind: 'reopen', confirmed: true });
  const [next] = await TaskService.getByDate(today);
  expect(next.study?.signed).toBeUndefined();
  expect(next.study?.rewarded).toBe(true);
  await TaskExecutionService.completeTask(next.id!);
  await undoFinish(next.id!);
  expect(await db.tasks.get(next.id!)).toMatchObject({
    status: 'COMPLETED',
    study: { request: { kind: 'sign' }, rewarded: true, actions: [{ signed: true, rewarded: true }] },
  });
  const extra = planTaskAction(source, { kind: 'repeat' }, context).next!;
  expect(extra.study?.signed).toBeUndefined();
  expect(extra.study?.rewarded).toBeUndefined();
});

it('家长和孩子都不能改动正在计时或等待处理的任务，拒绝错误日期和异常时长', () => {
  const task = done({ date: today, status: TaskStatus.PENDING });
  for (const by of ['parent', 'child'] as const) {
    const ctx = { ...context, by };
    for (const day of [yesterday, today, '2026-12-32', '2026-2-1', undefined])
      expect(() => planTaskAction(task, { kind: 'later', day }, ctx)).toThrow('日期');
    for (const minutes of [0, -1, 1.5, 1441, NaN])
      expect(() => planTaskAction(task, { kind: 'later', day: tomorrow, minutes }, ctx)).toThrow('分钟');
    for (const blocked of [
      { ...task, status: TaskStatus.RUNNING },
      { ...task, study: { request: { kind: 'help' as const, id: 'r' } } },
    ])
      expect(() => planTaskAction(blocked, { kind: 'later', day: tomorrow }, ctx)).toThrow('状态');
    expect(() => planTaskAction(done(), { kind: 'repeat' }, { ...ctx, now: at(today, 22) })).toThrow('打烊');
  }
});

it('拒绝时间记录未关闭和使用旧数据重复提交', async () => {
  const task = done();
  await db.tasks.put(task);
  const id = await db.execution_logs.add({ taskId: -2, startTime: at(yesterday).toISOString() });
  await expect(applyTaskAction(task, { kind: 'repeat' })).rejects.toThrow('暂停');
  await db.execution_logs.update(id, { endTime: at(yesterday, 19).toISOString() });
  await applyTaskAction(task, { kind: 'repeat' });
  await expect(applyTaskAction(task, { kind: 'repeat' })).rejects.toThrow('变化');
  expect(await db.tasks.count()).toBe(2);
});

it('暂停后放回计划，同日恢复暂停的番茄钟，跨日保留重开时指定的剩余估时', async () => {
  const template = await savePlan({ title: '阅读', minutes: 30, schedule: defaultFlex(today) });
  const id = await bookPlan(template);
  await operate(id, 'start');
  vi.setSystemTime(new Date(at(today).getTime() + 5 * 60000));
  await operate(id, 'pause');
  const clock = await readClock();
  expect(clock?.taskId).toBe(id);
  await applyTaskAction((await db.tasks.get(id))!, { kind: 'later' });
  expect(await readClock()).toBeUndefined();
  expect(await bookPlan(template)).toBe(id);
  expect(await readClock()).toEqual(clock);
  await operate(id, 'finish');
  await applyTaskAction((await db.tasks.get(id))!, { kind: 'reopen', minutes: 14 });
  await applyTaskAction((await db.tasks.get(id))!, { kind: 'later' });
  vi.setSystemTime(at(tomorrow));
  const nextId = await bookPlan(template);
  expect(await db.tasks.get(nextId)).toMatchObject({
    est_time: 14,
    act_time: 0,
    study: { period: { priorMinutes: 5, previousId: id } },
  });
  expect(await db.execution_logs.count()).toBe(1);
});
