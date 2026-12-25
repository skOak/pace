'use client';
import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, PaceDB } from '@/lib/db';
import { TaskStatus, type Task } from '@/lib/types';
import { TaskService } from '@/services/task-service';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/components/providers/AuthProvider';

function portable(t: Task) {
  if (
    !t ||
    typeof t.title !== 'string' ||
    !t.title.trim() ||
    !/^\d{4}-\d{2}-\d{2}$/.test(t.date) ||
    !Object.values(TaskStatus).includes(t.status) ||
    !Array.isArray(t.tags) ||
    !t.tags.every((s) => typeof s === 'string') ||
    !Number.isFinite(t.act_time) ||
    !Number.isFinite(t.est_time)
  )
    throw Error('请使用访客书桌导出的作业文件');
  return {
    title: t.title,
    date: t.date,
    tags: t.tags,
    est_time: t.est_time,
    act_time: t.act_time,
    status: t.status === TaskStatus.RUNNING ? TaskStatus.PAUSED : t.status,
    is_school_done: !!t.is_school_done,
    study: t.study?.sign ? { sign: true } : undefined,
  };
}

export function GuestTasks() {
  const { user, space } = useAuth();
  const [message, setMessage] = useState('');
  const backups = useLiveQuery(
    async () => (user ? db.settings.where('key').startsWith('home-recovery:').primaryKeys() : []),
    [user],
    [],
  );
  async function downloadBackup(key: string) {
    const data = (await db.settings.get(key))?.value;
    if (!data) return;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify({ kind: 'pace-home-tasks', ...data })], { type: 'application/json' }),
    );
    link.download = 'pace-recovery-' + key.slice(14, 24) + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  const count = useLiveQuery(
    async () => {
      const guest = user ? new PaceDB() : db;
      try {
        return await guest.tasks.count();
      } finally {
        if (user) guest.close();
      }
    },
    [user],
    0,
  );
  const read = async () => {
    const guest = user ? new PaceDB() : db;
    try {
      return (await guest.tasks.toArray()).map(portable);
    } finally {
      if (user) guest.close();
    }
  };
  async function transfer(file?: File) {
    try {
      if (file && file.size > 4 * 1024 * 1024) throw Error('文件超过 4 MB');
      const raw = file ? JSON.parse(await file.text()) : null;
      if (file && (!Array.isArray(raw?.tasks) || raw.kind !== 'pace-home-tasks'))
        throw Error('请选择访客书桌导出的作业文件');
      const rows: ReturnType<typeof portable>[] = file ? raw.tasks.map(portable) : await read();
      if (!user) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(
          new Blob([JSON.stringify({ kind: 'pace-home-tasks', tasks: rows })], {
            type: 'application/json',
          }),
        );
        a.download = 'pace-home-tasks.json';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
        return;
      }
      if (!rows.length || rows.length > 1000) throw Error('请选择含 1 至 1000 项作业的访客文件');
      if (
        !confirm(
          '把 ' +
            rows.length +
            ' 项作业复制给「' +
            (space?.selected?.name ?? user.nickname) +
            '」？同日同名作业会跳过，原数据保留。',
        )
      )
        return;
      let added = 0;
      await db.transaction('rw', [db.tasks, db.sync_queue], async () => {
        const key = (t: { date: string; title: string }) => t.date + '|' + t.title;
        const found = new Set((await db.tasks.toArray()).map(key));
        for (const row of rows)
          if (!found.has(key(row))) {
            await TaskService.create(
              space ? { ...row, is_school_done: false, act_time: 0, status: TaskStatus.DRAFT } : row,
            );
            found.add(key(row));
            added++;
          }
      });
      setMessage('已添加 ' + added + ' 项，跳过 ' + (rows.length - added) + ' 项。');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '请检查文件格式');
    }
  }
  if (space && !space.selected) return null;
  if (!user && !count) return null;
  return (
    <>
      {backups.map((key) => (
        <Button key={key} variant="outline" onClick={() => downloadBackup(key)}>
          下载冲突备份 · {new Date(key.slice(14)).toLocaleString()}
        </Button>
      ))}
      <details className="text-sm">
        <summary className="py-3 font-semibold cursor-pointer">
          {user ? '导入访客作业' : '导出访客作业 · ' + count + ' 项'}
        </summary>
        <p className="text-muted-foreground leading-6">
          {space
            ? '将访客作业作为草稿复制到' + space.selected?.name + '的收集箱。原始记录保留。'
            : '只复制标题、日期、标签、状态、用时和签字要求。原作业、资料、计时记录和设置仍留在原书桌。'}
        </p>
        <div className="flex flex-wrap items-center gap-2 mt-2">
          {!!count && (
            <Button variant="outline" className="min-h-11" onClick={() => transfer()}>
              {user ? '复制本机访客作业' : '下载作业文件'}
            </Button>
          )}
          {user && (
            <label className="inline-flex items-center min-h-11 px-3 border rounded-xl font-semibold cursor-pointer">
              选择作业文件
              <input
                type="file"
                className="sr-only"
                accept=".json,application/json"
                onChange={(e) => {
                  const file = e.currentTarget.files?.[0];
                  e.currentTarget.value = '';
                  if (file) void transfer(file);
                }}
              />
            </label>
          )}
        </div>
        {message && (
          <p role="status" className="mt-2">
            {message}
          </p>
        )}
      </details>
    </>
  );
}
