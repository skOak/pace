import { managedLearner, recordFamilyEvent } from '@/lib/home-members';
import { scheduleError } from '@/lib/flex';
import { NextResponse } from 'next/server';
import { canManageStudy, guardPlan, StudyProtected } from '@/lib/study-access';
import prisma from '@/lib/prisma';
import { verifyToken } from '@/lib/auth';
import { cookies } from 'next/headers';
import type { Prisma } from '@prisma/client';
import type {
  SyncQueueItem,
  Task,
  Goal,
  ExecutionLog,
  HabitTemplate,
  DailyAnchor,
  GoalComment,
} from '@/lib/types';

export async function POST(req: Request) {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get('auth_token')?.value;

    if (!token) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const payload = await verifyToken(token);
    if (!payload?.uid) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const actor = String(payload.uid);
    const body = await req.json();
    const home = process.env.PACE_DEPLOYMENT === 'home';
    if ((home || body.account) && body.account !== actor)
      return NextResponse.json({ error: '切换账号后请刷新' }, { status: 403 });
    const managing = body.childId !== undefined;
    if (
      managing &&
      (!home || payload.role !== 'HOME_PARENT' || typeof body.childId !== 'string' || !body.childId)
    )
      return NextResponse.json({ error: '不能管理此账号' }, { status: 403 });
    const userId: string = managing ? body.childId : actor;
    const ops: SyncQueueItem[] = body.ops || [];

    if (ops.length === 0) {
      return NextResponse.json({ success: true, count: 0 });
    }

    const applied = await prisma.$transaction(async (tx) => {
      if (managing && !(await canManageStudy(tx, actor, payload.role, userId))) return 'forbidden';
      if (home) {
        if (
          !Number.isSafeInteger(body.revision) ||
          typeof body.batch !== 'string' ||
          body.batch.length > 80 ||
          !body.batch
        )
          return false;
        const result = await tx.homeAccount.updateMany({
          where: {
            userId,
            revision: body.revision,
            ...(managing ? { user: managedLearner(actor) } : {}),
          },
          data: { revision: { increment: 1 }, lastBatch: body.batch },
        });
        if (!result.count) {
          // An acknowledgement may have been lost. Do not replay an applied batch.
          const row = await tx.homeAccount.findUnique({
            where: { userId },
            select: { lastBatch: true, revision: true },
          });
          return row?.lastBatch === body.batch && row?.revision === body.revision + 1;
        }
      }
      for (const op of ops) {
        if (!op.table || !op.action || op.recordId === undefined) continue;

        if (managing && (await guardPlan(tx, userId, op)) === 'booking') {
          const task = op.payload as Task;
          const booked = await tx.task.update({
            where: { userId_local_id: { userId, local_id: Number(op.recordId) } },
            data: { status: task.status, updated_at: new Date(task.updated_at) },
          });
          if (task.status !== 'DEFERRED')
            await recordFamilyEvent(tx, userId, actor, '重新安排', booked.title);
          continue;
        }
        const table = op.table;
        const action = op.action;
        const legacy = op.payload as { status?: number | string } | undefined;
        // Stringify recordId for robust DB lookups where string id is expected
        const stringId = op.recordId.toString();
        // Numeric local id for tasks and execution logs
        const localId = typeof op.recordId === 'number' ? op.recordId : parseInt(stringId, 10);
        // Data normalization for legacy locally cached Numeric enums
        if (legacy && typeof legacy.status === 'number') {
          if (table === 'tasks') {
            const taskEnumMap = ['DRAFT', 'PENDING', 'RUNNING', 'PAUSED', 'COMPLETED', 'EXPIRED'];
            legacy.status = taskEnumMap[legacy.status] || 'DRAFT';
          } else if (table === 'goals') {
            const goalEnumMap = ['ACTIVE', 'DONE', 'ARCHIVED'];
            legacy.status = goalEnumMap[legacy.status] || 'ACTIVE';
          }
        }

        try {
          if (table === 'tasks') {
            const data = op.payload as Task;
            if (action === 'create' || action === 'update') {
              if (home) {
                // Only the family response transaction may confirm a signature.
                const prior = await tx.task.findUnique({
                  where: { userId_local_id: { userId, local_id: localId } },
                  select: { study: true },
                });
                const saved = prior?.study as Task['study'];
                if (prior && action === 'create') throw new StudyProtected();
                if (
                  action === 'create' &&
                  data.template_id &&
                  !data.study?.period &&
                  (await tx.task.findFirst({
                    where: { userId, date: data.date, template_id: data.template_id },
                    select: { id: true },
                  }))
                )
                  throw new StudyProtected();
                const study = { ...(data.study ?? saved) };
                // Only task actions and the family ledger can write these fields.
                delete study.rewarded;
                delete study.actions;
                delete study.extraOf;
                delete study.continuation;
                let provenance = saved;
                if (!prior && data.template_id && study.period?.previousId != null) {
                  const previous = await tx.task.findFirst({
                    where: { userId, template_id: data.template_id, local_id: study.period.previousId, status: 'DEFERRED' },
                    select: { study: true },
                  });
                  provenance = previous?.study as Task['study'];
                }
                if (provenance?.rewarded) study.rewarded = true;
                if (provenance?.actions) study.actions = provenance.actions;
                if (saved?.extraOf != null) study.extraOf = saved.extraOf;
                if (saved?.continuation) study.continuation = saved.continuation;
                delete study.signed;
                delete study.createdBy;
                delete study.parentUsername;
                const author = prior ? saved?.createdBy : managing ? 'parent' : 'child';
                if (author) study.createdBy = author;
                const parentUsername = prior ? saved?.parentUsername : managing ? payload.username : undefined;
                if (author === 'parent' && typeof parentUsername === 'string')
                  study.parentUsername = parentUsername;
                if (saved?.signed) study.signed = true;
                data.study = saved || Object.keys(study).length ? study : undefined;
              }
              const written = await tx.task.upsert({
                where: { userId_local_id: { userId, local_id: localId } },
                create: {
                  local_id: localId,
                  userId,
                  title: data.title || '无标题任务',
                  study: (data.study ?? undefined) as Prisma.InputJsonValue | undefined,
                  is_adjusted: data.is_adjusted,
                  adjustment_reason: data.adjustment_reason,
                  est_time: data.est_time || 0,
                  act_time: data.act_time || 0,
                  status: data.status || 'DRAFT',
                  tags: data.tags || [],
                  is_school_done: !!data.is_school_done,
                  date: data.date || new Date().toISOString().slice(0, 10),
                  created_at: new Date(data.created_at || Date.now()),
                  updated_at: new Date(data.updated_at || Date.now()),
                  description: data.description,
                  difficulty: data.difficulty,
                  confidence: data.confidence,
                  initial_estimated_duration: data.initial_estimated_duration,
                  comments: data.comments,
                  template_id: data.template_id,
                  skip_reason: data.skip_reason,
                  goal_id: data.goal_id,
                  is_session: data.is_session,
                },
                update: {
                  title: data.title,
                  study: (data.study ?? undefined) as Prisma.InputJsonValue | undefined,
                  is_adjusted: data.is_adjusted,
                  adjustment_reason: data.adjustment_reason,
                  est_time: data.est_time,
                  act_time: data.act_time,
                  status: data.status,
                  tags: data.tags,
                  is_school_done: data.is_school_done,
                  date: data.date,
                  updated_at: new Date(data.updated_at || Date.now()),
                  description: data.description,
                  difficulty: data.difficulty,
                  confidence: data.confidence,
                  initial_estimated_duration: data.initial_estimated_duration,
                  comments: data.comments,
                  template_id: data.template_id,
                  skip_reason: data.skip_reason,
                  goal_id: data.goal_id,
                  is_session: data.is_session,
                },
              });
              if (managing)
                await recordFamilyEvent(tx, userId, actor, action === 'create' ? '布置作业' : '修改作业', written.title);
            } else if (action === 'delete') {
              if (managing) {
                const row = await tx.task.findUniqueOrThrow({ where: { userId_local_id: { userId, local_id: localId } } });
                await recordFamilyEvent(tx, userId, actor, '移除作业', row.title);
              }
              await tx.task.deleteMany({
                where: { userId, local_id: localId },
              });
            }
          } else if (table === 'execution_logs') {
            const data = op.payload as ExecutionLog;
            if (action === 'create' || action === 'update') {
              // Must resolve task cloud ID first
              const parentTask = await tx.task.findUnique({
                where: { userId_local_id: { userId, local_id: data.taskId } },
              });
              if (!parentTask) throw Error('任务尚未同步');
              await tx.executionLog.upsert({
                where: { userId_local_id: { userId, local_id: localId } },
                create: {
                  local_id: localId,
                  userId,
                  taskId: parentTask.id,
                  startTime: new Date(data.startTime),
                  endTime: data.endTime ? new Date(data.endTime) : null,
                },
                update: {
                  startTime: new Date(data.startTime),
                  endTime: data.endTime ? new Date(data.endTime) : null,
                },
              });
            } else if (action === 'delete') {
              await tx.executionLog.deleteMany({
                where: { userId, local_id: localId },
              });
            }
          } else if (table === 'daily_anchors') {
            const data = op.payload as DailyAnchor;
            if (action === 'create' || action === 'update') {
              await tx.dailyAnchor.upsert({
                where: { userId_date: { userId, date: data.date || stringId } },
                create: {
                  userId,
                  date: data.date || stringId,
                  start_anchor: data.start_anchor,
                  end_anchor: data.end_anchor,
                },
                update: {
                  start_anchor: data.start_anchor,
                  end_anchor: data.end_anchor,
                },
              });
            } else if (action === 'delete') {
              await tx.dailyAnchor.deleteMany({
                where: { userId, date: stringId },
              });
            }
          } else if (table === 'habit_templates') {
            const data = op.payload as HabitTemplate;
            if (action === 'delete') {
              await tx.habitTemplate.deleteMany({ where: { id: stringId, userId } });
            } else {
              if (data.frequency_type === 'Flexible' && (!data.schedule || scheduleError(data.schedule)))
                throw new StudyProtected();
              const habit = {
                title: data.title,
                estimated_duration: data.estimated_duration,
                tags: data.tags,
                frequency_type: data.frequency_type,
                schedule: data.schedule ?? undefined,
                frequency_rule: data.frequency_rule,
                end_type: data.end_type,
                end_date: data.end_date,
                end_occurrences: data.end_occurrences,
                generated_count: data.generated_count,
                status: data.status,
                description: data.description,
                difficulty: data.difficulty,
                confidence: data.confidence,
              };
              await tx.habitTemplate.upsert({
                where: { id: stringId, userId },
                update: habit,
                create: { ...habit, id: stringId, userId, created_at: new Date(data.created_at) },
              });
            }
          } else if (table === 'goals') {
            const data = op.payload as Goal;
            if (action === 'delete') {
              await tx.goal.deleteMany({ where: { id: stringId, userId } });
            } else {
              const goal = {
                title: data.title,
                description: data.description,
                status: data.status,
                total_estimated_duration: data.total_estimated_duration,
                deadline: data.deadline,
                difficulty: data.difficulty,
                confidence: data.confidence,
                updated_at: data.updated_at,
              };
              await tx.goal.upsert({
                where: { id: stringId, userId },
                update: goal,
                create: { ...goal, id: stringId, userId, created_at: new Date(data.created_at) },
              });
            }
          } else if (table === 'goal_comments') {
            const data = op.payload as GoalComment;
            const where = {
              id: stringId,
              goal: { userId },
              ...(home ? { user_role: managing ? 'parent' : 'child' } : {}),
            };
            if (action === 'delete') {
              await tx.goalComment.deleteMany({ where });
            } else {
              await tx.goal.findUniqueOrThrow({ where: { id: data.goal_id, userId } });
              await tx.goalComment.upsert({
                where,
                update: { content: data.content },
                create: {
                  id: stringId,
                  goal_id: data.goal_id,
                  user_role: home ? (managing ? 'parent' : 'child') : data.user_role,
                  content: data.content,
                  created_at: new Date(data.created_at),
                },
              });
            }
          }
        } catch (opError) {
          console.error(`Failed to process operation on ${table}:`, opError);
          throw opError;
        }
      }
      return true;
    });
    if (applied === 'forbidden') return NextResponse.json({ error: '书桌未关联' }, { status: 403 });
    if (!applied)
      return NextResponse.json(
        { error: '另一台设备已修改作业，请先核对本机数据', retry: true },
        { status: 409 },
      );
    return NextResponse.json({ success: true, count: ops.length });
  } catch (err) {
    if (err instanceof StudyProtected)
      return NextResponse.json({ error: '请保留孩子的学习记录' }, { status: 409 });
    console.error('Incremental Push Error:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
