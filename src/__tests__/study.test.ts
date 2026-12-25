import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { db } from '@/lib/db';
import { TaskService } from '@/services/task-service';
import { operate, readClock, reconcileClock, moveNext, undoFinish } from '@/services/study-service';
import { parseHomework, toTask, validHomework, toggleSchool } from '@/lib/homework';
import { TaskStatus } from '@/lib/types';
import { defaults, forecast, newClock, ordered, remaining } from '@/lib/study-clock';
import { localDay } from '@/lib/day';
import { blankBoard, changeBoard } from '@/lib/family';
import { receive } from '@/services/family-service';
import { SyncService } from '@/lib/sync-service';

const add = (title = '数学', est_time = 40) =>
  TaskService.create({ title, est_time, status: TaskStatus.PENDING });
const pass = (minutes: number) => vi.setSystemTime(new Date(Date.now() + minutes * 60000));
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 20, 19, 10));
  await Promise.all([
    db.tasks.clear(),
    db.settings.clear(),
    db.daily_anchors.clear(),
    db.execution_logs.clear(),
    db.sync_queue.clear(),
  ]);
});
afterEach(() => {
  vi.useRealTimers();
  SyncService.setAccount(null);
});

it('笔记与照片共用科目、跨行括号、用时、标签、签字和校内完成解析', () => {
  const rows = parseHomework(
    '语文：\n1. 写第4单元作文\n（作文草稿本）\n2.\n预习14课 ✓\n数:1. 口算 12分钟 #速算\n英语：订正试卷并签名\n收拾书包 5m',
    [],
    ['课内'],
  );
  expect(rows).toHaveLength(5);
  expect(rows.every(validHomework)).toBe(true);
  expect(rows[0]).toMatchObject({ title: '写第4单元作文（作文草稿本）', tags: ['语文', '课内'] });
  expect(toTask(rows[1])).toMatchObject({ status: 'COMPLETED', est_time: 0, is_school_done: true });
  expect(rows[2]).toMatchObject({ minutes: 12, tags: ['数学', '速算', '课内'] });
  expect(toTask(rows[3]).study?.sign).toBe(true);
  expect(rows[4]).toMatchObject({ tags: ['课内'], minutes: 5 });
});
it('同类作业估时优先尊重手写分钟数，校内完成不参与推荐', async () => {
  for (const [n, minutes] of [14, 18, 99].entries())
    await TaskService.create({
      title: '练习册第' + n + '页',
      act_time: minutes,
      is_school_done: n === 2,
      status: TaskStatus.COMPLETED,
    });
  const history = await db.tasks.toArray();
  expect(parseHomework('练习册第5页', history)[0]).toMatchObject({ minutes: 16, suggested: true });
  expect(parseHomework('练习册第5页 30m', history)[0].minutes).toBe(30);
});

it('暂停、恢复、后台超时按墙上时钟结算，绝不计入休息时间', async () => {
  const id = await add();
  await operate(id, 'start');
  pass(10);
  await operate(id, 'pause');
  pass(2);
  expect((await readClock())?.left).toBe(900000);
  await operate(id, 'start');
  pass(16);
  await Promise.all([reconcileClock(), reconcileClock()]);
  const clock = (await readClock())!;
  expect(clock.phase).toBe('rest');
  expect(remaining(clock, Date.now())).toBe(240000);
  expect((await db.tasks.get(id))?.study?.pomodoros).toBe(1);
  expect(await db.tasks.get(id)).toMatchObject({ act_time: 25, status: 'PAUSED' });
  await operate(id, 'pause');
  pass(10);
  await operate(id, 'start');
  pass(4);
  await reconcileClock();
  expect(await readClock()).toMatchObject({ phase: 'work', left: 1500000, round: 2, deadline: undefined });
  expect(await db.tasks.get(id)).toMatchObject({ act_time: 25, status: 'PAUSED' });
});
it('长时间挂起后不自动开始下一轮，连点开始只建一个片段', async () => {
  const id = await add();
  await Promise.all([operate(id, 'start'), operate(id, 'start')]);
  pass(90);
  await reconcileClock();
  expect(await db.execution_logs.count()).toBe(1);
  expect(await readClock()).toMatchObject({ round: 2, phase: 'work' });
  expect((await db.tasks.get(id))?.act_time).toBe(25);
  expect((await db.tasks.get(id))?.study?.pomodoros).toBe(1);
});
it('本轮做完第一项后，下一项沿用番茄；排到下一项不改变当前计时', async () => {
  const id = await add(),
    second = await add('英语'),
    third = await add('科学');
  await operate(id, 'start');
  pass(6);
  await moveNext(third, id);
  expect(ordered(await db.tasks.toArray()).map((t) => t.id)).toEqual([id, third, second]);
  await operate(id, 'finish');
  expect(await readClock()).toMatchObject({ taskId: third, round: 1, left: 19 * 60000 });
  await operate(third, 'start');
  pass(19);
  await reconcileClock();
  expect(await db.tasks.get(id)).toMatchObject({ act_time: 6, status: 'COMPLETED' });
  expect(await db.tasks.get(third)).toMatchObject({ act_time: 19, status: 'PAUSED' });
});
it('倒计时到期可加时，切到正计时保留真实用时', async () => {
  const id = await add('口算', 10);
  await operate(id, 'start');
  pass(15);
  await reconcileClock();
  expect(await readClock()).toMatchObject({ phase: 'timeout', left: 0 });
  await operate(id, 'extra');
  expect((await readClock())?.left).toBe(300000);
  await operate(id, 'mode', 'elapsed');
  await operate(id, 'start');
  pass(8);
  await operate(id, 'finish');
  expect(await db.tasks.get(id)).toMatchObject({ act_time: 18, status: 'COMPLETED' });
});
it('预计收尾只计算必要的番茄休息，恰好结束不补尾休息', async () => {
  await add('练习', 50);
  const tasks = await db.tasks.toArray();
  const clock = newClock(tasks[0], defaults);
  const result = forecast(tasks, clock, Date.now(), 0);
  expect(result.breaks).toBe(300000);
  expect(result.end.getTime() - Date.now()).toBe(55 * 60000);
});
it('家长发送作业重试不会重复录入，签字前不能由过期的回应完成作业', async () => {
  const board = changeBoard(
    blankBoard(),
    { type: 'assign', day: localDay(), rows: parseHomework('订正并签字') },
    'parent',
  );
  const member = { childId: 'a', name: 'A', revision: 1, board };
  await receive(member);
  await receive(member);
  const [task] = await db.tasks.toArray();
  expect(await db.tasks.count()).toBe(1);
  await operate(task.id!, 'finish');
  const req = (await db.tasks.get(task.id!))!.study!.request!;
  expect(req.kind).toBe('sign');
  await operate(task.id!, 'finish', undefined, 'wrong');
  expect((await db.tasks.get(task.id!))!.status).toBe('PENDING');
  board.tasks = [
    { id: task.id!, title: task.title, request: req, status: task.status, minutes: 0, estimate: 5 },
  ];
  await receive({ ...member, board: changeBoard(board, { type: 'resolve', id: req.id }, 'parent') });
  expect(await db.tasks.get(task.id!)).toMatchObject({ status: 'COMPLETED', study: { signed: true } });
});
it('只有家长能发分、设愿望，重复发分和超额兑换被拒绝', () => {
  let b = blankBoard();
  b.tasks = [{ title: '阅读', id: 1, minutes: 20, estimate: 25, status: TaskStatus.COMPLETED }];
  expect(() => changeBoard(b, { type: 'point', id: 1 }, 'child')).toThrow();
  b = changeBoard(b, { type: 'point', id: 1 }, 'parent');
  expect(() => changeBoard(b, { type: 'point', id: 1 }, 'parent')).toThrow();
  b = changeBoard(b, { type: 'wish', cost: 1, title: '选电影' }, 'parent');
  const id = b.wishes[0].id;
  b = changeBoard(b, { type: 'redeem', id }, 'child');
  expect(b.points).toBe(0);
  expect(() => changeBoard(b, { type: 'redeem', id }, 'child')).toThrow();
  expect(changeBoard(b, { type: 'cancel', id }, 'child').points).toBe(1);
});
it('登录后书桌写入同步队列，包含自增主键和完整更新，不重复安装钩子', async () => {
  SyncService.bootstrapSyncHooks();
  SyncService.bootstrapSyncHooks();
  SyncService.setAccount('child');
  const id = await db.transaction('rw', [db.tasks, db.sync_queue], async () => await add());
  await operate(id, 'start');
  pass(1);
  await operate(id, 'pause');
  const ops = await db.sync_queue.toArray();
  const tasks = ops.filter((t) => t.table === 'tasks');
  expect(tasks.filter((t) => t.action === 'create')).toHaveLength(1);
  expect(tasks.at(-1)?.recordId).toBe(String(id));
  expect(tasks.at(-1)?.payload).toMatchObject({ act_time: 1, status: 'PAUSED', title: '数学' });
  expect(ops.filter((t) => t.table === 'execution_logs')).toHaveLength(2);
});

it('完成后撤销不会在后台继续计时或重复计算', async () => {
  const id = await add();
  await add('历史');
  await operate(id, 'start');
  pass(5);
  await operate(id, 'finish');
  await undoFinish(id);
  expect((await db.tasks.get(id))?.status).toBe('PENDING');
  expect(await readClock()).toMatchObject({ taskId: id, left: 1200000, deadline: undefined });
  pass(1);
  await operate(id, 'start');
  pass(5);
  await operate(id, 'pause');
  expect((await db.tasks.get(id))?.act_time).toBe(10);
});

it('校内完成且需签字的任务不加入预估，孩子可以独立完成学习部分', async () => {
  const id = await TaskService.create(toTask(parseHomework('订正试卷并签名 ✓')[0]));
  const task = (await db.tasks.get(id))!;
  expect(task.study?.request?.kind).toBe('sign');
  expect(task.status).toBe('PENDING');
  expect(forecast([task], undefined, Date.now(), 0).work).toBe(0);
  await operate(id, 'selfFinish');
  expect(await db.tasks.get(id)).toMatchObject({
    status: TaskStatus.COMPLETED,
    is_school_done: true,
    study: { request: task.study!.request },
  });
});

it('孩子可以先完成作业，保留待签字请求，不会代签或中断下一项', async () => {
  const id = await TaskService.create({
    title: '试卷带回签字',
    study: { sign: true },
    status: TaskStatus.PENDING,
  });
  const next = await add('英语');
  await operate(id, 'start');
  pass(9);
  await operate(id, 'finish');
  const request = (await db.tasks.get(id))!.study!.request!;
  await operate(id, 'selfFinish');
  const done = (await db.tasks.get(id))!;
  expect(done).toMatchObject({ status: TaskStatus.COMPLETED, act_time: 9, study: { request } });
  expect(done.study?.signed).toBeFalsy();
  await operate(next, 'start');
  await operate(id, 'finish', undefined, request.id);
  expect(await db.tasks.get(id)).toMatchObject({ study: { signed: true }, act_time: 9 });
  expect((await db.tasks.get(next))?.status).toBe(TaskStatus.RUNNING);
});

it.each(['check', 'help'] as const)('孩子自行解决 %s 后无需等家长回应', async (kind) => {
  const id = await add();
  await operate(id, kind);
  await operate(id, 'selfFinish');
  const done = await db.tasks.get(id);
  expect(done?.status).toBe(TaskStatus.COMPLETED);
  expect(done?.study?.request).toBeUndefined();
  expect(done?.study?.signed).toBeFalsy();
});

it('先求助跳到下一项，家长的答复不能中断孩子的当前计时', async () => {
  const a = await add('计算题'),
    b = await add('语文');
  await operate(a, 'start');
  pass(4);
  await operate(a, 'help');
  const req = (await db.tasks.get(a))!.study!.request!;
  await operate(b, 'start');
  pass(1);
  await operate(a, 'cancelRequest', undefined, req.id);
  expect((await db.tasks.get(b))!.status).toBe('RUNNING');
  expect((await db.tasks.get(a))!.study?.request).toBeUndefined();
  expect(remaining((await readClock())!, Date.now())).toBe(20 * 60000);
});

it('孩子端的偏好按家庭设置更新，保持当前轮到结束', async () => {
  const task = await add();
  await operate(task, 'start');
  pass(5);
  const board = changeBoard(blankBoard(), { type: 'preset', focus: 20, rest: 3 }, 'parent');
  await receive({ name: '家长', revision: 1, childId: 'student', board });
  expect((await readClock())?.focus).toBe(25);
  pass(25);
  await reconcileClock();
  expect(await readClock()).toMatchObject({ round: 2, focus: 20, rest: 3, left: 20 * 60000 });
});

it('本地日期在凌晨仍按当天归类', async () => {
  vi.setSystemTime(new Date(2026, 11, 21, 0, 15));
  const id = await add();
  expect((await db.tasks.get(id))!.date).toBe('2026-12-21');
});

it('校内完成未填时间时不保存估时，保留用户明确写出的分钟数', () => {
  const [blank, explicit] = parseHomework('练习册 ✓\n朗读 8分钟 ✓');
  expect(blank.minutes).toBe(0);
  expect(validHomework(blank)).toBe(true);
  expect(validHomework({...blank,school:false})).toBe(false);
  expect(validHomework({...blank,minutes:-1})).toBe(false);
  expect(toTask(blank)).toMatchObject({act_time:0,est_time:0,is_school_done:true});
  expect(toTask(explicit).act_time).toBe(8);
});

it('切换校内状态时保留两套输入，不复制默认估时和历史推荐',()=>{
  const [pending]=parseHomework('练习册');
  const school=toggleSchool(pending);
  expect(school.minutes).toBe(0);
  expect(toggleSchool(school).minutes).toBe(25);
  const edited=toggleSchool({...school,minutes:7});
  expect(toggleSchool(edited).minutes).toBe(7);
  expect(toggleSchool({...pending,suggested:true,minutes:13}).minutes).toBe(0);
});
