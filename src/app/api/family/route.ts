import { randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { verifyToken } from '@/lib/auth';
import prisma from '@/lib/prisma';
import { blankBoard, changeBoard, type Board } from '@/lib/family';
import { localDay } from '@/lib/day';
import { TaskStatus, type StudyDetails } from '@/lib/types';
import type { Prisma } from '@prisma/client';

const fail = (error: string, status = 400) => Response.json({ error }, { status });
async function identity() {
  if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) return null;
  const token = (await cookies()).get('auth_token')?.value;
  const claims = token && (await verifyToken(token));
  if (!claims || typeof claims.uid !== 'string') return null;
  const user = await prisma.user.findUnique({ where: { uid: claims.uid }, select: { role: true } });
  return user && user.role !== 'BANNED' ? claims.uid : null;
}

const json = (board: Board) => JSON.parse(JSON.stringify(board)) as Prisma.InputJsonValue;
const info = {
  select: {
    nickname: true,
    ...(process.env.PACE_DEPLOYMENT === 'home' ? { homeAccount: { select: { username: true } } } : {}),
  },
};
// The board stores invitations, rewards and pending requests. In home mode the
// source of progress is the learner's saved tasks, even if the desk is closed.
async function todayBoard(raw: Prisma.JsonValue, childId: string): Promise<Board> {
  const board = raw as unknown as Board;
  if (process.env.PACE_DEPLOYMENT !== 'home') return board;
  const day = localDay();
  const rows = await prisma.task.findMany({
    where: { userId: childId, date: day, status: { notIn: ['EXPIRED', 'DRAFT', 'DEFERRED'] } },
    orderBy: { created_at: 'asc' },
    select: {
      local_id: true,
      title: true,
      status: true,
      act_time: true,
      est_time: true,
      study: true,
      logs: { where: { endTime: null }, select: { startTime: true }, take: 1 },
    },
  });
  return {
    ...board,
    day,
    granted: [...new Set([
      ...(board.day === day ? board.granted : []),
      ...rows.filter((t) => (t.study as StudyDetails | null)?.rewarded).map((t) => t.local_id),
    ])],
    tasks: rows.map((t) => {
      const study = t.study as StudyDetails | null;
      const elapsed =
        t.status === 'RUNNING' && t.logs[0]
          ? Math.max(0, Date.now() - t.logs[0].startTime.getTime()) / 60000
          : 0;
      return {
        id: t.local_id,
        title: t.title,
        status: t.status as TaskStatus,
        minutes: Math.round(t.act_time + elapsed),
        estimate: t.est_time,
        request: study?.request,
        signed: !!study?.signed,
      };
    }),
  };
}

export async function GET() {
  const uid = await identity();
  if (!uid) return fail('请先登录', 401);
  const links = await prisma.familyLink.findMany({
    where: { OR: [{ childId: uid }, { parentId: uid }] },
    include: { child: info, parent: info },
  });
  const own = links.find((x) => x.childId === uid);
  return Response.json(
    {
      own: own?.parentId
        ? { childId: uid, name: own.parent?.nickname || '家长', revision: own.revision, board: own.board }
        : null,
      invite: own?.expires && own.expires.getTime() > Date.now() ? own.invite : undefined,
      children: await Promise.all(
        links
          .filter((x) => x.parentId === uid)
          .map(async ({ childId, child, revision, board }) => ({
            childId,
            name: child.nickname || '孩子',
            username: child.homeAccount?.username,
            revision,
            board: await todayBoard(board, childId),
          })),
      ),
    },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}

export async function POST(req: Request) {
  const uid = await identity();
  if (!uid) return fail('请先登录', 401);
  if (!req.headers.get('content-type')?.startsWith('application/json')) return fail('需要 JSON', 415);
  const data = await req.json().catch(() => null);
  if (!data || data.account !== uid) return fail('请刷新账号状态', 403);
  if (process.env.PACE_DEPLOYMENT === 'home' && (data.type === 'invite' || data.type === 'join')) {
    const account = await prisma.homeAccount.findUnique({
      where: { userId: uid },
      select: { user: { select: { role: true } } },
    });
    if (account?.user.role !== (data.type === 'invite' ? 'HOME_CHILD' : 'HOME_PARENT'))
      return fail('账号身份不符', 403);
  }
  if (data.type === 'invite') {
    const invite = randomBytes(8).toString('hex').toUpperCase();
    const expires = new Date(Date.now() + 600000);
    const existing = await prisma.familyLink.findUnique({ where: { childId: uid } });
    if (existing?.parentId) return fail('已关联家长', 409);
    if (existing) {
      const result = await prisma.familyLink.updateMany({
        where: { childId: uid, parentId: null },
        data: { invite, expires },
      });
      if (!result.count) return fail('关联状态已改变', 409);
    } else
      await prisma.familyLink.create({
        data: { childId: uid, invite, expires, board: json(blankBoard()) },
      });
    return Response.json({ invite });
  }
  if (data.type === 'join') {
    if (typeof data.code !== 'string' || !/^[0-9A-F]{16}$/.test(data.code)) return fail('请检查配对码');
    const result = await prisma.familyLink.updateMany({
      where: { invite: data.code, expires: { gt: new Date() }, parentId: null, childId: { not: uid } },
      data: { parentId: uid, invite: null, expires: null, revision: { increment: 1 } },
    });
    if (!result.count) return fail('配对码已失效，或两个设备使用了同一账号');
    return Response.json({ ok: true });
  }
  if (typeof data.childId !== 'string') return fail('未指定书桌');
  const link = await prisma.familyLink.findUnique({ where: { childId: data.childId } });
  if (!link || (link.childId !== uid && link.parentId !== uid)) return fail('没有访问权限', 403);
  const where = { childId: link.childId, parentId: link.parentId, revision: link.revision };
  if (data.type === 'unlink') {
    if (process.env.PACE_DEPLOYMENT === 'home' && link.parentId && link.parentId !== uid)
      return fail('仅家长能解除关联', 403);
    const deleted = await prisma.familyLink.deleteMany({ where });
    return deleted.count ? Response.json({ ok: true }) : fail('请刷新后重试', 409);
  }
  if (!link.parentId || !data.action) return fail('还未配对');
  if (data.revision !== link.revision) return fail('对方刚更新了清单，请刷新后重试', 409);
  let board: Board;
  try {
    board = changeBoard(
      link.parentId === uid ? await todayBoard(link.board, link.childId) : (link.board as unknown as Board),
      data.action,
      link.childId === uid ? 'child' : 'parent',
    );
  } catch {
    return fail('请检查操作权限和内容', 403);
  }
  const stalePoint = new Error('奖励状态已变化');
  const result = await prisma.$transaction(async (tx) => {
    const saved = await tx.familyLink.updateMany({
      where,
      data: { board: json(board), revision: { increment: 1 } },
    });
    if (saved.count && process.env.PACE_DEPLOYMENT === 'home' && data.action.type === 'point') {
      // Keep the grant with the work even after the daily board rolls over.
      const userId = link.childId;
      await tx.homeAccount.update({ where: { userId }, data: { revision: { increment: 1 }, lastBatch: null } });
      const task = await tx.task.findUnique({
        where: { userId_local_id: { userId, local_id: data.action.id } },
      });
      const study = task?.study as StudyDetails | null;
      if (!task || task.date !== localDay() || task.status !== 'COMPLETED' || study?.rewarded)
        throw stalePoint;
      await tx.task.update({ where: { id: task.id }, data: { study: JSON.parse(JSON.stringify({ ...study, rewarded: true })) } });
    }
    if (!saved.count || process.env.PACE_DEPLOYMENT !== 'home' || data.action.type !== 'resolve')
      return saved;
    const item = board.tasks.find((t) => t.request?.id === data.action.id);
    if (!item?.request) return saved;
    const userId = link.childId;
    // Serialize with the learner's sync transaction. A cancelled or replaced
    // request must not modify a running task.
    await tx.homeAccount.update({
      where: { userId },
      data: { revision: { increment: 1 }, lastBatch: null },
    });
    const task = await tx.task.findUnique({ where: { userId_local_id: { userId, local_id: item.id } } });
    const study = task?.study as StudyDetails | null;
    if (!task || task.status === 'RUNNING' || study?.request?.id !== item.request.id) return saved;
    const help = item.request.kind === 'help';
    const needsSignature = item.request.kind === 'check' && study.sign && !study.signed;
    await tx.task.update({
      where: { id: task.id },
      data: {
        status: help ? task.status : 'COMPLETED',
        updated_at: new Date(),
        study: JSON.parse(
          JSON.stringify({
            ...study,
            request: needsSignature ? { kind: 'sign', id: randomBytes(16).toString('hex') } : undefined,
            ...(help || needsSignature ? {} : { signed: true }),
          }),
        ),
      },
    });
    return saved;
  }).catch((err) => {
    if (err === stalePoint) return { count: 0 };
    throw err;
  });
  return result.count ? Response.json({ ok: true }) : fail('清单有新变化，请刷新后重试', 409);
}
