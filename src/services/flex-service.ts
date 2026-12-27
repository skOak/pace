import { db, managedChild } from '@/lib/db';
import { localDay } from '@/lib/day';
import { flexProgress, parentBookingBlock, planDateLimits, resolveCycleChange, scheduleError } from '@/lib/flex';
import { openTask } from '@/lib/study-clock';
import { flexMinutes } from '@/lib/task-actions';
import { restoreReturnedClocks } from '@/lib/returned-clock';
import { type FlexSchedule, type HabitTemplate, TaskStatus } from '@/lib/types';
import { HabitService } from './habit-service';
import { TaskService } from './task-service';

type PlanInput = {
  title: string;
  minutes: number;
  schedule: FlexSchedule;
  tags?: string[];
  description?: string;
};

const write = <T>(fn: () => Promise<T>) =>
  db.transaction('rw', [db.habit_templates, db.tasks, db.sync_queue, db.settings, db.execution_logs], fn);

export async function savePlan(input: PlanInput, id?: string) {
  const { schedule, minutes } = input;
  const error = scheduleError(schedule);
  if (error) throw Error(error);
  if (!input.title.trim() || !Number.isInteger(minutes) || minutes < 1 || minutes > 1440)
    throw Error('请填写名称和 1 至 1440 分钟的估时');
  const data = {
    title: input.title.trim(),
    estimated_duration: minutes,
    schedule,
    tags: input.tags ?? [],
    description: input.description,
  };
  return write(async () => {
    if (!id)
      return HabitService.create({
        ...data,
        frequency_type: 'Flexible',
        frequency_rule: [],
        status: 'active',
        generated_count: 0,
      });
    const existing = await db.habit_templates.get(id);
    if (!existing?.schedule || existing.status !== 'active') throw Error('计划已变更，请刷新');
    const tasks = await db.tasks.where('template_id').equals(id).toArray();
    const limits = planDateLimits(existing.schedule, tasks, !!managedChild);
    const changedCycle = existing.schedule.cycle !== schedule.cycle;
    if (limits.cycleLocked && changedCycle) throw Error('已有执行记录，若要变更周期，请结束此计划后新建');
    if (!limits.canStart(schedule.start))
      throw Error(
        limits.paired ? '请选择包含已有记录且与原双周周期一致的开始日期' : '开始日期不能晚于已有记录或安排',
      );
    if (schedule.end && limits.last && schedule.end < limits.last)
      throw Error('结束日期不能早于已有记录或安排');

    const outside = (date: string) => date < schedule.start || !!(schedule.end && date > schedule.end);
    // An interrupted session may have a log even if its rounded duration is zero.
    const affected = tasks.filter((t) => changedCycle || outside(t.date)).map((t) => t.id!);
    if (affected.length && (await db.execution_logs.where('taskId').anyOf(affected).first()))
      throw Error('请保留已有计时记录的日期和周期');
    const day = localDay();
    if (limits.cycleLocked) data.schedule = resolveCycleChange(existing.schedule, schedule, day);
    const progress = flexProgress(data.schedule, tasks, day);
    if (
      progress &&
      (progress.done + progress.assigned.length > schedule.target ||
        progress.today + progress.assigned.length > schedule.dailyLimit ||
        (progress.carry && progress.done >= schedule.target))
    )
      throw Error('目标次数不能少于已有进度');
    // Return only untouched bookings. Completed tasks, timers and logs are never moved.
    for (const task of limits.bookings) {
      if (outside(task.date)) await TaskService.releasePlan(task.id!);
    }
    await HabitService.update(id, data);
    return id;
  });
}

export function archivePlan(id: string) {
  return write(async () => {
    const item = await db.habit_templates.get(id);
    if (!item?.schedule) return;
    const tasks = await db.tasks.where('template_id').equals(id).toArray();
    if (tasks.some((t) => openTask(t) && t.date >= localDay())) throw Error('请先完成或放回已安排的任务');
    if (tasks.length === 0 && item.schedule.start > localDay()) return db.habit_templates.delete(id);
    await HabitService.update(id, {
      status: 'archived',
      schedule: { ...item.schedule, archivedOn: localDay() },
    });
  });
}

export async function bookPlan(id: string) {
  return write(async () => {
    const day = localDay();
    if (new Date().getHours() >= 22) throw Error('已到晚安时间，明天再安排');
    const plan = await db.habit_templates.get(id);
    if (!plan?.schedule || plan.status !== 'active') throw Error('找不到可用的计划');
    const rule = plan.schedule;
    const rows = await db.tasks.where('template_id').equals(id).toArray();
    const progress = flexProgress(rule, rows, day);
    if (!progress) throw Error('今天不在计划的日期范围内');
    if (progress.assigned.length) return progress.assigned[0].id!;
    if (!progress.canAdd) throw Error('已达到本期目标或每日上限');
    const { carry, period } = progress;
    let invested = progress.invested;
    if (carry && managedChild) {
      const blocked = parentBookingBlock(carry);
      if (blocked) throw Error(blocked);
      // The parent only changes the booking. The child's timer stays local.
      if (carry.date === day) {
        await TaskService.update(carry.id!, {
          status: carry.act_time > 0 ? TaskStatus.PAUSED : TaskStatus.PENDING,
        });
        return carry.id!;
      }
      if (openTask(carry)) await TaskService.update(carry.id!, { status: TaskStatus.DEFERRED });
    } else if (carry && openTask(carry)) {
      await TaskService.releasePlan(carry.id!, 'overdue');
      const closed = await db.tasks.get(carry.id!);
      invested = (closed?.act_time ?? 0) + (closed?.study?.period?.priorMinutes ?? 0);
    }
    if (carry && carry.date === day) {
      await TaskService.update(carry.id!, {
        status: carry.act_time > 0 ? TaskStatus.PAUSED : TaskStatus.PENDING,
        ...(carry.act_time === 0
          ? {
              title: plan.title,
              est_time: flexMinutes(plan.estimated_duration, invested, carry),
              tags: plan.tags,
              description: plan.description,
            }
          : {}),
        study: { ...carry.study, sign: carry.study?.sign || rule.sign, period: { ...carry.study?.period, ...period } },
      });
      await restoreReturnedClocks();
      return carry.id!;
    }
    // Each study day has its own log. Link the continuation so it can't be counted twice.
    const taskId = await TaskService.create({
      title: plan.title,
      est_time: flexMinutes(plan.estimated_duration, invested, carry),
      date: day,
      tags: plan.tags,
      description: plan.description,
      status: TaskStatus.PENDING,
      template_id: id,
      goal_id: rule.goalId,
      is_session: !!rule.goalId,
      study: {
        sign: carry?.study?.sign || rule.sign,
        actions: carry?.study?.actions,
        rewarded: carry?.study?.rewarded,
        period: { ...period, ...(carry ? { previousId: carry.id, priorMinutes: invested } : {}) },
      },
    });
    // A booking also touches the template, so simultaneous bookings on different
    // devices conflict rather than being merged as independent new tasks.
    await db.habit_templates.update(id, { generated_count: (plan.generated_count ?? 0) + 1 });
    return taskId;
  });
}

export type FlexTemplate = HabitTemplate & { schedule: FlexSchedule };
export async function loadPlans(archived = false) {
  const templates = (await db.habit_templates
    .filter((h) => h.frequency_type === 'Flexible' && !!h.schedule && (archived || h.status === 'active'))
    .toArray()) as FlexTemplate[];
  return Promise.all(
    templates.map(async (template) => ({
      template,
      rows: await db.tasks.where('template_id').equals(template.id).toArray(),
    })),
  );
}
