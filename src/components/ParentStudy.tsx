'use client';
import { TaskHistory, TaskActions, UpcomingTasks } from './TaskActions';
import { practiceNote } from '@/lib/task-actions';
import { FlexPlanner } from './FlexPlanner';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  BookOpenCheck,
  CheckCircle2,
  Circle,
  Clock3,
  Pencil,
  Timer,
  ArrowUpRight,
  Users,
} from 'lucide-react';
import { useAuth } from './providers/AuthProvider';
import { Button } from './ui/button';
import { AddTaskDialog } from './AddTaskDialog';
import { TaskEditorSheet } from './TaskEditorSheet';
import { TaskDetailWorkbench } from './TaskDetailWorkbench';
import { TaskService } from '@/services/task-service';
import { db } from '@/lib/db';
import { localDay } from '@/lib/day';
import { TaskStatus, type Task } from '@/lib/types';
import { familyRequest, requestNames, type FamilyData } from '@/lib/family';
import { SyncService } from '@/lib/sync-service';
import { ordered } from '@/lib/study-clock';

const card = 'rounded-[24px] bg-card p-5 shadow-soft ring-1 ring-border/60 sm:p-6';
export function ParentStudy({ desk }: { desk: boolean }) {
  const { space, user } = useAuth();
  const learner = space?.selected;
  const [now, setNow] = useState(Date.now);
  const [edit, setEdit] = useState<Task | null>(null);
  const [detail, setDetail] = useState<number>();
  const [error, setError] = useState('');
  const [waiting, setWaiting] = useState(false);
  const day = localDay(new Date(now));
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const data = useLiveQuery(async () => {
    const { tasks, previousMinutes } = await TaskService.dayPlan(day);
    const active = tasks.find((t) => t.status === TaskStatus.RUNNING);
    const log =
      active &&
      (await db.execution_logs
        .where('taskId')
        .equals(active.id!)
        .filter((log) => !log.endTime)
        .first());
    return { tasks, active, log, previousMinutes };
  }, [day]);
  if (!data || !learner || !user) return <p>正在读取学习记录…</p>;
  const { tasks, active, log } = data;
  const completed = tasks.filter((t) => t.status === TaskStatus.COMPLETED);
  const waitingForMe = tasks.filter((t) => t.study?.request);
  const todo = ordered(tasks);
  const list = [...todo, ...completed];
  const duration = (t: Task) =>
    t.act_time + (active === t && log ? Math.max(0, now - Date.parse(log.startTime)) / 60000 : 0);
  const total =
    data.previousMinutes + tasks.filter((t) => !t.is_school_done).reduce((sum, t) => sum + duration(t), 0);
  const left = Math.ceil(
    todo
      .filter((t) => !t.study?.request || t.study.request.kind === 'help')
      .reduce((sum, t) => sum + Math.max(0, t.est_time - duration(t)), 0),
  );
  const estimate = new Date(now + left * 60000).toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const resolve = async (task: Task) => {
    const req = task.study?.request;
    if (!req || waiting) return;
    setWaiting(true);
    setError('');
    try {
      await SyncService.flush();
      const family = await familyRequest<FamilyData>();
      const member = family.children.find((m) => m.childId === learner.childId);
      if (!member) throw Error('书桌已解除关联');
      await familyRequest({
        account: user.uid,
        childId: learner.childId,
        revision: member.revision,
        action: { type: 'resolve', id: req.id },
      });
      await SyncService.pullHome(user.uid);
    } catch {
      setError('作业状态有变化，请稍后再试。');
    } finally {
      setWaiting(false);
    }
  };
  const selected = tasks.find((t) => t.id === detail);
  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="mb-1 text-sm font-semibold text-muted-foreground">
            {new Date(now).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' })} ·
            家长视图
          </p>
          <h1 className="break-all text-3xl font-extrabold">
            {learner.name}的{desk ? '书桌' : '今天'}
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <AddTaskDialog inline />
          <Link
            className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-card px-3 text-sm font-bold shadow-soft"
            href="/family"
          >
            <Users size={17} />
            家庭管理
          </Link>
        </div>
      </header>
      <section className={card + ' space-y-5'}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-sm font-bold text-primary-strong">
              <Timer size={17} />
              {active
                ? '正在专注'
                : !tasks.length
                  ? '今天还没有安排'
                  : !todo.length
                    ? '今日任务已完成'
                    : '接下来'}
            </p>
            <h2 className="mt-2 break-words text-2xl font-extrabold">
              {active?.title ||
                todo[0]?.title ||
                (!tasks.length
                  ? '一起安排今天的作业'
                  : waitingForMe.length
                    ? '还有待回应的请求'
                    : '今天辛苦了！')}
            </h2>
          </div>
          <Link
            className="inline-flex min-h-11 items-center gap-1 text-sm font-bold text-primary-strong"
            href={desk ? '/insights' : '/desk'}
          >
            {desk ? '查看学习洞察' : '查看书桌'}
            <ArrowUpRight size={17} />
          </Link>
        </div>
        <div className="grid grid-cols-3 gap-2 rounded-2xl bg-muted/55 p-3 sm:p-5">
          {[
            [completed.length + '/' + tasks.length, '已完成'],
            [Math.round(total) + ' 分', '在家专注'],
            [left ? estimate : '—', '预计收尾'],
          ].map(([value, label]) => (
            <div key={label} className="text-center">
              <strong className="block text-xl tabular-nums sm:text-2xl">{value}</strong>
              <span className="text-xs text-muted-foreground">{label}</span>
            </div>
          ))}
        </div>
        <p className="text-sm text-muted-foreground">
          {active ? '本项已用 ' + Math.floor(duration(active)) + ' 分钟。' : ''}
          {desk
            ? '计时由孩子控制，收尾时间按剩余估时计算，不含休息。'
            : '添加的作业会同步到孩子的书桌。孩子可自己选择顺序、计时和完成任务。'}
        </p>
      </section>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {!!waitingForMe.length && (
        <section className={card + ' space-y-3'}>
          <h2 className="flex items-center gap-2 font-bold">
            <BookOpenCheck size={20} className="text-sun-strong" />
            需要回应 · {waitingForMe.length}
          </h2>
          {waitingForMe.map((task) => (
            <div key={task.id} className="flex items-center justify-between gap-3">
              <div className="min-w-0 break-words">
                <b>{task.title}</b>
                <p className="text-sm text-muted-foreground">{requestNames[task.study!.request!.kind]}</p>
              </div>
              <Button className="min-h-11" disabled={waiting} onClick={() => void resolve(task)}>
                {task.study!.request!.kind === 'help'
                  ? '已帮助'
                  : task.study!.request!.kind === 'sign'
                    ? '已签字'
                    : '检查通过'}
              </Button>
            </div>
          ))}
        </section>
      )}
      <FlexPlanner />
      <section className={card}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">今日安排 · {tasks.length}</h2>
          <div className="flex flex-wrap items-center gap-3">
            <TaskHistory />
            <Link
              className="inline-flex min-h-11 items-center text-sm font-bold text-primary-strong"
              href="/inbox"
            >
              打开收集箱 →
            </Link>
          </div>
        </div>
        <UpcomingTasks />
        <div className="divide-y divide-border">
          {list.map((task) => {
            const done = task.status === TaskStatus.COMPLETED;
            const status = done
              ? '已完成'
              : active === task
                ? '专注中'
                : task.status === TaskStatus.PAUSED
                  ? '已暂停'
                  : '待开始';
            return (
              <div className="flex items-center gap-3 py-3" key={task.id}>
                {done ? (
                  <CheckCircle2 className="size-5 shrink-0 text-mint-strong" />
                ) : active === task ? (
                  <Clock3 className="size-5 shrink-0 text-primary" />
                ) : (
                  <Circle className="size-5 shrink-0 text-muted-foreground" />
                )}
                <button className="min-h-12 min-w-0 flex-1 text-left" onClick={() => setDetail(task.id)}>
                  <strong className="block break-words">{task.title}</strong>
                  <span className="mt-1 block text-sm text-muted-foreground">
                    {task.is_school_done
                      ? '校内完成 · ' + (task.act_time ? task.act_time + ' 分钟' : '用时未填')
                      : `${status} · 已用 ${Math.round(duration(task))} / 预计 ${task.est_time} 分钟`}
                    {practiceNote(task) && ' · ' + practiceNote(task)}
                    {task.study?.createdBy === 'parent'
                      ? <span className="break-all"> · {task.study.parentUsername ? '@' + task.study.parentUsername + ' 添加' : '家长添加'}</span>
                      : task.study?.createdBy === 'child'
                        ? ' · 自主录入'
                        : ''}
                  </span>
                </button>
                <div className="hidden gap-2 sm:flex">
                  <TaskActions task={task} />
                </div>
                {!done && active !== task && !task.study?.request && (
                  <Button
                    variant="ghost"
                    className="min-h-11"
                    onClick={() => setEdit(task)}
                    aria-label={'编辑' + task.title}
                  >
                    <Pencil size={17} />
                  </Button>
                )}
              </div>
            );
          })}
          {!list.length && (
            <p className="pb-4 text-sm text-muted-foreground">
              用上方「录入」粘贴作业清单，也可以拍照或手动填写。
            </p>
          )}
        </div>
      </section>
      <TaskEditorSheet
        task={edit}
        open={!!edit}
        onOpenChange={(o) => {
          if (!o) setEdit(null);
        }}
        onSaved={() => setEdit(null)}
      />
      <TaskDetailWorkbench
        task={selected ?? null}
        open={!!selected}
        onOpenChange={(o) => {
          if (!o) setDetail(undefined);
        }}
        onDataChanged={() => void SyncService.flush()}
      />
    </div>
  );
}
