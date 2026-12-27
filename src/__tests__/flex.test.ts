import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { db } from '@/lib/db';
import { localDay } from '@/lib/day';
import {
  completedInRange,
  cycleLabel,
  defaultFlex,
  periodAt,
  flexProgress,
  flexHistory,
  moveStart,
  planDateLimits,
  resolveCycleChange,
  scheduleError,
  shiftDay,
} from '@/lib/flex';
import { TaskStatus, type FlexSchedule } from '@/lib/types';
import { bookPlan, savePlan, archivePlan, loadPlans } from '@/services/flex-service';
import { HabitService } from '@/services/habit-service';
import { TaskService } from '@/services/task-service';
import { TaskExecutionService } from '@/services/task-execution-service';
import { operate, readClock, undoFinish } from '@/services/study-service';
import { StatsService } from '@/services/stats-service';

const now = (iso: string) => vi.setSystemTime(new Date(iso));
const base = '2026-12-21'; // Monday
const rule = (patch: Partial<FlexSchedule> = {}) => ({ ...defaultFlex(base), ...patch });
const add = (patch: Partial<FlexSchedule> = {}) =>
  savePlan({ title: '每周练习', minutes: 25, schedule: rule(patch) });
const status = async () => {
  const [{ template, rows }] = await loadPlans();
  return flexProgress(template.schedule, rows, localDay())!;
};
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  now(base + 'T18:00:00');
  await Promise.all([
    db.tasks.clear(),
    db.habit_templates.clear(),
    db.settings.clear(),
    db.daily_anchors.clear(),
    db.execution_logs.clear(),
    db.sync_queue.clear(),
  ]);
});
afterEach(() => {
  vi.useRealTimers();
});
it('从指定日开始，周日结束，下一周从周一开始，月末与闰日按本地日历判断', () => {
  expect(periodAt(rule({ start: '2026-12-23' }), '2026-12-22')).toBeUndefined();
  expect(periodAt(rule({ start: '2026-12-23' }), '2026-12-23')).toMatchObject({
    from: '2026-12-23',
    to: '2026-12-27',
  });
  expect(periodAt(rule(), '2026-12-28')).toMatchObject({ from: '2026-12-28', to: '2027-01-03' });
  expect(periodAt(rule({ cycle: 'fortnight' }), '2027-01-03')).toMatchObject({
    from: base,
    to: '2027-01-03',
  });
  expect(periodAt(rule({ cycle: 'fortnight' }), '2027-01-04')).toMatchObject({
    from: '2027-01-04',
    to: '2027-01-17',
  });
  expect(periodAt(rule({ cycle: 'month' }), '2028-02-03')?.to).toBe('2028-02-29');
  expect(periodAt(rule({ cycle: 'month', end: '2027-01-11' }), '2027-01-03')?.to).toBe('2027-01-11');
});
it('无效日期、缺少期限、次数为零或超出可用天数时不能保存', async () => {
  expect(scheduleError(rule({ start: '2026-02-30' }))).toBeTruthy();
  await expect(add({ cycle: 'once' })).rejects.toThrow();
  await expect(add({ target: 0 })).rejects.toThrow();
  for (const cycleStart of [0, 2.5, 8, NaN]) await expect(add({ cycleStart })).rejects.toThrow('起始日');
  await expect(add({ cycle: 'month', cycleStart: 32 })).rejects.toThrow('起始日');
  await expect(add({ cycle: 'once', end: base, cycleStart: 6 })).rejects.toThrow('起始日');
  await expect(add({ cycleChanges: [{ previous: 1, from: base, next: base }] })).rejects.toThrow('变更记录');
  await expect(add({ cycle: 'once', end: base, target: 2 })).rejects.toThrow();
  await expect(add({ cycle: 'once', end: '2026-12-20' })).rejects.toThrow();
  expect(await db.habit_templates.count()).toBe(0);
});
it('开始日超过原截止日时按原天数顺延，含闰日，长期计划不补截止日', () => {
  const range = rule({ cycle: 'once', end: '2026-12-23' });
  expect(moveStart(range, '2026-12-22').end).toBe('2026-12-23');
  expect(moveStart(range, '2028-02-28').end).toBe('2028-03-01');
  expect(moveStart(rule(), '2027-01-03').end).toBeUndefined();
});

const changeDates = (id: string, patch: Partial<FlexSchedule>) =>
  savePlan({ title: '每周练习', minutes: 25, schedule: rule(patch) }, id);

it('每个计划独立设置起始日，周六开始的练习到周五截止，跨年首尾期只取有效日期', () => {
  const saturday = rule({ cycleStart: 6, start: '2026-12-27', end: '2027-01-11' });
  expect(cycleLabel(saturday)).toBe('每周 · 周六至周五');
  expect(cycleLabel(rule())).toBe('每周 · 周一至周日');
  expect(periodAt(saturday, '2026-12-26')).toBeUndefined();
  expect(periodAt(saturday, '2027-01-12')).toBeUndefined();
  expect(flexHistory(saturday, [], base, '2027-01-13')).toMatchObject([
    { from: '2027-01-09', to: '2027-01-11' },
    { from: '2027-01-02', to: '2027-01-08' },
    { from: '2026-12-27', to: '2027-01-01' },
  ]);
  expect(periodAt(rule(), '2026-12-27')?.to).toBe('2026-12-27');
});

it.each(['week', 'fortnight'] as const)('%s 七个起始日都能连续分期，首日对齐时整期可用', (cycle) => {
  const span = cycle === 'week' ? 7 : 14;
  for (let n = 1; n <= 7; n++) {
    const start = shiftDay(base, n - 1);
    const plan = rule({ cycle, cycleStart: n, start });
    for (const offset of [0, span - 1, span, 2 * span, 10 * span + 3]) {
      const first = shiftDay(start, offset - (offset % span));
      expect(periodAt(plan, shiftDay(start, offset))).toMatchObject({
        from: first,
        to: shiftDay(first, span - 1),
      });
    }
  }
});

it('每月可从指定日期开始，短月与闰年取月末，长月恢复原日期', () => {
  const month = rule({ cycle: 'month', cycleStart: 31 });
  expect(periodAt(month, '2027-02-27')).toMatchObject({ from: '2027-01-31', to: '2027-02-27' });
  expect(periodAt(month, '2027-02-28')).toMatchObject({ from: '2027-02-28', to: '2027-03-30' });
  expect(periodAt(month, '2028-02-29')).toMatchObject({ from: '2028-02-29', to: '2028-03-30' });
  expect(periodAt(month, '2028-04-01')).toMatchObject({ from: '2028-03-31', to: '2028-04-29' });
  expect(periodAt({ ...month, cycleStart: 10 }, '2027-01-05')).toMatchObject({
    from: base,
    to: '2027-01-09',
  });
});

it('周六至周五的进度和放回任务跨周一保留，周五打烊到期，周六重新开放', async () => {
  const id = await add({ cycleStart: 6, target: 2 });
  now('2026-12-26T17:00:00');
  await operate(await bookPlan(id), 'finish');
  now('2026-12-27T17:00:00');
  const task = await bookPlan(id);
  await operate(task, 'start');
  now('2026-12-27T17:05:00');
  await operate(task, 'pause');
  await TaskService.releasePlan(task);
  now('2026-12-28T18:00:00');
  expect(await status()).toMatchObject({ done: 1, invested: 5, daysLeft: 4, canAdd: true });
  now('2027-01-01T18:00:00');
  expect((await status()).warning).toBe('今天截止');
  const booked = await bookPlan(id);
  expect(await db.tasks.get(booked)).toMatchObject({
    est_time: 20,
    study: { period: { from: '2026-12-26', to: '2027-01-01' } },
  });
  now('2027-01-01T22:01:00');
  await TaskExecutionService.expireTodayUnfinishedTasks();
  expect((await db.tasks.get(booked))?.status).toBe(TaskStatus.EXPIRED);
  now('2027-01-02T17:00:00');
  expect(await status()).toMatchObject({ done: 0, invested: 0, daysLeft: 6, canAdd: true });
  expect((await db.tasks.get(await bookPlan(id)))?.est_time).toBe(25);
});

it('已有记录可以更改起始日，保留历史分期和本期进度，下一次重置才开始新周期', async () => {
  const id = await add();
  await operate(await bookPlan(id), 'finish');
  now('2026-12-30T18:00:00');
  const second = await bookPlan(id);
  await operate(second, 'finish');
  const before = await db.tasks.toArray();
  await changeDates(id, { cycleStart: 6 });
  expect(await db.tasks.toArray()).toEqual(before);
  expect(await status()).toMatchObject({
    done: 1,
    canAdd: false,
    period: { from: '2026-12-28', to: '2027-01-01' },
  });
  await changeDates(id, { cycleStart: 7 });
  await changeDates(id, { cycleStart: 6 });
  now('2027-01-02T18:00:00');
  expect(await status()).toMatchObject({
    done: 0,
    canAdd: true,
    period: { from: '2027-01-02', to: '2027-01-08' },
  });
  await changeDates(id, { cycleStart: 3 });
  const [{ template, rows }] = await loadPlans();
  expect(template.schedule.cycleChanges).toHaveLength(2);
  expect(flexHistory(template.schedule, rows, base, '2027-01-06')).toMatchObject([
    { from: '2027-01-06', to: '2027-01-12', done: 0 },
    { from: '2027-01-02', to: '2027-01-05', done: 0 },
    { from: '2026-12-28', to: '2027-01-01', done: 1 },
    { from: base, to: '2026-12-27', done: 1 },
  ]);
});

it('调整周日仍在进行的计划不会把周六以前的进度分出去', () => {
  const changed = resolveCycleChange(rule(), rule({ cycleStart: 6 }), '2026-12-27');
  expect(periodAt(changed, base)).toMatchObject({ from: base, to: '2027-01-01' });
  expect(periodAt(changed, '2026-12-28')).toMatchObject({ from: base, to: '2027-01-01' });
  expect(periodAt(changed, '2027-01-02')).toMatchObject({ from: '2027-01-02', to: '2027-01-08' });
});

it('周六双周计划按周六校验历史分组，可提前两周，不能提前一周', async () => {
  now('2026-12-28T18:00:00');
  const schedule = { cycle: 'fortnight' as const, cycleStart: 6, start: '2026-12-26' };
  const id = await add(schedule);
  await operate(await bookPlan(id), 'finish');
  await expect(changeDates(id, { ...schedule, start: '2026-12-20' })).rejects.toThrow('双周');
  await changeDates(id, { ...schedule, start: '2026-12-12' });
  expect(await status()).toMatchObject({ done: 1, period: { from: '2026-12-26', to: '2027-01-08' } });
});

it('双周中途改周六起算，次期仍满十四天，再改日期不会移动原有分组', () => {
  const plan = rule({ cycle: 'fortnight' });
  const edit = resolveCycleChange(plan, { ...plan, cycleStart: 6 }, '2026-12-24');
  expect(periodAt(edit, '2026-12-26')).toMatchObject({ from: base, to: '2027-01-01' });
  expect(periodAt(edit, '2027-01-02')).toMatchObject({ from: '2027-01-02', to: '2027-01-15' });
  expect(periodAt(moveStart(edit, '2026-12-07'), '2027-01-16')).toMatchObject({
    from: '2027-01-16',
    to: '2027-01-29',
  });
});

it('调整月周期后上一期和过渡期无重叠，短月之后回到指定日期', () => {
  const plan = rule({ cycle: 'month' });
  const edit = resolveCycleChange(plan, { ...plan, cycleStart: 31 }, '2027-01-22');
  expect(flexHistory(edit, [], base, '2027-03-31')).toMatchObject([
    { from: '2027-03-31', to: '2027-04-29' },
    { from: '2027-02-28', to: '2027-03-30' },
    { from: '2027-01-31', to: '2027-02-27' },
    { from: '2027-01-01', to: '2027-01-30' },
    { from: base, to: '2026-12-31' },
  ]);
});

it('孩子推迟未开始的计划时自动放回，放回后可再次改期，未重复创建任务', async () => {
  const id = await add();
  const task = await bookPlan(id);
  const rows = (await loadPlans())[0].rows;
  expect(planDateLimits(rule(), rows, true).canStart('2026-12-22')).toBe(false);
  expect(planDateLimits(rule(), rows, false).canStart('2026-12-22')).toBe(true);
  await changeDates(id, { start: '2026-12-22', end: '2027-01-05' });
  expect(await TaskService.getByDate(base)).toHaveLength(0);
  expect((await db.tasks.get(task))?.status).toBe(TaskStatus.DEFERRED);
  await expect(bookPlan(id)).rejects.toThrow('日期范围');
  await changeDates(id, { start: base, end: undefined });
  expect((await db.habit_templates.get(id))?.schedule?.end).toBeUndefined();
  expect(await bookPlan(id)).toBe(task);
  expect(await db.tasks.count()).toBe(1);
});

it('已有计时或完成记录允许调整日期，但不能排除记录、移动双周边界或改周期', async () => {
  const id = await add({ cycle: 'fortnight' });
  const task = await bookPlan(id);
  await operate(task, 'start');
  await expect(changeDates(id, { cycle: 'fortnight', start: '2026-12-22' })).rejects.toThrow('已有记录');
  now(base + 'T18:06:00');
  await operate(task, 'finish');
  const record = await db.tasks.get(task);
  await expect(changeDates(id, { cycle: 'fortnight', start: '2026-12-14' })).rejects.toThrow('双周');
  await expect(changeDates(id, { cycle: 'week' })).rejects.toThrow('变更周期');
  await expect(
    changeDates(id, { cycle: 'fortnight', start: '2026-12-07', end: '2026-12-20' }),
  ).rejects.toThrow('结束日期');
  await changeDates(id, { cycle: 'fortnight', start: '2026-12-07', end: '2026-12-31' });
  expect(await db.tasks.get(task)).toEqual(record);
  expect((await status()).done).toBe(1);
});

it('有计时片段的放回任务即使显示零分钟也不能被移出区间', async () => {
  const id = await add();
  const taskId = await bookPlan(id);
  await TaskService.releasePlan(taskId);
  await db.execution_logs.add({ taskId, startTime: base + 'T18:00:00', endTime: base + 'T18:00:01' });
  await expect(changeDates(id, { start: '2026-12-22' })).rejects.toThrow('计时记录');
  expect((await status()).period.from).toBe(base);
});

it('专注中延长区间不打断计时，晚间按新截止日结算', async () => {
  const id = await add({ cycle: 'once', end: base });
  const task = await bookPlan(id);
  await operate(task, 'start');
  const clock = await readClock();
  await changeDates(id, { cycle: 'once', end: '2026-12-22' });
  expect(await readClock()).toEqual(clock);
  now(base + 'T18:07:00');
  await operate(task, 'pause');
  now(base + 'T22:01:00');
  await TaskExecutionService.expireTodayUnfinishedTasks();
  expect(await db.tasks.get(task)).toMatchObject({ status: TaskStatus.DEFERRED, act_time: 7 });
  now('2026-12-22T17:00:00');
  expect((await status()).invested).toBe(7);
});

it('区间两端可选，不会自动加入今天或触发固定习惯，过期后不能再加入', async () => {
  const id = await add({ cycle: 'once', start: '2026-12-22', end: '2026-12-24' });
  expect(
    HabitService.shouldGenerateToday((await HabitService.getById(id))!, new Date('2026-12-23T12:00:00')),
  ).toBe(false);
  await expect(bookPlan(id)).rejects.toThrow();
  expect(await db.tasks.count()).toBe(0);
  now('2026-12-22T17:00:00');
  const task = await bookPlan(id);
  await TaskService.releasePlan(task);
  now('2026-12-24T18:00:00');
  expect((await status()).warning).toBe('今天截止');
  await operate(await bookPlan(id), 'finish');
  expect((await status()).done).toBe(1);
  now('2026-12-25T17:00:00');
  await expect(bookPlan(id)).rejects.toThrow();
});
it('连点不重复加入，只有完成才计数，支持撤销和每日上限', async () => {
  const id = await add({ target: 3, dailyLimit: 2 });
  const [a, b] = await Promise.all([bookPlan(id), bookPlan(id)]);
  expect(a).toBe(b);
  await operate(a, 'start');
  expect((await status()).done).toBe(0);
  await expect(TaskService.releasePlan(a)).rejects.toThrow('暂停');
  await operate(a, 'finish');
  await undoFinish(a);
  expect((await status()).done).toBe(0);
  await operate(a, 'finish');
  const c = await bookPlan(id);
  expect(c).not.toBe(a);
  await operate(c, 'finish');
  await expect(bookPlan(id)).rejects.toThrow('上限');
  expect((await status()).done).toBe(2);
  now('2026-12-22T19:00:00');
  await operate(await bookPlan(id), 'finish');
  await expect(bookPlan(id)).rejects.toThrow('目标');
  expect((await status()).left).toBe(0);
});
it('暂停后可放回，当天继续保留累计用时，跨天只排剩余时长，周统计不重复', async () => {
  const id = await add();
  const task = await bookPlan(id);
  await operate(task, 'start');
  now(base + 'T18:05:00');
  await operate(task, 'pause');
  await TaskService.releasePlan(task);
  expect(await readClock()).toBeUndefined();
  expect(await TaskService.dayPlan(base)).toEqual({ tasks: [], previousMinutes: 5 });
  expect(await TaskService.getByDate(base)).toHaveLength(0);
  expect((await StatsService.getDailyStats(base, base))[0].totalTasks).toBe(0);
  expect(await bookPlan(id)).toBe(task);
  expect((await readClock())?.left).toBe(20 * 60000);
  expect((await TaskService.dayPlan(base)).previousMinutes).toBe(0);
  expect((await db.tasks.get(task))?.act_time).toBe(5);
  now(base + 'T22:01:00');
  await TaskExecutionService.expireTodayUnfinishedTasks();
  expect((await db.tasks.get(task))?.status).toBe(TaskStatus.DEFERRED);
  await expect(bookPlan(id)).rejects.toThrow('晚安');
  now('2026-12-22T18:00:00');
  const next = await bookPlan(id);
  expect(await db.tasks.get(next)).toMatchObject({
    est_time: 20,
    act_time: 0,
    study: { period: { priorMinutes: 5 } },
  });
  await operate(next, 'start');
  now('2026-12-22T18:07:00');
  await operate(next, 'finish');
  const [{ template, rows }] = await loadPlans();
  expect(completedInRange(rows)).toMatchObject([{ act_time: 12, est_time: 25 }]);
  expect(completedInRange(rows.filter((t) => t.date === localDay()))).toMatchObject([
    { act_time: 7, est_time: 20 },
  ]);
  expect(flexHistory(template.schedule, rows, base, localDay())[0]).toMatchObject({ done: 1, minutes: 12 });
  expect((await status()).carry).toBeUndefined();
});
it('未在打烊时打开页面，次日按上次截止时间结算，普通任务照常过期', async () => {
  const id = await add();
  const regular = await TaskService.create({ title: '今天交', status: TaskStatus.PENDING });
  const task = await bookPlan(id);
  await operate(task, 'start');
  now('2026-12-22T18:00:00');
  await TaskService.expireOverdueTasks();
  expect(await db.tasks.get(task)).toMatchObject({ status: TaskStatus.DEFERRED, act_time: 25 });
  expect((await db.tasks.get(regular))?.status).toBe(TaskStatus.EXPIRED);
  expect((await status()).invested).toBe(25);
});
it('周末提醒按剩余容量计算，跨周清零，零完成的周也可复盘', async () => {
  const id = await add({ target: 3 });
  now('2026-12-25T18:00:00');
  expect((await status()).warning).toContain('至少');
  now('2026-12-26T18:00:00');
  expect((await status()).warning).toContain('不足');
  now('2026-12-28T18:00:00');
  expect((await status()).left).toBe(3);
  await operate(await bookPlan(id), 'finish');
  const [{ template, rows }] = await loadPlans();
  expect(flexHistory(template.schedule, rows, base, localDay()).map((p) => p.done)).toEqual([1, 0]);
  await archivePlan(id);
  expect(await loadPlans()).toHaveLength(0);
  expect((await loadPlans(true))[0].rows).toHaveLength(1);
});
it('签字练习可以先独立完成，保留签字状态', async () => {
  const id = await add({ sign: true });
  const t = await bookPlan(id);
  await operate(t, 'finish');
  expect((await status()).done).toBe(0);
  await operate(t, 'selfFinish');
  expect((await status()).done).toBe(1);
  expect((await db.tasks.get(t))?.study?.request?.kind).toBe('sign');
});
it('孩子点暂停后切到后台，写入完成时仍以点击时间结算', async () => {
  const id = await add();
  const task = await bookPlan(id);
  await operate(task, 'start');
  now(base + 'T18:06:00');
  const pause = operate(task, 'pause');
  now(base + 'T22:01:00');
  await pause;
  expect((await db.tasks.get(task))?.act_time).toBe(6);
  expect((await readClock())?.left).toBe(19 * 60000);
});
