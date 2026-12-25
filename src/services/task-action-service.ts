import { db, managedChild } from '@/lib/db';
import { SyncService } from '@/lib/sync-service';
import { ConfirmationRequired, planTaskAction, type TaskAction } from '@/lib/task-actions';
import { restoreReturnedClocks } from '@/lib/returned-clock';
import type { Task } from '@/lib/types';
import { TaskService } from './task-service';

export async function applyTaskAction(task: Task, action: TaskAction, account?: string) {
  if (db.name.startsWith('PaceHome-')) {
    if (!account) throw Error('请先登录');
    await SyncService.flush();
    if (await db.sync_queue.count()) throw Error('请等当前修改同步完成后重试');
    const revision = (await db.settings.get('home-revision'))?.value;
    const res = await fetch('/api/sync/task-action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        account,
        childId: managedChild,
        id: task.id,
        updatedAt: task.updated_at,
        revision,
        action,
      }),
    });
    const result = await res.json();
    if (!res.ok && result.confirm) throw new ConfirmationRequired(result.error);
    if (res.ok || res.status === 409) await SyncService.pullHome(account);
    if (!res.ok) throw Error(result.error || '请刷新后重试');
    return;
  }
  await db.transaction(
    'rw',
    [db.tasks, db.habit_templates, db.sync_queue, db.settings, db.execution_logs],
    async () => {
      const source = await db.tasks.get(task.id!);
      if (!source || source.updated_at !== task.updated_at) throw Error('任务已变化，请刷新后重试');
      if (
        await db.execution_logs
          .where('taskId')
          .equals(task.id!)
          .filter((log) => !log.endTime)
          .first()
      )
        throw Error('请先暂停计时');
      const id = source.template_id;
      const template = id && (await db.habit_templates.get(id));
      const { original, next } = planTaskAction(source, action, {
        now: new Date(),
        by: 'child',
        rule: template && template.status === 'active' ? template.schedule : undefined,
        rows: id ? await db.tasks.where('template_id').equals(id).toArray() : undefined,
      });
      await db.tasks.put(original);
      if (next) {
        await TaskService.create(next);
        if (template && next.template_id)
          await db.habit_templates.update(template.id, {
            generated_count: (template.generated_count ?? 0) + 1,
          });
      }
      await restoreReturnedClocks();
    },
  );
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('pace_study_updated'));
}
