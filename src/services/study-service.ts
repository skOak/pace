import { db } from '@/lib/db';
import {
  CLOCK_KEY,
  PREF_KEY,
  afterDeadline,
  defaults,
  newClock,
  nextRound,
  openTask,
  ordered,
  remaining,
  type StudyClock,
  type StudyPreferences,
} from '@/lib/study-clock';
import { TaskStatus, type TimerKind, type DeskRequest } from '@/lib/types';
import { TaskExecutionService as execution } from './task-execution-service';
import { TaskService } from './task-service';

export async function readClock(): Promise<StudyClock | undefined> {
  return (await db.settings.get(CLOCK_KEY))?.value;
}
export async function preferences(): Promise<StudyPreferences> {
  return { ...defaults, ...(await db.settings.get(PREF_KEY))?.value };
}
const save = (clock: StudyClock) => db.settings.put({ key: CLOCK_KEY, value: clock });
const atomic = <T>(operation: () => Promise<T>) =>
  db.transaction(
    'rw',
    [db.settings, db.tasks, db.execution_logs, db.daily_anchors, db.sync_queue],
    operation,
  );

async function tick(now: number) {
  const clock = await readClock();
  if (!clock) return false;
  const task = await db.tasks.get(clock.taskId);
  if (!task || !openTask(task) || task.date !== clock.date) {
    await db.settings.delete(CLOCK_KEY);
    return false;
  }
  if (clock.logStart) {
    const logs = await db.execution_logs.where('taskId').equals(clock.taskId).toArray();
    const log = logs.find((l) => l.startTime === clock.logStart);
    if (!log || log.endTime || task.status !== TaskStatus.RUNNING) {
      // Stopped or replaced from the regular Today page.
      const stopped = log?.endTime ? Date.parse(log.endTime) : now;
      const frozen = afterDeadline(clock, stopped);
      await save(
        frozen === clock
          ? { ...clock, left: remaining(clock, stopped), deadline: undefined, logStart: undefined }
          : frozen,
      );
      return false;
    }
  }
  let next = afterDeadline(clock, now);
  if (next === clock) return false;
  if (next.round !== clock.round) {
    const prefs = await preferences();
    next = {
      ...next,
      focus: prefs.focus,
      rest: prefs.rest,
      left: prefs.focus * 60000,
      duration: prefs.focus * 60000,
    };
  }
  // A sleeping tablet can miss both the work and rest deadlines.
  if (clock.logStart && clock.mode === 'pomodoro' && clock.phase === 'work')
    await TaskService.update(clock.taskId, {
      study: { ...task.study, pomodoros: (task.study?.pomodoros ?? 0) + 1 },
    });
  if (clock.logStart) await execution.pauseTask(clock.taskId, new Date(clock.deadline!));
  await save(next);
  return true;
}

export function reconcileClock(now = Date.now()) {
  return atomic(async () => await tick(now));
}

type Action =
  | 'start'
  | 'pause'
  | 'finish'
  | 'selfFinish'
  | 'select'
  | 'skip'
  | 'extra'
  | 'less'
  | 'cancelRequest'
  | 'mode'
  | 'help'
  | 'check'
  | 'sign';
export function operate(taskId: number, action: Action, mode?: TimerKind, approved?: string) {
  // A tablet may sleep while IndexedDB is processing a tap. Use the time
  // of the tap for both the countdown and the logged focus interval.
  const now = Date.now();
  return atomic(async () => {
    if ((await tick(now)) && action !== 'finish' && action !== 'selfFinish') return;
    const task = await db.tasks.get(taskId);
    if (!task) return;
    if (
      task.status === TaskStatus.COMPLETED &&
      approved &&
      task.study?.request?.id === approved &&
      action === 'finish'
    ) {
      await TaskService.update(taskId, { study: { ...task.study, signed: true, request: undefined } });
      return;
    }
    if (!openTask(task)) return;
    const prefs = await preferences();
    const previous = await readClock();
    const active = await execution.getRunningTask();
    const same = previous?.taskId === taskId && previous.date === task.date;
    let c =
      same && (active?.id !== taskId || previous.logStart)
        ? previous
        : newClock(task, prefs, previous, active?.id === taskId ? 'elapsed' : undefined);
    const putStudy = (request?: DeskRequest) =>
      TaskService.update(taskId, { study: { ...task.study, request } });
    if (action === 'cancelRequest') {
      if (!approved || approved === task.study?.request?.id) {
        if (task.is_school_done && task.study?.sign)
          await TaskService.update(taskId, {
            is_school_done: false,
            est_time: task.act_time || 5,
            act_time: 0,
          });
        await putStudy();
      }
      return;
    }
    if (approved && approved !== task.study?.request?.id) return;
    if (active && active.id !== taskId && !approved) throw Error('请先暂停当前作业');
    if (action === 'start') {
      if (c.phase === 'timeout') return;
      if (c.phase === 'rest') {
        if (!c.deadline) await save({ ...c, deadline: now + c.left });
        return;
      }
      if (new Date().getHours() >= 22) throw Error('已到晚安时间，明天再继续。');
      if (active) return;
      if (task.study?.request) await putStudy();
      await execution.startTask(taskId);
      const log = (await db.execution_logs.where('taskId').equals(taskId).toArray()).find(
        (l) => !l.endTime,
      );
      if (!log) throw Error('无法启动计时');
      c = {
        ...c,
        logStart: log.startTime,
        deadline: c.mode === 'elapsed' ? undefined : Date.parse(log.startTime) + c.left,
      };
    } else if (action === 'pause') {
      if (active) await execution.pauseTask(taskId, new Date(now));
      c = { ...c, left: remaining(c, now), deadline: undefined, logStart: undefined };
    } else if (action === 'skip') {
      if (c.phase !== 'rest') return;
      c = nextRound({ ...c, focus: prefs.focus, rest: prefs.rest });
    } else if (action === 'mode') {
      if (active || c.phase === 'rest' || !mode) return;
      await TaskService.update(taskId, { study: { ...task.study, mode } });
      c = newClock(task, prefs, c, mode);
    } else if (action === 'extra' || action === 'less') {
      const activeMs = c.logStart ? Math.max(0, now - Date.parse(c.logStart)) : 0;
      const used = Math.ceil(task.act_time + activeMs / 60000);
      const estimate =
        action === 'less' ? Math.max(1, task.est_time - 5) : Math.max(used, task.est_time) + 5;
      if (
        action === 'less' &&
        (estimate < used || (c.mode === 'countdown' && remaining(c, now) <= 300000))
      ) {
        throw Error('已经用掉的时间不能扣减');
      }
      await TaskService.update(taskId, { est_time: estimate });
      if (c.mode === 'countdown') {
        const delta = (action === 'less' ? -5 : 5) * 60000;
        c = {
          ...c,
          phase: 'work',
          duration: c.duration + delta,
          left: c.left + delta,
          deadline: c.deadline && c.deadline + delta,
        };
      }
    } else if (action === 'select') {
      if (active || previous?.phase === 'rest') return;
      if (!same && previous?.mode === 'pomodoro' && previous.date === task.date)
        c = { ...previous, taskId };
    } else {
      const request = action === 'finish' && task.study?.sign && !approved ? 'sign' : action;
      if (request === 'finish' || request === 'selfFinish') {
        await execution.completeTask(taskId, new Date(now));
        if (approved)
          await TaskService.update(taskId, { study: { ...task.study, signed: true, request: undefined } });
      } else {
        if (active) await execution.pauseTask(taskId, new Date(now));
        await putStudy({
          kind: request,
          id: Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
            b.toString(16).padStart(2, '0'),
          ).join(''),
        });
      }
      if ((previous && !same) || (approved && active && active.id !== taskId)) return;
      const next = ordered(await TaskService.getByDate(task.date)).find(
        (t) => t.id !== taskId && !t.study?.request,
      );
      if (!next) {
        await db.settings.delete(CLOCK_KEY);
        return;
      }
      c =
        c.mode === 'pomodoro'
          ? {
              ...c,
              taskId: next.id!,
              left: remaining(c, now),
              deadline: c.phase === 'rest' ? c.deadline : undefined,
              logStart: undefined,
            }
          : newClock(next, prefs, c);
    }
    await save(c);
  });
}

// Undo only the child's own recent completion. Never undo a parent's confirmation.
export function undoFinish(id: number) {
  return atomic(async () => {
    const task = await db.tasks.get(id);
    if (!task || task.status !== TaskStatus.COMPLETED || task.study?.signed || task.study?.rewarded || task.is_school_done) return;
    await TaskService.updateStatus(id, TaskStatus.PENDING);
    const clock = await readClock();
    if ((await execution.getRunningTask()) || clock?.phase === 'rest') return;
    const again =
      clock?.date === task.date && clock.mode === 'pomodoro'
        ? { ...clock, taskId: id, logStart: undefined, deadline: undefined }
        : newClock(task, await preferences(), clock);
    await save(again);
  });
}

export function moveNext(id: number, current: number) {
  return atomic(async () => {
    const task = await db.tasks.get(current);
    if (!task) return;
    const all = ordered(await TaskService.getByDate(task.date));
    const queue = [current, id, ...all.map((t) => t.id!).filter((k) => k !== current && k !== id)];
    for (const t of all) {
      const order = queue.indexOf(t.id!);
      if (order !== t.study?.order) await TaskService.update(t.id!, { study: { ...t.study, order } });
    }
  });
}
