import { db } from '@/lib/db';
import { SyncService } from '@/lib/sync-service';
import { localDay } from '@/lib/day';
import { familyRequest, type Member, type Progress } from '@/lib/family';
import { toTask } from '@/lib/homework';
import { PREF_KEY } from '@/lib/study-clock';
import { TaskStatus } from '@/lib/types';
import { operate, preferences } from './study-service';
import { TaskService } from './task-service';

// Receiving a delivery and recording its id are one local transaction. An
// interrupted acknowledgement can be retried without adding the homework twice.
export async function receive(member: Member) {
  const b = member.board;
  const day = localDay();
  const key = 'desk-received:' + member.childId;
  const received: string[] = [];
  await db.transaction('rw', [db.settings, db.tasks, db.sync_queue], async () => {
    const previous: string[] = (await db.settings.get(key))?.value || [];
    const handled = new Set(previous);
    // Another device may already have saved these tasks but lost the acknowledgement.
    if (b.pending.some((batch) => !handled.has(batch.id))) {
      const pending = new Set(b.pending.map((batch) => batch.id));
      await db.tasks.each((task) => {
        const id = task.study?.deliveryId;
        if (id && pending.has(id)) handled.add(id);
      });
    }
    for (const batch of b.pending) {
      if (!handled.has(batch.id)) {
        for (const row of batch.rows) {
          const task = toTask(row);
          await TaskService.create({
            ...task,
            study: { ...task.study, deliveryId: batch.id },
            date: batch.day < day ? day : batch.day,
          });
        }
        handled.add(batch.id);
      }
      received.push(batch.id);
    }
    if (handled.size !== previous.length) await db.settings.put({ key, value: [...handled] });
    if (b.preset) {
      const presetKey = 'desk-preset:' + member.childId;
      if ((await db.settings.get(presetKey))?.value !== b.preset.id) {
        const prefs = await preferences();
        await db.settings.put({
          key: PREF_KEY,
          value: { ...prefs, focus: b.preset.focus, rest: b.preset.rest },
        });
        await db.settings.put({ key: presetKey, value: b.preset.id });
      }
    }
  });
  for (const item of b.tasks) {
    if (item.request && b.resolved.includes(item.request.id)) {
      await operate(
        item.id,
        item.request.kind === 'help' ? 'cancelRequest' : 'finish',
        undefined,
        item.request.id,
      );
    }
  }
  return received;
}

export async function shareDesk(member: Member, home = false) {
  if (home) {
    await SyncService.flush();
    if (await db.sync_queue.count()) throw Error('还有未同步的修改');
    await SyncService.pullHome(member.childId);
  }
  const received = await receive(member);
  if (home) {
    await SyncService.flush();
    if (await db.sync_queue.count()) throw Error('等待作业保存成功');
  }
  const day = localDay();
  const list = (await TaskService.getByDate(day)).filter(
    (t) => t.status !== TaskStatus.DRAFT && t.status !== TaskStatus.EXPIRED,
  );
  const running = list.find((t) => t.status === TaskStatus.RUNNING);
  const log =
    running &&
    (await db.execution_logs
      .where('taskId')
      .equals(running.id!)
      .filter((l) => !l.endTime)
      .first());
  const tasks: Progress[] = list.map((t) => ({
    id: t.id!,
    title: t.title.slice(0, 300),
    status: t.status,
    estimate: t.est_time,
    minutes: Math.floor(
      t.act_time +
        (t === running && log ? Math.max(0, (Date.now() - Date.parse(log.startTime)) / 60000) : 0),
    ),
    signed: !!t.study?.signed,
    ...(t.study?.request ? { request: t.study.request } : {}),
  }));
  const b = member.board;
  const same =
    tasks.length === b.tasks.length &&
    tasks.every((t, i) => {
      const old = b.tasks[i];
      return (
        t.id === old.id &&
        t.title === old.title &&
        t.status === old.status &&
        t.minutes === old.minutes &&
        t.estimate === old.estimate &&
        t.signed === old.signed &&
        t.request?.id === old.request?.id
      );
    });
  if (!received.length && b.day === day && same) return;
  await familyRequest({
    account: member.childId,
    childId: member.childId,
    revision: member.revision,
    action: { type: 'publish', day, tasks, received },
  });
}
