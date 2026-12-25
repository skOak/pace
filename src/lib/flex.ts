import { type FlexSchedule, type Task, TaskStatus } from './types';
import { openTask } from './study-clock';

export const cycles = { once: '指定区间', week: '每周', fortnight: '每两周', month: '每月' } as const;
const dayMs = 86400000;
// Calendar arithmetic only. Input dates are local YYYY-MM-DD, never UTC instants.
const dayNumber = (day: string) => Date.parse(day + 'T00:00:00Z') / dayMs;
export const shiftDay = (day: string, n: number) =>
  new Date((dayNumber(day) + n) * dayMs).toISOString().slice(0, 10);
const validDay = (day: string) =>
  typeof day === 'string' &&
  /^\d{4}-\d\d-\d\d$/.test(day) &&
  Number.isFinite(dayNumber(day)) &&
  shiftDay(day, 0) === day;
export const weekday = (day: string) => (new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7;

export function defaultFlex(day: string, cycle: FlexSchedule['cycle'] = 'week'): FlexSchedule {
  return {
    cycle,
    start: day,
    ...(cycle === 'once' ? { end: shiftDay(day, 6 - weekday(day)) } : {}),
    target: 1,
    dailyLimit: 1,
  };
}
// A booking that was never started can be moved. Work already done must stay
// inside the plan, including the original pair of weeks for fortnightly plans.
export function planDateLimits(rule: FlexSchedule, rows: Task[], parent: boolean) {
  const unstarted = (t: Task) =>
    (t.status === TaskStatus.PENDING || t.status === TaskStatus.DEFERRED) &&
    t.study?.period &&
    !t.act_time &&
    !t.study.period.priorMinutes &&
    !t.study.pomodoros &&
    !t.study.request &&
    !t.study.signed &&
    !t.comments &&
    !t.is_school_done;
  const history = rows.filter((t) => !unstarted(t));
  const bookings = rows.filter((t) => t.status === TaskStatus.PENDING && unstarted(t));
  const dates = (parent ? history.concat(bookings) : history).map((t) => t.date).sort();
  const first = dates[0];
  const last = dates.at(-1);
  const paired = !!history.length && rule.cycle === 'fortnight';
  const monday = (day: string) => dayNumber(day) - weekday(day);
  const canStart = (day: string) =>
    (!first || day <= first) && (!paired || (monday(day) - monday(rule.start)) % 14 === 0);
  return { first, last, paired, canStart, cycleLocked: history.length > 0, bookings };
}

export function moveStart(rule: FlexSchedule, start: string) {
  // Keep the selected end unless it would precede the new start. In that
  // case move both ends together, keeping the same number of available days.
  if (rule.end && rule.end < start)
    return { ...rule, start, end: shiftDay(start, dayNumber(rule.end) - dayNumber(rule.start)) };
  return { ...rule, start };
}

export function scheduleError(rule: FlexSchedule) {
  if (!rule || !Object.hasOwn(cycles, rule.cycle) || !validDay(rule.start)) return '请选择开始日期';
  if (
    (rule.cycle === 'once' || rule.end != null) &&
    (!rule.end || !validDay(rule.end) || rule.end < rule.start)
  )
    return '结束日期不能早于开始日期';
  if (!Number.isInteger(rule.target) || rule.target < 1 || rule.target > 999)
    return '请填写 1 至 999 次的目标';
  if (!Number.isInteger(rule.dailyLimit) || rule.dailyLimit < 1 || rule.dailyLimit > 99)
    return '每天可安排 1 至 99 次';
  const capacity = { week: 7, fortnight: 14, month: 31, once: Infinity }[rule.cycle];
  const days = rule.end ? dayNumber(rule.end) - dayNumber(rule.start) + 1 : Infinity;
  if (rule.target > Math.min(capacity, days) * rule.dailyLimit)
    return '可用天数不够，请提高每日上限或减少目标次数';
  return '';
}

// Partial first/last cycles never extend beyond the chosen start or end.
export function periodAt(rule: FlexSchedule, day: string) {
  if (scheduleError(rule) || day < rule.start || (rule.end && day > rule.end)) return;
  let from = rule.start;
  let to = rule.end!;
  if (rule.cycle === 'month') {
    from = day.slice(0, 7) + '-01';
    to = shiftDay(shiftDay(from, 32).slice(0, 7) + '-01', -1);
  } else if (rule.cycle === 'week' || rule.cycle === 'fortnight') {
    const size = rule.cycle === 'week' ? 7 : 14;
    const anchor = dayNumber(rule.start) - weekday(rule.start);
    from = shiftDay(day, -((dayNumber(day) - anchor) % size));
    to = shiftDay(from, size - 1);
  }
  return {
    from: from < rule.start ? rule.start : from,
    to: rule.end && rule.end < to ? rule.end : to,
    target: rule.target,
  };
}

type ProgressRow = Pick<Task, 'id' | 'date' | 'status' | 'act_time' | 'study'>;
export function flexProgress<T extends ProgressRow>(rule: FlexSchedule, tasks: T[], day: string) {
  const period = periodAt(rule, day);
  if (!period) return;
  const inPeriod = tasks.filter((t) => t.date >= period.from && t.date <= period.to && t.study?.period);
  const completed = inPeriod.filter((t) => t.status === TaskStatus.COMPLETED);
  const done = completed.length;
  const today = completed.filter((t) => t.date === day).length;
  const assigned = inPeriod.filter((t) => t.date === day && openTask(t));
  const resumed = new Set(inPeriod.map((t) => t.study?.period?.previousId).filter((id) => id != null));
  const carry = inPeriod.find(
    (t) => !resumed.has(t.id!) && (t.status === TaskStatus.DEFERRED || (t.date < day && openTask(t))),
  );
  const invested = (carry?.study?.period?.priorMinutes ?? 0) + (carry?.act_time ?? 0);
  const left = Math.max(0, rule.target - done);
  const daysLeft = dayNumber(period.to) - dayNumber(day);
  const canAdd = left > 0 && !assigned.length && today < rule.dailyLimit;
  const required = Math.max(0, left - daysLeft * rule.dailyLimit);
  const warning =
    required > rule.dailyLimit - today
      ? '剩余天数不足，建议调整计划'
      : required > assigned.length
        ? daysLeft === 0
          ? '今天截止'
          : '今天至少要完成 ' + required + ' 次'
        : '';
  return { period, done, today, assigned, carry, invested, left, daysLeft, canAdd, warning };
}

// A parent may schedule unfinished work, but cannot close a timer or
// dismiss a request that is still open on the child's device.
export function parentBookingBlock(task?: ProgressRow) {
  if (task?.status === TaskStatus.RUNNING) return '请孩子先结束计时';
  if (task?.study?.request) return '请先处理上次的请求';
}

export function flexHistory(rule: FlexSchedule, tasks: Task[], start: string, end: string) {
  let cursor = start < rule.start ? rule.start : start;
  const periods = [];
  const last = rule.archivedOn && rule.archivedOn < end ? rule.archivedOn : end;
  while (cursor <= last) {
    const period = periodAt(rule, cursor);
    if (!period) break;
    const rows = tasks.filter((t) => t.study?.period && t.date >= period.from && t.date <= period.to);
    const target = period.to < end ? (rows[0]?.study?.period?.target ?? period.target) : period.target;
    periods.push({
      ...period,
      target,
      done: rows.filter((t) => t.status === TaskStatus.COMPLETED).length,
      minutes: Math.round(rows.reduce((n, t) => n + t.act_time, 0)),
    });
    if (period.to >= last || period.to < cursor) break;
    cursor = shiftDay(period.to, 1);
  }
  return periods.reverse();
}

// For reports only. Aggregate the segments present in the selected date range.
// Daily logs stay on their original dates. Never persist this derived task.
export function completedInRange(rows: Task[]) {
  const byId = new Map(rows.map((t) => [t.id, t]));
  return rows
    .filter((t) => t.status === TaskStatus.COMPLETED)
    .map((task) => {
      let earliest = task;
      let actual = task.act_time;
      for (;;) {
        const previous = earliest.study?.period?.previousId ?? earliest.study?.continuation?.previousId;
        if (previous == null) break;
        const prior = byId.get(previous);
        if (
          !prior ||
          prior.is_school_done ||
          prior.date >= earliest.date ||
          prior.status !== TaskStatus.DEFERRED ||
          prior.template_id !== task.template_id
        )
          break;
        actual += prior.act_time;
        earliest = prior;
      }
      return earliest === task ? task : { ...task, act_time: actual, est_time: earliest.est_time };
    });
}
