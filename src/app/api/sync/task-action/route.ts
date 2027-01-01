import { managedLearner, recordFamilyEvent } from '@/lib/home-members';
import { cookies } from 'next/headers';
import { randomInt } from 'node:crypto';
import type { Prisma, Task as StoredTask } from '@prisma/client';
import prisma from '@/lib/prisma';
import { verifyToken } from '@/lib/auth';
import { canManageStudy } from '@/lib/study-access';
import { actionName, planTaskAction, ActionError, ConfirmationRequired } from '@/lib/task-actions';
import type { FlexSchedule, Task } from '@/lib/types';
import type { Board } from '@/lib/family';

const error = (message: string, status = 409, confirm = false) =>
  Response.json({ error: message, confirm }, { status });
const json = (data: object) => JSON.parse(JSON.stringify(data)) as Prisma.InputJsonValue;
function toTask(row: StoredTask): Task {
  return {
    ...row,
    id: row.local_id,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
  } as unknown as Task;
}

// A constrained command, separate from ordinary edits. Clients never supply
// the source's status, time, template, signature, goal or reward balance.
export async function POST(req: Request) {
  if (process.env.PACE_DEPLOYMENT !== 'home') return error('未启用', 404);
  const token = (await cookies()).get('auth_token')?.value;
  const actor = token && (await verifyToken(token));
  if (!actor || typeof actor.uid !== 'string') return error('请先登录', 401);
  const body = await req.json().catch(() => null);
  const uid = actor.uid;
  if (
    body?.account !== uid ||
    !Number.isSafeInteger(body.id) ||
    !Number.isSafeInteger(body.revision) ||
    !body.action
  )
    return error('请核对账号和任务', 400);
  const parent = actor.role === 'HOME_PARENT';
  if (
    parent
      ? !body.childId || typeof body.childId !== 'string'
      : actor.role !== 'HOME_CHILD' || body.childId !== undefined
  )
    return error('没有操作权限', 403);
  const userId = parent ? (body.childId as string) : uid;
  try {
    const result = await prisma.$transaction(async (tx) => {
      if (parent && !(await canManageStudy(tx, uid, actor.role, userId)))
        throw new ActionError('请重新选择已关联的孩子');
      const locked = await tx.homeAccount.updateMany({
        where: {
          userId,
          revision: body.revision,
          ...(parent ? { user: managedLearner(uid) } : {}),
        },
        data: { revision: { increment: 1 }, lastBatch: null },
      });
      if (!locked.count) throw new ActionError('另一台设备刚更新了清单，请刷新后重试');
      const row = await tx.task.findUnique({ where: { userId_local_id: { userId, local_id: body.id } } });
      if (!row || row.updated_at.toISOString() !== body.updatedAt)
        throw new ActionError('任务已变化，请刷新后重试');
      if (
        row.status === 'RUNNING' ||
        (await tx.executionLog.findFirst({ where: { userId, taskId: row.id, endTime: null } }))
      )
        throw new ActionError('请孩子先暂停计时');
      const source = toTask(row);
      // Legacy grants were only stored on the family board.
      const link = await tx.familyLink.findUnique({ where: { childId: userId }, select: { board: true } });
      const board = link?.board as unknown as Board | undefined;
      if (board?.day === source.date && board.granted.includes(row.local_id))
        source.study = { ...source.study, rewarded: true };
      const templateId = source.study?.period && source.template_id;
      const template = templateId
        ? await tx.habitTemplate.findFirst({
            where: { userId, id: templateId, status: 'active', frequency_type: 'Flexible' },
            select: { schedule: true },
          })
        : null;
      const rows =
        template && templateId
          ? (await tx.task.findMany({ where: { userId, template_id: templateId } })).map(toTask)
          : undefined;
      const { original, next } = planTaskAction(source, body.action, {
        by: parent ? 'parent' : 'child',
        now: new Date(),
        rule: template?.schedule as FlexSchedule | undefined,
        rows,
      });
      await tx.task.update({
        where: { id: row.id },
        data: {
          status: original.status,
          est_time: original.est_time,
          study: json(original.study),
          is_school_done: original.is_school_done,
          updated_at: new Date(original.updated_at),
        },
      });
      if (next) {
        const { study, ...values } = next;
        await tx.task.create({
          data: {
            ...values,
            userId,
            local_id: randomInt(-2147483648, 0),
            study: json(parent ? { ...study, parentUsername: actor.username } : study!),
          },
        });
        if (next.template_id)
          await tx.habitTemplate.update({
            where: { id: next.template_id, userId },
            data: { generated_count: { increment: 1 } },
          });
      }
      if (parent) await recordFamilyEvent(tx, userId, uid, actionName[body.action.kind as keyof typeof actionName], row.title);
      return { day: next?.date ?? (original.status === 'DEFERRED' ? null : original.date) };
    });
    return Response.json(result);
  } catch (e) {
    if (e instanceof ActionError) return error(e.message, 409, e instanceof ConfirmationRequired);
    console.error('Task action failed', e);
    return error('安排暂时无法保存，请刷新后重试', 500);
  }
}
