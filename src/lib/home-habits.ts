import { randomInt } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { localDay } from './day';
import { fixedHabitState, fixedHabitTask } from './fixed-habit';

const checked = new Map<string, string>();

// The home web container uses the same local timezone as the family board.
// Run once per learner/day. A restart must not recreate a deliberately removed task.
export async function ensureHomeHabits(store: PrismaClient, userId: string, now = new Date()) {
  const day = localDay(now);
  if (checked.get(userId) === day) return;
  await store.$transaction(async (tx) => {
    // Serialize with both devices' revision-checked uploads, including manual additions.
    const account = await tx.$queryRaw<
      { revision: number }[]
    >`SELECT revision FROM home_accounts WHERE "userId" = ${userId} FOR UPDATE`;
    if (!account.length) return;
    const key = 'home:habits:' + userId;
    if ((await tx.systemConfig.findUnique({ where: { key } }))?.value === day) return;
    const templates = await tx.habitTemplate.findMany({
      where: { userId, status: 'active', frequency_type: { in: ['Weekly', 'Monthly'] } },
    });
    const tasks = await tx.task.findMany({
      where: { userId, date: day, template_id: { not: null } },
      select: { template_id: true },
    });
    const existing = new Set(tasks.map((task) => task.template_id));
    let changed = false;
    for (const template of templates) {
      if (existing.has(template.id)) continue;
      const state = fixedHabitState(template, now);
      if (state === 'ended') {
        await tx.habitTemplate.update({ where: { id: template.id }, data: { status: 'archived' } });
      } else if (state === 'due') {
        await tx.task.create({
          data: {
            ...fixedHabitTask(template, day),
            userId,
            // Negative IDs leave the child's offline auto-increment sequence intact.
            local_id: randomInt(-2147483648, 0),
            act_time: 0,
            is_school_done: false,
            created_at: now,
            updated_at: now,
            status: now.getHours() >= 22 ? 'EXPIRED' : 'PENDING',
          },
        });
        await tx.habitTemplate.update({
          where: { id: template.id },
          data: { generated_count: (template.generated_count ?? 0) + 1 },
        });
      } else continue;
      changed = true;
    }
    if (changed)
      await tx.homeAccount.update({
        where: { userId },
        data: { revision: { increment: 1 }, lastBatch: null },
      });
    await tx.systemConfig.upsert({ where: { key }, create: { key, value: day }, update: { value: day } });
  });
  checked.set(userId, day);
}

export async function startHomeHabits(store: PrismaClient) {
  async function run() {
    const next = new Date();
    next.setHours(24, 0, 0, 0);
    try {
      const learners = await store.homeAccount.findMany({
        where: { user: { role: 'HOME_CHILD' } },
        select: { userId: true },
      });
      for (const { userId } of learners) await ensureHomeHabits(store, userId);
    } catch (error) {
      console.error('家庭习惯生成失败，一分钟后重试', error);
      next.setTime(Math.min(next.getTime(), Date.now() + 60000));
    }
    setTimeout(run, Math.max(1, next.getTime() - Date.now())).unref();
  }
  await run();
}
