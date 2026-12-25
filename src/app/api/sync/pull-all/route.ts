import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { verifyToken } from '@/lib/auth';
import { canManageStudy } from '@/lib/study-access';
import { ensureHomeHabits } from '@/lib/home-habits';
import prisma from '@/lib/prisma';

export async function GET(req: Request) {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get('auth_token')?.value;

    if (!token) {
      return NextResponse.json({ error: '未经授权' }, { status: 401 });
    }

    const payload = await verifyToken(token);
    if (!payload?.uid) {
      return NextResponse.json({ error: '无效会话' }, { status: 401 });
    }

    const actor = String(payload.uid);
    const target = req.headers.get('x-pace-child');
    if (
      target !== null &&
      (process.env.PACE_DEPLOYMENT !== 'home' ||
        !(await canManageStudy(prisma, actor, payload.role, target)))
    )
      return NextResponse.json({ error: '书桌未关联' }, { status: 403 });
    const userId = target ?? actor;

    const home = process.env.PACE_DEPLOYMENT === 'home';
    // Catch a missed midnight (sleep/restart) before the unchanged shortcut.
    if (home && (target || payload.role === 'HOME_CHILD')) await ensureHomeHabits(prisma, userId);
    const revision = home
      ? (
          await prisma.homeAccount.findUniqueOrThrow({
            where: { userId },
            select: { revision: true },
          })
        ).revision
      : undefined;
    if (home && req.headers.get('x-pace-revision') === String(revision))
      return NextResponse.json({ userId, revision, unchanged: true });
    // Fetch all user data concurrently
    const [tasks, execution_logs, daily_anchors, habit_templates, goals] = await Promise.all([
      prisma.task.findMany({ where: { userId }, omit: { userId: true } }),
      prisma.executionLog.findMany({ where: { userId }, omit: { userId: true } }),
      prisma.dailyAnchor.findMany({ where: { userId }, omit: { userId: true, id: true } }),
      prisma.habitTemplate.findMany({ where: { userId }, omit: { userId: true } }),
      prisma.goal.findMany({
        where: { userId },
        omit: { userId: true },
        include: { comments: true },
      }),
    ]);

    if (
      home &&
      (await prisma.homeAccount.findUniqueOrThrow({ where: { userId }, select: { revision: true } }))
        .revision !== revision
    )
      return NextResponse.json({ error: '数据正在更新' }, { status: 409 });
    if (target && !(await canManageStudy(prisma, actor, payload.role, target)))
      return NextResponse.json({ error: '书桌未关联' }, { status: 403 });
    // Reformat goals to match dexie
    const goal_comments = goals.flatMap((g) => g.comments);
    const formattedGoals = goals.map((g) => ({ ...g, comments: undefined }));
    const localIds = new Map(tasks.map((t) => [t.id, t.local_id]));
    return NextResponse.json({
      success: true,
      ...(home ? { userId, revision } : {}),
      data: {
        tasks: tasks.map(({ local_id, ...rest }) => ({ ...rest, id: local_id })),
        execution_logs: execution_logs.map(({ local_id, ...rest }) => ({
          ...rest,
          id: local_id,
          taskId: localIds.get(rest.taskId),
        })),
        daily_anchors,
        habit_templates,
        goals: formattedGoals,
        goal_comments,
      },
    });
  } catch (error) {
    console.error('Pull all error:', error);
    return NextResponse.json({ error: '加载云端数据失败' }, { status: 500 });
  }
}
