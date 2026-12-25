import { localDay } from './day';
import { flexProgress } from './flex';
import {
  TaskStatus,
  type FlexSchedule,
  type Task,
  type TaskActionKind,
  type TaskActionRecord,
} from './types';

export const actionName = { later: '改天继续', reopen: '重新开启', repeat: '再做一次' } as const;
export type TaskAction = {
  kind: TaskActionKind;
  day?: string;
  minutes?: number;
  reason?: string;
  confirmed?: boolean;
};
export class ActionError extends Error {}
export class ConfirmationRequired extends ActionError {}
export const fixedTask = (t: Task) => !!t.template_id && !t.study?.period;
export function practiceNote(t: Task) {
  if (t.study?.extraOf != null) return '额外练习';
  const prior = t.study?.period?.priorMinutes ?? t.study?.continuation?.priorMinutes;
  if (prior) return '此前已用 ' + Number(prior.toFixed(1)) + ' 分钟';
  return '';
}
export const remainingEstimate = (t: Task) =>
  t.is_school_done ? fullEstimate(t) : Math.max(1, Math.ceil(t.est_time - t.act_time));
export const fullEstimate = (t: Task) =>
  t.study?.continuation?.originalEstimate ??
  t.study?.actions?.find((a) => a.kind === 'reopen')?.originalEstimate ??
  (t.is_school_done
    ? Math.ceil(t.act_time) || 25
    : Math.floor(t.est_time + (t.study?.period?.priorMinutes ?? 0)) || 25);
export const canPostpone = (t: Task) =>
  !fixedTask(t) &&
  (t.status === TaskStatus.PENDING || t.status === TaskStatus.PAUSED) &&
  !t.study?.request &&
  !t.is_school_done;

// A re-opened session can have its own estimate, distinct from the template.
export function flexMinutes(duration: number, invested: number, carry?: Task) {
  if (carry?.study?.actions?.some((a) => a.kind === 'reopen')) return remainingEstimate(carry);
  return Math.max(1, Math.ceil(duration - invested));
}

type Context = {
  now: Date;
  by: 'parent' | 'child';
  rule?: FlexSchedule;
  rows?: Task[];
};

function validDate(day: string) {
  return (
    typeof day === 'string' && /^\d{4}-\d\d-\d\d$/.test(day) && localDay(new Date(day + 'T12:00:00')) === day
  );
}

// Build the same mutation for the home transaction and the local guest desk.
// Original minutes and log IDs never move between study dates.
export function planTaskAction(source: Task, action: TaskAction, { now, by, rule, rows }: Context) {
  const today = localDay(now);
  const stamp = now.toISOString();
  const { kind } = action;
  const flex = !!source.study?.period;
  const later = kind === 'later';
  const repeat = kind === 'repeat';
  const reopen = kind === 'reopen';
  if (!later && !repeat && !reopen) throw new ActionError('未知操作');
  if (
    source.id == null ||
    source.date > today ||
    (later ? !canPostpone(source) || source.date !== today : source.status !== TaskStatus.COMPLETED)
  )
    throw new ActionError('任务状态已变化，请刷新后重试');
  if (reopen && fixedTask(source) && source.date !== today)
    throw new ActionError('固定习惯只能重新开启当天的打卡');
  if (!later && now.getHours() >= 22) throw new ActionError('今日已打烊，请明天再安排');
  if (reopen && (source.study?.signed || source.study?.rewarded) && action.confirmed !== true)
    throw new ConfirmationRequired('这项任务已有签字或积分，请再次确认');
  const day = later ? (flex ? undefined : action.day) : today;
  if (later && !flex && (!day || !validDate(day) || day <= today))
    throw new ActionError('请选择明天或以后的日期');
  const minutes = action.minutes ?? (repeat ? fullEstimate(source) : remainingEstimate(source));
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440)
    throw new ActionError('请输入 1 至 1440 分钟');
  const progress = flex && rule && rows ? flexProgress(rule, rows, today) : undefined;
  if (flex && !repeat) {
    if (!progress || source.date < progress.period.from || source.date > progress.period.to)
      throw new ActionError('原计划已结束或已跨期，可以选择「再做一次」');
    if (
      reopen &&
      (progress.assigned.length ||
        progress.carry ||
        (source.date !== today && progress.today >= rule!.dailyLimit))
    )
      throw new ActionError('本计划已有未完成的练习或今天已达上限，请先处理当前练习');
  }
  const record: TaskActionRecord = {
    kind,
    at: stamp,
    by,
    from: source.date,
    to: day,
    source: source.id,
    originalEstimate: reopen ? fullEstimate(source) : undefined,
    reason: typeof action.reason === 'string' ? action.reason.trim().slice(0, 200) || undefined : undefined,
    signed: source.study?.signed,
    rewarded: source.study?.rewarded,
  };
  const actions = [...(source.study?.actions ?? []), record];
  const original = { ...source, updated_at: stamp, study: { ...source.study, actions } };
  if (!repeat) {
    delete original.study.request;
    delete original.study.order;
    if (reopen) {
      if (original.study.signed) original.study.sign = true;
      delete original.study.signed;
    }
    // A school entry has an estimated in-school duration, not a home timer.
    // Even today, leave those minutes on the school entry and start at zero.
    if (reopen && source.date === today && !source.is_school_done) {
      original.status = source.act_time > 0 ? TaskStatus.PAUSED : TaskStatus.PENDING;
      original.is_school_done = false;
      if (minutes !== remainingEstimate(source) || source.est_time <= source.act_time)
        original.est_time = Math.floor(source.act_time) + minutes;
      return { original };
    }
    original.status = TaskStatus.DEFERRED;
    if (later && flex) return { original };
  }
  const priorMinutes =
    (source.study?.period?.priorMinutes ?? source.study?.continuation?.priorMinutes ?? 0) +
    (source.is_school_done ? 0 : source.act_time);
  const next: Task = {
    title: source.title,
    tags: source.tags,
    description: source.description,
    difficulty: source.difficulty,
    confidence: source.confidence,
    date: day!,
    created_at: stamp,
    updated_at: stamp,
    est_time: minutes,
    act_time: 0,
    is_school_done: false,
    is_adjusted: false,
    status: TaskStatus.PENDING,
    goal_id: source.goal_id,
    is_session: source.is_session,
    template_id: !repeat && flex ? source.template_id : undefined,
    study: {
      createdBy: by,
      sign: original.study.sign,
      mode: source.study?.mode,
      actions: repeat ? [record] : actions,
      ...(repeat
        ? { extraOf: source.id }
        : {
            rewarded: source.study?.rewarded,
            extraOf: source.study?.extraOf,
            ...(progress
              ? { period: { ...progress.period, previousId: source.id, priorMinutes } }
              : {
                  continuation: {
                    previousId: source.id,
                    priorMinutes,
                    originalEstimate: fullEstimate(source),
                  },
                }),
          }),
    },
  };
  return { original, next };
}
