'use client';
import { useState } from 'react';
import { useAuth } from '@/components/providers/AuthProvider';
import { db, PaceDB } from '@/lib/db';
import { type Task, TaskStatus } from '@/lib/types';
import { TaskService } from '@/services/task-service';
import { Button } from '@/components/ui/button';

export function LegacyTasks() {
  const { user, space } = useAuth();
  const [rows, setRows] = useState<Task[]>([]);
  const [choices, setChoices] = useState<number[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const child = space?.selected;
  if (!child || !user) return null;
  const uid = user.uid;
  async function load() {
    setBusy(true);
    const prior = new PaceDB('PaceHome-' + uid);
    try {
      const response = await fetch('/api/sync/pull-all', { cache: 'no-store' });
      if (!response.ok) throw Error();
      const data = await response.json();
      if (data.userId !== uid) throw Error();
      const tasks = new Map<number, Task>(data.data.tasks.map((t: Task) => [t.id, t]));
      // Include pending edits made on this browser before switching to the new view.
      for (const change of await prior.sync_queue.toArray()) {
        if (change.table !== 'tasks') continue;
        const id = Number(change.recordId);
        if (change.action === 'delete') tasks.delete(id);
        else {
          const t = await prior.tasks.get(id);
          if (t) tasks.set(id, t);
        }
      }
      setRows([...tasks.values()]);
      setChoices([]);
      setMessage(tasks.size ? '' : '没有找到以前的任务。');
    } catch {
      setMessage('暂时无法读取，请稍后再试。');
    } finally {
      prior.close();
      setBusy(false);
    }
  }
  async function copy() {
    if (
      !choices.length ||
      !confirm('复制所选的 ' + choices.length + ' 项到「' + child?.name + '」的收集箱？原任务不会删除。')
    )
      return;
    setBusy(true);
    try {
      let added = 0;
      await db.transaction('rw', [db.tasks, db.sync_queue], async () => {
        const seen = new Set((await db.tasks.toArray()).map((t) => t.study?.migratedFrom));
        for (const t of rows) {
          if (!t.id || !choices.includes(t.id)) continue;
          const source = uid + '-' + t.id;
          if (seen.has(source)) continue;
          await TaskService.create({
            title: t.title,
            tags: t.tags,
            est_time: t.est_time,
            description: t.description,
            status: TaskStatus.DRAFT,
            study: { migratedFrom: source, sign: t.study?.sign },
          });
          added++;
        }
      });
      setMessage('已添加 ' + added + ' 项，跳过 ' + (choices.length - added) + ' 项已复制的任务。');
      setChoices([]);
    } catch {
      setMessage('复制失败，原任务仍然保留。');
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="text-sm">
      <summary className="cursor-pointer py-3 font-semibold">从原家长账号迁移任务</summary>
      <p className="text-muted-foreground leading-6">
        将所选任务作为草稿复制到{child.name}
        的收集箱，保留资料和估时。家长原来的计时和完成记录不会计入孩子的洞察。
      </p>
      <Button className="mt-2" variant="outline" disabled={busy} onClick={load}>
        查看原任务
      </Button>
      {!!rows.length && (
        <>
          <div className="max-h-56 overflow-auto my-2">
            {rows.map((t) => (
              <label key={t.id} className="flex min-h-11 items-center gap-3">
                <input
                  className="size-5 shrink-0 accent-primary"
                  type="checkbox"
                  checked={choices.includes(t.id!)}
                  onChange={(e) =>
                    setChoices(e.target.checked ? [...choices, t.id!] : choices.filter((id) => id !== t.id))
                  }
                />
                <span>
                  {t.date} · {t.title}
                </span>
              </label>
            ))}
          </div>
          <Button disabled={!choices.length || busy} onClick={copy}>
            复制所选任务（{choices.length}）
          </Button>
        </>
      )}
      {message && (
        <p role="status" className="mt-2">
          {message}
        </p>
      )}
    </details>
  );
}
