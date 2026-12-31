'use client';
import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CalendarClock, CopyPlus, History, RotateCcw } from 'lucide-react';
import { db } from '@/lib/db';
import { localDay } from '@/lib/day';
import { periodAt, shiftDay } from '@/lib/flex';
import { TaskStatus, type Task, type TaskActionKind } from '@/lib/types';
import {
  actionName,
  canPostpone,
  fixedTask,
  fullEstimate,
  remainingEstimate,
  ConfirmationRequired,
} from '@/lib/task-actions';
import { applyTaskAction } from '@/services/task-action-service';
import { useAuth } from './providers/AuthProvider';
import { PlanDateField } from './PlanDateField';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';

const input = 'mt-1.5 min-h-11 w-full rounded-xl bg-card px-3 font-normal ring-1 ring-border';
type Props = { task: Task; onSaved?: () => void };

// A plan may have been extended, shortened, or archived since this booking.
function useCurrentPeriod(task: Task, day: string) {
  const id = task.study?.period && task.template_id;
  return useLiveQuery(async () => {
    if (!id) return null;
    const plan = await db.habit_templates.get(id);
    return plan?.status === 'active' && plan.schedule ? (periodAt(plan.schedule, day) ?? null) : null;
  }, [id, day]);
}

export function TaskActionDialog({
  task,
  kind,
  close,
  onSaved,
}: Props & { kind: TaskActionKind; close: () => void }) {
  const { user } = useAuth();
  const today = localDay();
  const tomorrow = shiftDay(today, 1);
  const flex = !!task.study?.period;
  const period = useCurrentPeriod(task, today);
  const later = kind === 'later';
  const reopen = kind === 'reopen';
  const [day, setDay] = useState(tomorrow);
  const [minutes, setMinutes] = useState(
    String(kind === 'repeat' ? fullEstimate(task) : remainingEstimate(task)),
  );
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [error, setError] = useState('');
  const [extra, setExtra] = useState(!!task.study?.signed || !!task.study?.rewarded);
  const [confirmed, setConfirmed] = useState(false);
  const needsConfirm = reopen && extra;
  const submit = async () => {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      await applyTaskAction(
        task,
        {
          kind,
          day: later && !flex ? day : undefined,
          minutes: later && flex ? undefined : Number(minutes),
          reason,
          confirmed,
        },
        user?.uid,
      );
      close();
      onSaved?.();
    } catch (e) {
      if (e instanceof ConfirmationRequired) setExtra(true);
      setError(e instanceof Error ? e.message : '请检查网络后重试');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent
        forceOverlay
        className="max-h-[90dvh] overflow-y-auto sm:max-w-md"
        showCloseButton={!busy}
      >
        <DialogHeader>
          <DialogTitle>{actionName[kind]}</DialogTitle>
          <DialogDescription>
            {later
              ? flex
                ? period?.to === today
                  ? '本期今天截止。放回计划后，只能在今天打烊前重新加入。若要改天继续，请先调整计划期限。'
                  : '先放回弹性计划。期限内再点「加入今天」，就能接着做。'
                : '今天的用时会保留。剩下的部分会在选定日期出现在清单里。'
              : reopen
                ? (flex ? '撤回本期这一次完成记录，今天接着做。' : '撤回这一次完成记录，今天接着做。') +
                  ' 已经学过的时间会保留在原来的日期。'
                : '在今天新增一次独立练习，保留原来的完成记录。不会增加习惯打卡或弹性计划次数。'}
          </DialogDescription>
        </DialogHeader>
        <div className="rounded-2xl bg-muted p-3">
          <strong className="block break-words text-base">{task.title}</strong>
          <p className="mt-1 text-sm text-muted-foreground">
            {task.date} · {task.is_school_done ? '校内完成' : '已用'} {Number(task.act_time.toFixed(1))} 分钟
            {!task.is_school_done && ' · 预计 ' + task.est_time + ' 分钟'}
          </p>
        </div>
        {later && !flex && <PlanDateField label="继续日期" min={tomorrow} value={day} onSelect={setDay} />}
        {!(later && flex) && (
          <label className="font-semibold">
            {kind === 'repeat' ? '本次预计用时（分钟）' : '剩余用时（分钟）'}
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={1440}
              className={input}
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
            />
          </label>
        )}
        {reopen && (
          <label className="font-semibold">
            重开原因（可选）
            <input
              maxLength={200}
              value={reason}
              className={input}
              onChange={(e) => setReason(e.target.value)}
              placeholder="例如，昨天只做了一半"
            />
          </label>
        )}
        {needsConfirm && (
          <label className="flex items-start gap-2 rounded-xl bg-sun-soft p-3 leading-6 text-sun-strong">
            <input
              className="mt-1 size-4 shrink-0 accent-primary"
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            我确认重新开启。已有签字需重新确认，已发积分保留，同一任务不重复奖励。
          </label>
        )}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" className="min-h-11" disabled={busy} onClick={close}>
            取消
          </Button>
          <Button
            className="min-h-11"
            disabled={busy || (needsConfirm && !confirmed)}
            onClick={() => void submit()}
          >
            {busy
              ? '正在保存…'
              : later && flex
                ? '放回计划'
                : later
                  ? '确认改期'
                  : reopen
                    ? '确认重新开启'
                    : '确认再做一次'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function TaskActions({ task, onSaved, desk = false }: Props & { desk?: boolean }) {
  const [kind, setKind] = useState<TaskActionKind>();
  const today = localDay();
  const done = task.status === TaskStatus.COMPLETED;
  // Reserve the desk button only for tasks that can be postponed after pausing.
  const waitForPause = desk && task.status === TaskStatus.RUNNING;
  const later =
    task.date === today && canPostpone(waitForPause ? { ...task, status: TaskStatus.PAUSED } : task);
  const period = useCurrentPeriod(task, today);
  const mayReopen = task.study?.period
    ? period && task.date >= period.from && task.date <= period.to
    : !fixedTask(task) || task.date === today;
  if (!later && !done) return null;
  return (
    <>
      {later && (
        <Button
          size="sm"
          variant="secondary"
          className="min-h-11"
          disabled={waitForPause}
          onClick={() => setKind('later')}
        >
          <CalendarClock />
          {period?.to === today ? '放回计划' : '改天继续'}
        </Button>
      )}
      {done && (
        <>
          {mayReopen && (
            <Button size="sm" variant="secondary" className="min-h-11" onClick={() => setKind('reopen')}>
              <RotateCcw />
              重新开启
            </Button>
          )}
          <Button size="sm" variant="outline" className="min-h-11" onClick={() => setKind('repeat')}>
            <CopyPlus />
            再做一次
          </Button>
        </>
      )}
      {kind && (
        <TaskActionDialog task={task} kind={kind} close={() => setKind(undefined)} onSaved={onSaved} />
      )}
    </>
  );
}

export function UpcomingTasks() {
  const today = localDay();
  const future = useLiveQuery(
    () =>
      db.tasks
        .where('date')
        .above(today)
        .filter((t) => t.status === TaskStatus.PENDING && !!t.study?.continuation)
        .toArray(),
    [today],
  );
  if (!future?.length) return null;
  return (
    <details className="rounded-2xl bg-muted/60 px-4 py-3 text-sm">
      <summary className="cursor-pointer font-semibold">已改期 · {future.length} 项</summary>
      {future.map((task) => (
        <p className="mt-2 break-words" key={task.id}>
          {task.date} · {task.title} · 还需约 {task.est_time} 分钟
        </p>
      ))}
    </details>
  );
}

export function TaskHistory({ onSaved, desk = false, disabled }: {
  onSaved?: () => void;
  desk?: boolean;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(20);
  const rows = useLiveQuery(async () => {
    if (!open) return [];
    const tasks = await db.tasks.where('status').equals(TaskStatus.COMPLETED).toArray();
    return tasks
      .filter((t) => t.title.includes(query.trim()) || t.date.includes(query.trim()))
      .sort((a, b) => b.date.localeCompare(a.date) || b.updated_at.localeCompare(a.updated_at));
  }, [open, query]);
  return (
    <>
      <Button
        variant={desk ? 'secondary' : 'ghost'}
        disabled={disabled}
        className="min-h-11 gap-2 text-primary-strong"
        onClick={() => setOpen(true)}
      >
        <History />
        完成记录
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[88dvh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>完成记录</DialogTitle>
            <DialogDescription>
              选一项重新开启或再做一次。固定习惯只能重开当天的打卡，弹性计划只能重开本期记录。
            </DialogDescription>
          </DialogHeader>
          <input
            aria-label="搜索完成记录"
            className={input}
            placeholder="按任务名称或日期搜索"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(20);
            }}
          />
          <div className="divide-y divide-border">
            {rows?.slice(0, limit).map((t) => (
              <div key={t.id} className="flex flex-wrap items-center gap-2 py-3">
                <div className="min-w-32 flex-1">
                  <b className="break-all text-base">{t.title}</b>
                  <p className="text-xs leading-6 text-muted-foreground">
                    {t.date} · {Number(t.act_time.toFixed(1))} 分钟{t.study?.signed ? ' · 已签字' : ''}
                    {t.study?.rewarded ? ' · 已奖励' : ''}
                    {t.study?.extraOf != null ? ' · 额外练习' : ''}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <TaskActions
                    task={t}
                    onSaved={() => {
                      setOpen(false);
                      onSaved?.();
                    }}
                  />
                </div>
              </div>
            ))}
            {rows?.length === 0 && <p className="py-6 text-center text-muted-foreground">没有找到完成记录</p>}
            {rows && rows.length > limit && (
              <Button className="w-full" variant="ghost" onClick={() => setLimit(limit + 20)}>
                查看更多
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
