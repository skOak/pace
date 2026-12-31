'use client';

import { useState, useEffect } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CalendarDays, ChevronDown, Plus, Pencil, Check, CalendarPlus } from 'lucide-react';
import { localDay } from '@/lib/day';
import {
  cycleLabel,
  defaultFlex,
  planDateLimits,
  flexProgress,
  flexHistory,
  parentBookingBlock,
  shiftDay,
} from '@/lib/flex';
import { TaskStatus, type Task } from '@/lib/types';
import { flexMinutes } from '@/lib/task-actions';
import { archivePlan, bookPlan, savePlan, loadPlans, type FlexTemplate } from '@/services/flex-service';
import { TaskActions } from './TaskActions';
import { useAuth } from './providers/AuthProvider';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from './ui/dialog';
import { FlexFields, field } from './FlexFields';

type PlanData = Awaited<ReturnType<typeof loadPlans>>[number];
function calendarState() {
  const now = new Date();
  return { day: localDay(now), late: now.getHours() >= 22 };
}
function useDate() {
  const [state, setState] = useState(calendarState);
  useEffect(() => {
    const refresh = () => {
      const current = calendarState();
      if (current.day !== state.day || current.late !== state.late) setState(current);
    };
    const timer = setInterval(refresh, 1000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('pageshow', refresh);
    };
  }, [state]);
  return state;
}
function PlanEditor({ data, close, onSaved }: { data?: PlanData; close: () => void; onSaved?: () => void }) {
  const { space } = useAuth();
  const old = data?.template;
  const limits = data && planDateLimits(data.template.schedule, data.rows, !!space);
  const [rule, setRule] = useState(() => old?.schedule ?? defaultFlex(localDay()));
  const [title, setTitle] = useState(old?.title ?? '');
  const [minutes, setMinutes] = useState(String(old?.estimated_duration ?? 25));
  const [notes, setNotes] = useState(old?.description ?? '');
  const [tags, setTags] = useState(old?.tags.join(' ') ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (archive = false) => {
    if (busy) return;
    setBusy(true);
    try {
      if (archive && old) {
        if (!confirm('结束「' + old.title + '」？已有学习记录会保留。')) return;
        await archivePlan(old.id);
      } else {
        if (rule.end && rule.end < localDay()) throw Error('请选择今天或之后的结束日期');
        await savePlan(
          {
            title,
            minutes: Number(minutes),
            schedule: rule,
            description: notes.trim(),
            tags: tags.split(/[,，\s]+/).filter(Boolean),
          },
          old?.id,
        );
      }
      close();
      onSaved?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败，请重试');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !busy) close();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto max-sm:gap-3 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{old ? '编辑计划' : '新建弹性计划'}</DialogTitle>
          <DialogDescription>先定期限和次数，孩子和家长都可以安排哪天做。</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-3">
          <label className="space-y-1 font-semibold">
            计划名称
            <input
              className={field}
              value={title}
              maxLength={200}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如，英语听力练习"
            />
          </label>
          <label className="space-y-1 font-semibold">
            每次（分钟）
            <input
              aria-label="每次分钟数"
              className={field}
              type="number"
              inputMode="numeric"
              min={1}
              max={1440}
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
            />
          </label>
        </div>
        <FlexFields
          value={rule}
          onChange={(v) => {
            if (v) setRule(v);
            setError('');
          }}
          limits={limits}
        />
        <details>
          <summary className="cursor-pointer py-2 font-semibold text-primary-strong">
            标签、说明与签字
          </summary>
          <div className="space-y-2">
            <input
              aria-label="计划标签"
              className={field}
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="标签，用空格分隔"
            />
            <textarea
              className={field + ' h-20 py-2'}
              aria-label="计划说明"
              placeholder="练习内容或资料链接"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
            <label className="flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                className="size-5 accent-primary"
                checked={!!rule.sign}
                onChange={(e) => setRule({ ...rule, sign: e.target.checked })}
              />
              完成后请家长签字
            </label>
          </div>
        </details>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <DialogFooter className="flex-row flex-wrap justify-end max-sm:py-3 max-sm:[&>button]:px-3">
          {old && (
            <Button
              disabled={busy}
              className="mr-auto min-h-11"
              variant="destructive-soft"
              onClick={() => void submit(true)}
            >
              结束计划
            </Button>
          )}
          <Button variant="outline" className="min-h-11" disabled={busy} onClick={close}>
            取消
          </Button>
          <Button disabled={busy || !title.trim()} className="min-h-11" onClick={() => void submit()}>
            保存计划
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function duration(template: FlexTemplate, invested = 0, task?: Task) {
  return (
    (invested > 0 ? '已用 ' + Number(invested.toFixed(1)) + ' 分钟 · 还需约 ' : '约 ') +
    flexMinutes(template.estimated_duration, invested, task) +
    ' 分钟'
  );
}
const shortDay = (day: string) => day.slice(5).replace('-', '/');
type Props = {
  mode?: 'today' | 'habits' | 'desk' | 'empty';
  junior?: boolean;
  disabled?: boolean;
  onChange?: () => void;
};
export function FlexPlanner({ mode = 'today', junior = false, disabled, onChange }: Props) {
  const { space } = useAuth();
  const { day, late } = useDate();
  const plans = useLiveQuery(() => loadPlans(), [], []);
  const [editing, setEditing] = useState<PlanData | 'new'>();
  const [open, setOpen] = useState(false);
  const [skip, setSkip] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const desk = mode === 'desk' || mode === 'empty';
  const manage = mode === 'habits';
  const list = plans
    .map((data) => ({ ...data, progress: flexProgress(data.template.schedule, data.rows, day) }))
    .sort((a, b) =>
      (a.progress?.period.to ?? a.template.schedule.start).localeCompare(
        b.progress?.period.to ?? b.template.schedule.start,
      ),
    );
  const current = list.filter((p) => p.progress?.left);
  const available = current.filter((p) => p.progress?.canAdd);
  const others = list.filter(
    (p) => !p.progress?.left && (manage || !p.template.schedule.end || p.template.schedule.end >= day),
  );
  const change = async (op: () => Promise<unknown>) => {
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      await op();
      onChange?.();
      if (desk) setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败，请重试');
    } finally {
      setBusy(false);
    }
  };
  const row = (item: (typeof list)[number]) => {
    const { template: t, progress: p } = item;
    const rule = t.schedule;
    const booked = p?.assigned[0];
    const done = p?.left === 0;
    const future = rule.start > day;
    const label = cycleLabel(rule);
    const tags = [...new Set((t.tags ?? []).map((tag) => tag.trim().replace(/^#+/, '')).filter(Boolean))];
    const due = p
      ? p.daysLeft === 0
        ? '今天截止'
        : shortDay(p.period.to) + ' 截止'
      : future
        ? shortDay(rule.start) + ' 开始'
        : '已到期';
    const canReturn = booked && booked.status !== TaskStatus.RUNNING && !booked.study?.request;
    const completed =
      p &&
      item.rows
        .filter(
          (r) =>
            r.status === TaskStatus.COMPLETED &&
            r.study?.period &&
            r.date >= p.period.from &&
            r.date <= p.period.to,
        )
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    const blocked = space && parentBookingBlock(p?.carry);
    return (
      <div key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
        <div className="min-w-36 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <strong className="break-all text-base">{t.title}</strong>
            <span className="rounded-lg bg-muted px-2 py-1 text-xs font-semibold text-muted-foreground">
              {label}
            </span>
            {tags.map((tag) => (
              <Badge
                key={tag}
                variant="neutral"
                size="sm"
                className="max-w-full text-xs whitespace-normal break-all"
              >
                #{tag}
              </Badge>
            ))}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
            {p && (
              <b className={done ? 'text-mint-strong' : 'text-primary-strong'}>
                {p.done}/{rule.target} 次
              </b>
            )}
            {!p && <b>{rule.target} 次</b>}
            <span>{due}</span>
            {!done && (
              <span>
                {duration(
                  t,
                  booked ? (booked.study?.period?.priorMinutes ?? 0) + booked.act_time : p?.invested,
                  booked ?? p?.carry,
                )}
              </span>
            )}
          </div>
          {p && !done && rule.target > 1 && (
            <div className="mt-2 flex h-1.5 max-w-48 gap-1 overflow-hidden rounded-full" aria-hidden>
              {Array.from({ length: Math.min(12, rule.target) }, (_, idx) => (
                <div key={idx} className="flex-1 rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-mint-strong"
                    style={{
                      width:
                        Math.max(0, Math.min(1, (p.done / rule.target) * Math.min(12, rule.target) - idx)) *
                          100 +
                        '%',
                    }}
                  />
                </div>
              ))}
            </div>
          )}
          {p?.warning && !late && <p className="mt-1.5 text-sm font-semibold text-sun-strong">{p.warning}</p>}
        </div>
        <div className="ml-auto flex items-center gap-1">
          {done ? (
            <span className="flex items-center gap-1 text-sm font-semibold text-mint-strong">
              <Check size={17} />
              已达成
            </span>
          ) : booked ? (
            canReturn ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-primary-strong">已加入今天</span>
                <TaskActions task={booked} onSaved={onChange} />
              </div>
            ) : (
              <span className="text-sm text-primary-strong">
                {booked.status === TaskStatus.RUNNING ? '专注中' : '已加入今天'}
              </span>
            )
          ) : p && (!p.canAdd || late || blocked) ? (
            <span className="text-sm text-muted-foreground">
              {late ? '今日已打烊' : !p.canAdd ? '今日已达上限' : blocked}
            </span>
          ) : p ? (
            <Button
              variant="secondary"
              className="min-h-11 px-3"
              disabled={busy}
              onClick={() => change(() => bookPlan(t.id))}
            >
              <CalendarPlus />
              加入今天
            </Button>
          ) : null}
          {!desk && (
            <Button
              variant="ghost"
              size="icon-lg"
              aria-label={'编辑计划 ' + t.title}
              onClick={() => setEditing(item)}
            >
              <Pencil />
            </Button>
          )}
        </div>
        {!!completed?.length && (
          <div className="w-full space-y-1">
            {completed.map((task) => (
              <div key={task.id} className="flex flex-wrap items-center gap-2">
                <span className="mr-auto text-sm text-muted-foreground">
                  {shortDay(task.date)} 完成 · {Number(task.act_time.toFixed(1))} 分钟
                </span>
                <TaskActions task={task} onSaved={onChange} />
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };
  const body = (
    <>
      {error && (
        <p className="text-destructive" role="alert">
          {error}
        </p>
      )}
      {current.length > 0 && <div className="divide-y divide-border">{current.map(row)}</div>}
      {!!others.length &&
        (manage ? (
          <div className="divide-y divide-border">{others.map(row)}</div>
        ) : (
          <details>
            <summary className="cursor-pointer py-3 text-sm font-semibold text-muted-foreground">
              已达成或尚未开始 · {others.length}
            </summary>
            {others.map(row)}
          </details>
        ))}
    </>
  );
  if (desk) {
    if ((!current.length && !others.length) || late) return null;
    const first = available[0];
    return (
      <>
        {mode === 'empty' && !junior && !skip && first && (
          <div className="flex max-w-full flex-wrap items-center justify-center gap-2 rounded-2xl bg-mint-soft px-4 py-2">
            <strong className="break-all text-mint-strong">
              {first.template.title} · {duration(first.template, first.progress?.invested, first.progress?.carry)}
            </strong>
            <Button
              disabled={busy}
              variant="success"
              onClick={() => change(() => bookPlan(first.template.id))}
            >
              加入今天
            </Button>
            <Button variant="ghost" onClick={() => setSkip(true)}>
              下次再做
            </Button>
          </div>
        )}
        {error && !open && (
          <span role="alert" className="text-destructive">
            {error}
          </span>
        )}
        <Button
          variant="secondary"
          className="my-1 min-h-11 w-full max-w-sm"
          disabled={disabled}
          onClick={() => setOpen(true)}
        >
          <CalendarDays />
          本周计划 · {current.length ? '还剩 ' + current.length + ' 项' : '查看进度'}
          <ChevronDown />
        </Button>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="max-h-[84dvh] overflow-y-auto sm:max-w-xl">
            <DialogHeader>
              <DialogTitle>本周待安排</DialogTitle>
              <DialogDescription>选一项加入今天，做完才计次数。</DialogDescription>
            </DialogHeader>
            {body}
          </DialogContent>
        </Dialog>
      </>
    );
  }

  return (
    <section
      className="rounded-[24px] bg-card px-4 py-3 shadow-soft ring-1 ring-border/60 sm:px-6"
      aria-label={manage ? '弹性计划' : '本周待安排'}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-bold">
          <CalendarDays className="size-5 text-primary-strong" />
          {manage ? '弹性计划' : '本周待安排'}
        </h2>
        <Button variant="secondary" className="min-h-11 px-3" onClick={() => setEditing('new')}>
          <Plus />
          新建计划
        </Button>
      </div>
      {!current.length && !others.length && (
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
          试试每周任选一天做练习，或在指定日期内完成一项作业。
        </p>
      )}
      {body}
      {editing && (
        <PlanEditor
          data={editing === 'new' ? undefined : editing}
          close={() => setEditing(undefined)}
          onSaved={onChange}
        />
      )}
    </section>
  );
}

export function FlexReport({ range }: { range: string }) {
  const plans = useLiveQuery(() => loadPlans(true), [], []);
  const { day } = useDate();
  const end = range === 'yesterday' ? shiftDay(day, -1) : day;
  const start = shiftDay(end, -({ week: 6, month: 29, year: 364 }[range] ?? 0));
  const history = plans
    .flatMap(({ template, rows }) =>
      flexHistory(template.schedule, rows, start, end).map((p) => ({
        ...p,
        title: template.title,
        id: template.id,
      })),
    )
    .sort((a, b) => b.to.localeCompare(a.to));
  if (!history.length) return null;
  return (
    <details className="rounded-3xl bg-card px-5 py-3 shadow-soft ring-1 ring-border/60">
      <summary className="cursor-pointer py-3 font-bold">
        弹性计划 · {history.filter((h) => h.done >= h.target).length}/{history.length} 期达成
      </summary>
      <p className="pb-2 text-sm text-muted-foreground">与所选日期重叠的计划，按完整周期统计。</p>
      <div className="max-h-80 divide-y divide-border overflow-auto">
        {history.map((h) => (
          <div key={h.id + h.from} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <div className="min-w-0">
              <p className="break-all font-bold">{h.title}</p>
              <span className="text-sm text-muted-foreground">
                {h.from} 至 {h.to} · {h.minutes} 分钟
              </span>
            </div>
            <span className={h.done >= h.target ? 'text-mint-strong' : 'text-muted-foreground'}>
              {h.done}/{h.target} 次 · {h.done >= h.target ? '已达成' : h.to < day ? '未达成' : '进行中'}
            </span>
          </div>
        ))}
      </div>
    </details>
  );
}
