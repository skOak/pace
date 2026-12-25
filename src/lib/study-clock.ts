import { TaskStatus, type Task, type TimerKind } from './types';

export const CLOCK_KEY = 'study-clock-v1';
export const RETURNED_CLOCK_KEY = 'flex-paused-clock-v1';
export const PREF_KEY = 'study-preferences-v1';
export interface StudyPreferences {
  stage: 'primary' | 'junior';
  focus: number;
  rest: number;
  finish: string;
  sound: boolean;
  awake: boolean;
}
export const defaults: StudyPreferences = {
  stage: 'primary',
  focus: 25,
  rest: 5,
  finish: '20:30',
  sound: true,
  awake: true,
};

export interface StudyClock {
  date: string;
  taskId: number;
  mode: TimerKind;
  round: number;
  phase: 'work' | 'rest' | 'timeout';
  left: number; // frozen milliseconds when paused
  duration: number;
  deadline?: number;
  logStart?: string;
  rest: number;
  focus: number;
}

export function displayTime(ms: number) {
  const total = Math.ceil(Math.max(0, ms) / 1000);
  return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
}
export const remaining = (c: StudyClock, now: number) =>
  c.deadline ? Math.max(0, c.deadline - now) : c.left;
export const openTask = (t: Pick<Task, 'status'>) =>
  [TaskStatus.RUNNING, TaskStatus.PENDING, TaskStatus.PAUSED].includes(t.status);

export function ordered(tasks: Task[]) {
  return tasks
    .filter(openTask)
    .sort(
      (a, b) =>
        Number(b.status === TaskStatus.RUNNING) - Number(a.status === TaskStatus.RUNNING) ||
        Number(!!a.study?.request) - Number(!!b.study?.request) ||
        (a.study?.order ?? Infinity) - (b.study?.order ?? Infinity) ||
        Date.parse(a.created_at) - Date.parse(b.created_at) ||
        a.id! - b.id!,
    );
}

export function newClock(
  task: Task,
  prefs: StudyPreferences,
  previous?: StudyClock,
  chosen?: TimerKind,
): StudyClock {
  const mode =
    chosen ??
    task.study?.mode ??
    (/口算|限时|朗读|跟读/.test(task.title)
      ? 'countdown'
      : /整理|收拾/.test(task.title)
        ? 'elapsed'
        : 'pomodoro');
  const duration =
    mode === 'pomodoro' ? prefs.focus * 60000 : Math.max(1, task.est_time - task.act_time) * 60000;
  return {
    taskId: task.id!,
    date: task.date,
    mode,
    round: previous?.date === task.date ? previous.round : 1,
    phase: 'work',
    left: duration,
    duration,
    focus: prefs.focus,
    rest: prefs.rest,
  };
}

export function nextRound(c: StudyClock): StudyClock {
  return {
    ...c,
    phase: 'work',
    round: c.round + 1,
    deadline: undefined,
    logStart: undefined,
    duration: c.focus * 60000,
    left: c.focus * 60000,
  };
}

export function afterDeadline(c: StudyClock, now: number): StudyClock {
  if (!c.deadline || now < c.deadline) return c;
  if (c.phase === 'rest') return nextRound(c);
  if (c.mode === 'countdown')
    return { ...c, phase: 'timeout', left: 0, deadline: undefined, logStart: undefined };
  const duration = c.rest * 60000;
  const rest = {
    ...c,
    phase: 'rest' as const,
    duration,
    left: duration,
    deadline: c.deadline + duration,
    logStart: undefined,
  };
  return rest.deadline > now ? rest : nextRound(rest);
}

export function forecast(tasks: Task[], current: StudyClock | undefined, now: number, activeMs: number) {
  const work = tasks
    .filter((t) => openTask(t) && (!t.study?.request || t.study.request.kind === 'help'))
    .reduce(
      (sum, t) =>
        sum +
        Math.max(0, (t.est_time - t.act_time) * 60000 - (t.status === TaskStatus.RUNNING ? activeMs : 0)),
      0,
    );
  let breaks = 0;
  if (current?.mode === 'pomodoro' && work > 0) {
    const resting = current.phase === 'rest';
    const budget = resting ? current.focus * 60000 : remaining(current, now);
    breaks =
      (resting ? remaining(current, now) : 0) +
      Math.max(0, Math.ceil((work - budget) / (current.focus * 60000))) * current.rest * 60000;
  }
  return { work, breaks, end: new Date(now + work + breaks) };
}
