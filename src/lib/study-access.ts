import { guardianAccess } from './home-members';
import type { Prisma } from '@prisma/client';
import { isDeepStrictEqual } from 'node:util';
import { localDay } from './day';
import { flexProgress, parentBookingBlock } from './flex';
import { TaskStatus, type FlexSchedule, type SyncQueueItem, type Task } from './types';

// The authenticated actor never changes. A selected child only scopes learning data.
export async function canManageStudy(
  store: Pick<Prisma.TransactionClient, 'familyLink'>,
  actor: string,
  role: unknown,
  childId: unknown,
) {
  if (role !== 'HOME_PARENT' || typeof childId !== 'string' || !childId || childId === actor) return false;
  return !!(await store.familyLink.findFirst({
    where: { ...guardianAccess(actor), childId, child: { role: 'HOME_CHILD' } },
    select: { childId: true },
  }));
}

export class StudyProtected extends Error {}

// The account revision is locked by the push transaction. Check the actual
// remaining work, never take a previous session or its minutes on trust.
async function bookingProgress(tx: Prisma.TransactionClient, userId: string, id?: string) {
  const now = new Date();
  if (!id || now.getHours() >= 22) throw new StudyProtected();
  const plan = await tx.habitTemplate.findFirst({
    where: { userId, id, frequency_type: 'Flexible', status: 'active' },
    select: { schedule: true },
  });
  if (!plan?.schedule) throw new StudyProtected();
  const rows = await tx.task.findMany({
    where: { userId, template_id: id },
    orderBy: { local_id: 'asc' },
    select: { local_id: true, date: true, status: true, act_time: true, study: true },
  });
  const day = localDay(now);
  const progress = flexProgress(
    plan.schedule as FlexSchedule,
    rows.map((t) => ({
      ...t,
      id: t.local_id,
      status: t.status as TaskStatus,
      study: t.study as Task['study'],
    })),
    day,
  );
  if (!progress?.canAdd || parentBookingBlock(progress.carry)) throw new StudyProtected();
  return { ...progress, day };
}

// Planning a task must never start, end, or rewrite the child's session.
export async function guardPlan(tx: Prisma.TransactionClient, userId: string, op: SyncQueueItem) {
  if (['goals', 'habit_templates', 'goal_comments'].includes(op.table)) return;
  if (op.table !== 'tasks' || !/^-?\d+$/.test(String(op.recordId))) throw new StudyProtected();
  const prior = await tx.task.findUnique({
    where: { userId_local_id: { userId, local_id: Number(op.recordId) } },
    select: {
      status: true,
      act_time: true,
      is_school_done: true,
      study: true,
      date: true,
      comments: true,
      template_id: true,
    },
  });
  const task = op.payload as Task | undefined;
  const study = prior?.study as Task['study'];
  if (op.action === 'create') {
    if (
      prior ||
      !task ||
      task.study?.signed ||
      task.study?.pomodoros ||
      task.is_adjusted ||
      (task.study?.request &&
        !(task.is_school_done && task.study.sign && task.study.request.kind === 'sign')) ||
      (!['PENDING', 'DRAFT'].includes(task.status) &&
        !(task.is_school_done && task.status === 'COMPLETED')) ||
      (!task.is_school_done && task.act_time)
    )
      throw new StudyProtected();
    if (task.study?.period) {
      const { carry, invested, period, day } = await bookingProgress(tx, userId, task.template_id);
      if (
        task.date !== day ||
        task.status !== TaskStatus.PENDING ||
        task.is_school_done ||
        (carry && (carry.date >= day || carry.status !== TaskStatus.DEFERRED)) ||
        !isDeepStrictEqual(task.study.period, {
          ...period,
          ...(carry ? { previousId: carry.id, priorMinutes: invested } : {}),
        })
      )
        throw new StudyProtected();
    }
    return;
  }
  if (
    prior &&
    task &&
    op.action === 'update' &&
    study?.period &&
    (prior.status === 'DEFERRED' || task.status === TaskStatus.DEFERRED)
  ) {
    const { carry, day } = await bookingProgress(tx, userId, task.template_id);
    const reopen =
      prior.date === day &&
      prior.status === 'DEFERRED' &&
      task.status === (prior.act_time > 0 ? TaskStatus.PAUSED : TaskStatus.PENDING);
    const overdue =
      prior.date < day && ['PENDING', 'PAUSED'].includes(prior.status) && task.status === TaskStatus.DEFERRED;
    if (
      (!reopen && !overdue) ||
      carry?.id !== Number(op.recordId) ||
      prior.template_id !== task.template_id ||
      prior.date !== task.date ||
      prior.act_time !== task.act_time ||
      prior.is_school_done ||
      study.signed ||
      !isDeepStrictEqual(study, task.study)
    )
      throw new StudyProtected();
    return 'booking';
  }
  if (!prior || !['DRAFT', 'PENDING', 'PAUSED'].includes(prior.status)) throw new StudyProtected();
  if (op.action === 'delete') {
    if (
      prior.status === 'PAUSED' ||
      prior.act_time ||
      prior.is_school_done ||
      (await tx.executionLog.count({ where: { userId, task: { local_id: Number(op.recordId) } } }))
    )
      throw new StudyProtected();
    return;
  }
  if (
    !task ||
    task.act_time !== prior.act_time ||
    !!task.is_school_done !== prior.is_school_done ||
    (task.status !== prior.status && !(prior.status === 'DRAFT' && task.status === 'PENDING')) ||
    (task.comments ?? null) !== prior.comments ||
    task.study?.signed ||
    (task.study?.pomodoros ?? 0) !== (study?.pomodoros ?? 0) ||
    (prior.status !== 'DRAFT' && task.date !== prior.date) ||
    !isDeepStrictEqual(task.study?.period, study?.period) ||
    !isDeepStrictEqual(task.study?.request ?? null, study?.request ?? null)
  )
    throw new StudyProtected();
}
