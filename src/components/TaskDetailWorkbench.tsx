'use client';

import { TaskActions } from './TaskActions';
import { actionName } from '@/lib/task-actions';
import { localDay } from '@/lib/day';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { ProgressRing } from '@/components/ui/progress-ring';
import { Task, TaskStatus } from '@/lib/types';
import { TaskService } from '@/services/task-service';
import { useAuth } from '@/components/providers/AuthProvider';
import { TaskExecutionService } from '@/services/task-execution-service';
import { ExecutionLogService } from '@/services/execution-log-service';
import { LiveTimer } from '@/components/LiveTimer';
import { MarkdownViewer } from '@/components/MarkdownViewer';
import { VideoEmbed } from '@/components/VideoEmbed';
import { TaskEditorSheet } from '@/components/TaskEditorSheet';
import { RetroactiveTimeEditorDialog } from '@/components/RetroactiveTimeEditorDialog';
import {
  PenLine, PlayCircle, PauseCircle, CheckCircle2, Target, Maximize2,
  Star, ThumbsUp, Brain, BookOpen, Sparkles, Timer, CheckCheck, Moon,
} from 'lucide-react';
import { formatDuration } from '@/lib/forecast-utils';
import { GoalService } from '@/services/goal-service';
import type { Goal } from '@/lib/types';
import { cn } from '@/lib/utils';

interface TaskDetailWorkbenchProps {
  task: Task | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDataChanged: () => void;
  onRequestComplete?: (task: Task) => void;
}

export function TaskDetailWorkbench({ task, open, onOpenChange, onDataChanged, onRequestComplete }: TaskDetailWorkbenchProps) {
  const {space}=useAuth();
  const [editorOpen, setEditorOpen] = useState(false);
  const [retroEditorOpen, setRetroEditorOpen] = useState(false);
  const [comments, setComments] = useState('');
  const [goal, setGoal] = useState<Goal | null>(null);
  const [activeStart, setActiveStart] = useState<number | null>(null);
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (task) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 同步外部任务数据到本地草稿
      setComments(task.comments || '');
    }
  }, [task]);

  useEffect(() => {
    if (task?.goal_id) {
      GoalService.getById(task.goal_id).then(g => setGoal(g || null));
    } else {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 清除上一个任务的目标
      setGoal(null);
    }
  }, [task?.goal_id]);

  useEffect(() => {
    let mounted = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 切换任务时重置本地的实时计时基准
    setActiveStart(null);
    if (task?.id && task.status === TaskStatus.RUNNING) {
      ExecutionLogService.getByTaskId(task.id).then(logs => {
        if (!mounted) return;
        const active = logs.find(l => !l.endTime);
        if (active) {
          setActiveStart(new Date(active.startTime).getTime());
          setNow(Date.now());
        }
      });
    }
    return () => { mounted = false; };
  }, [task?.id, task?.status]);

  useEffect(() => {
    if (task?.status !== TaskStatus.RUNNING) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [task?.status]);

  if (!task) return null;

  const handleStart = async () => {
    if (new Date().getHours() >= 22) {
      alert('已经很晚啦，该休息了！明早再战吧！');
      onDataChanged();
      return;
    }
    const allTasks = await TaskService.getByDate(localDay());
    const running = allTasks.find(t => t.status === TaskStatus.RUNNING);

    if (running && running.id !== task.id) {
      await TaskExecutionService.pauseTask(running.id!);
      await TaskExecutionService.startTask(task.id!);
    } else {
      await TaskExecutionService.startTask(task.id!);
    }
    onDataChanged();
  };

  const handlePause = async () => {
    await TaskExecutionService.pauseTask(task.id!);
    onDataChanged();
  };

  const handleComplete = async () => {
    if (onRequestComplete && task) {
      onRequestComplete(task);
    } else {
      await TaskExecutionService.completeTask(task.id!);
      onDataChanged();
    }
  };

  const saveComments = async () => {
    if (!task.id) return;
    if (comments.trim() === (task.comments || '').trim()) return;
    await TaskService.update(task.id, { comments: comments.trim() });
    onDataChanged();
  };

  const liveElapsedMin = activeStart ? Math.max(0, (now - activeStart) / 60000) : 0;
  const totalMinutes = task.act_time + liveElapsedMin;
  const progress = task.est_time > 0 ? Math.min(100, (totalMinutes / task.est_time) * 100) : 0;
  const isOvertime = task.est_time > 0 && totalMinutes > task.est_time;
  const mayEdit=!space||([TaskStatus.DRAFT,TaskStatus.PENDING,TaskStatus.PAUSED].includes(task.status)&&!task.study?.request);
  const isRunning = task.status === TaskStatus.RUNNING;

  const statusMeta: Record<string, { label: string; variant: 'primary' | 'mint' | 'sun' | 'neutral' | 'destructive' }> = {
    [TaskStatus.RUNNING]: { label: '专注中', variant: 'primary' },
    [TaskStatus.PAUSED]: { label: '已暂停', variant: 'sun' },
    [TaskStatus.PENDING]: { label: '待开始', variant: 'neutral' },
    [TaskStatus.COMPLETED]: { label: '已完成', variant: 'mint' },
    [TaskStatus.DEFERRED]: { label: task.study?.period ? '已放回' : '已另行安排', variant: 'neutral' },
    [TaskStatus.EXPIRED]: { label: '已过期', variant: 'destructive' },
    [TaskStatus.DRAFT]: { label: '草稿', variant: 'neutral' },
  };
  const meta = statusMeta[task.status] || statusMeta[TaskStatus.PENDING];

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent className="!max-w-none !w-[96vw] overflow-hidden p-0 sm:!w-[92vw] md:!w-[88vw] lg:!w-[84vw] xl:!w-[1180px]">
          <SheetHeader className="sr-only">
            <SheetTitle>任务工作台 · {task.title}</SheetTitle>
          </SheetHeader>

          <div className="absolute inset-0 flex h-full flex-col overflow-hidden bg-card md:flex-row">
            {/* 左侧：专注区 */}
            <div className="relative flex w-full shrink-0 flex-col items-center overflow-y-auto border-b border-border/70 bg-gradient-to-b from-primary-soft/70 via-card to-sky-soft/50 px-5 py-6 md:w-[45%] md:justify-center md:border-b-0 md:border-r lg:w-[42%] md:px-8 md:py-10">
              <div className="pointer-events-none absolute -left-10 top-10 size-48 rounded-full bg-primary/10 blur-3xl" aria-hidden="true" />
              <div className="pointer-events-none absolute -right-8 bottom-10 size-40 rounded-full bg-grape/10 blur-3xl" aria-hidden="true" />

              <div className="relative flex w-full max-w-sm flex-col items-center text-center">
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Badge variant={meta.variant} size="lg" className="rounded-full">
                    {isRunning && <span className="size-1.5 animate-pulse rounded-full bg-primary" aria-hidden="true" />}
                    {meta.label}
                  </Badge>
                  {task.is_school_done && <Badge variant="neutral" size="lg" className="rounded-full">校内完成</Badge>}
                  {task.study?.extraOf != null && <Badge variant="primary" size="lg" className="rounded-full">额外练习</Badge>}
                  {task.is_adjusted && <Badge variant="sky" size="lg" className="rounded-full">已修正</Badge>}
                </div>

                <h1 className="mt-4 font-display text-2xl font-extrabold leading-tight tracking-tight text-foreground text-balance md:text-3xl">
                  {task.title}
                </h1>

                <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
                  {task.tags?.map(tag => (
                    <Badge key={tag} variant="primary" className="rounded-full">#{tag}</Badge>
                  ))}
                  {task.difficulty ? (
                    <span className="ml-1 flex items-center gap-0.5" aria-label={`难度 ${task.difficulty} 星`}>
                      {[1, 2, 3].map(level => (
                        <Star
                          key={level}
                          className={cn('size-3.5', level <= task.difficulty! ? 'fill-sun text-sun' : 'text-border')}
                          aria-hidden="true"
                        />
                      ))}
                    </span>
                  ) : null}
                  {task.confidence !== undefined && (
                    <Badge variant={task.confidence ? 'mint' : 'sun'} className="rounded-full">
                      {task.confidence ? <ThumbsUp className="size-3" aria-hidden="true" /> : <Brain className="size-3" aria-hidden="true" />}
                      {task.confidence ? '成竹在胸' : '需要思考'}
                    </Badge>
                  )}
                </div>

                {!task.is_school_done && (
                  <div className="relative mt-8 mb-8 flex items-center justify-center">
                    <ProgressRing
                      value={progress}
                      size={244}
                      strokeWidth={12}
                      color={isOvertime ? 'var(--accent)' : isRunning ? 'var(--primary)' : 'var(--muted-foreground)'}
                      glow={isRunning}
                      label={`任务进度 ${Math.round(progress)}%`}
                      className={isRunning ? 'animate-breathe rounded-full' : ''}
                    >
                      <div className="flex flex-col items-center">
                        <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
                          {isRunning ? '专注中' : task.status === TaskStatus.PAUSED ? '已暂停' : '准备开始'}
                        </span>
                        <div className="mt-1 font-mono text-[2.6rem] font-bold leading-none tabular-nums text-foreground md:text-[3rem]">
                          <LiveTimer
                            taskId={task.id!}
                            baseActTime={task.act_time}
                            status={task.status}
                            className="font-mono text-[2.6rem] font-bold leading-none tabular-nums text-foreground md:text-[3rem]"
                          />
                        </div>
                        <span className="mt-1.5 text-xs font-semibold text-muted-foreground">
                          预估 {formatDuration(task.est_time)}
                        </span>
                      </div>
                    </ProgressRing>
                    {isOvertime && (
                      <span className="absolute -bottom-1 rounded-full bg-coral-soft px-3 py-1 text-[11px] font-bold text-accent-strong ring-1 ring-accent/20">
                        已超出预估
                      </span>
                    )}
                  </div>
                )}

                <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-center">
                  {task.date > localDay() && <p className="text-muted-foreground">已安排在 {task.date} 继续</p>}
                  {!space && task.date === localDay() && (task.status === TaskStatus.PENDING || task.status === TaskStatus.RUNNING || task.status === TaskStatus.PAUSED) && (
                    <>
                      <Button
                        size="lg"
                        onClick={isRunning ? handlePause : handleStart}
                        className={cn(
                          'h-12 w-full rounded-2xl px-6 text-base sm:w-auto',
                          isRunning
                            ? 'bg-sun-soft text-sun-strong ring-1 ring-sun/30 hover:bg-sun/25'
                            : 'bg-primary'
                        )}
                      >
                        {isRunning ? (
                          <><PauseCircle className="mr-2 size-5" aria-hidden="true" /> 暂停一下</>
                        ) : (
                          <><PlayCircle className="mr-2 size-5" aria-hidden="true" /> {task.act_time > 0 ? '继续专注' : '开始专注'}</>
                        )}
                      </Button>
                      <Button
                        size="lg"
                        variant="success"
                        onClick={handleComplete}
                        className="h-12 w-full rounded-2xl px-6 text-base sm:w-auto"
                      >
                        <CheckCircle2 className="mr-2 size-5" aria-hidden="true" /> 完成
                      </Button>
                    </>
                  )}
                  {task.status === TaskStatus.COMPLETED && (
                    <div className="w-full space-y-2">
                      <div className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-mint-soft font-semibold text-mint-strong ring-1 ring-mint/20">
                        <CheckCheck className="size-5" aria-hidden="true" />
                        任务已完成，做得好！
                      </div>
                    </div>
                  )}
                  {task.status === TaskStatus.EXPIRED && (
                    <div className="flex w-full items-center justify-center gap-2 rounded-2xl bg-coral-soft px-4 py-3 text-sm font-semibold text-accent-strong ring-1 ring-accent/15">
                      <Moon className="size-4" aria-hidden="true" /> 已经很晚啦，该休息了，明早再战。
                    </div>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap justify-center gap-2">
                  <TaskActions task={task} onSaved={() => {onOpenChange(false); onDataChanged();}} />
                </div>
                {!!task.study?.actions?.length && (
                  <details className="mt-3 rounded-2xl bg-card/80 p-3 text-left text-sm">
                    <summary className="cursor-pointer font-semibold">操作记录 · {task.study.actions.length}</summary>
                    {task.study.actions.map((item,i)=><p key={i} className="mt-2 break-words text-muted-foreground">
                      {new Date(item.at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})} · {item.by==='parent'?'家长':'孩子'}{actionName[item.kind]}
                      {item.to && item.to!==item.from?' · '+item.to:''}{item.reason?' · '+item.reason:''}
                      {item.signed?' · 原记录已签字':''}{item.rewarded?' · 已奖励':''}
                    </p>)}
                  </details>
                )}
                {goal && (
                  <div className="mt-6 w-full rounded-2xl bg-card/80 p-3 text-left ring-1 ring-border/70">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-grape-soft text-grape-strong">
                          <Target className="size-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-grape-strong">所属长线目标</p>
                          <p className="truncate text-sm font-semibold text-foreground">{goal.title}</p>
                        </div>
                      </div>
                      <Link
                        href={`/goals/${goal.id}`}
                        onClick={() => onOpenChange(false)}
                        className="shrink-0 rounded-lg px-2 py-1 text-xs font-bold text-grape-strong hover:bg-grape-soft"
                      >
                        查看
                      </Link>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* 右侧：资料与复盘 */}
            <div className="flex min-h-0 w-full flex-1 flex-col">
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/70 px-5 py-3 md:px-8">
                <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <span className="flex size-7 items-center justify-center rounded-lg bg-primary-soft text-primary-strong">
                    <BookOpen className="size-4" aria-hidden="true" />
                  </span>
                  任务资料
                </div>
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="sm" disabled={!!space || task.date !== localDay() || task.status===TaskStatus.DEFERRED} onClick={() => setRetroEditorOpen(true)} className="rounded-full">
                    <Timer className="size-3.5" aria-hidden="true" />
                    <span className="max-sm:sr-only">修正时间</span>
                  </Button>
                  <Button variant="ghost" size="sm" disabled={!mayEdit} onClick={() => setEditorOpen(true)} className="rounded-full">
                    <PenLine className="size-3.5" aria-hidden="true" />
                    <span className="max-sm:sr-only">编辑</span>
                  </Button>
                </div>
              </div>

              <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5 md:px-8 md:py-6">
                <VideoEmbed text={task.description} />

                <div className="rounded-[22px] bg-muted/40 p-4 ring-1 ring-border/60 md:p-5">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="flex items-center gap-2 font-display text-sm font-extrabold text-foreground">
                      <Maximize2 className="size-4 text-primary" aria-hidden="true" />
                      指南与素材
                    </h3>
                    <span className="rounded-full bg-card px-2 py-0.5 text-[10px] font-semibold text-muted-foreground ring-1 ring-border/70">
                      Markdown
                    </span>
                  </div>
                  {task.description ? (
                    <MarkdownViewer content={task.description} />
                  ) : (
                    <div className="flex flex-col items-center justify-center py-10 text-center">
                      <span className="flex size-12 items-center justify-center rounded-2xl bg-card text-muted-foreground/60 ring-1 ring-border/70">
                        <PenLine className="size-5" aria-hidden="true" />
                      </span>
                      <p className="mt-3 text-sm font-medium text-muted-foreground">还没有任务指引</p>
                      <Button variant="link" disabled={!mayEdit} onClick={() => setEditorOpen(true)} className="mt-1 h-auto p-0 font-semibold">
                        补充一段说明或视频链接
                      </Button>
                    </div>
                  )}
                </div>

                <div className="rounded-[22px] bg-sun-soft/40 p-4 ring-1 ring-sun/15 md:p-5">
                  <h3 className="mb-3 flex items-center gap-2 font-display text-sm font-extrabold text-foreground">
                    <Sparkles className="size-4 text-sun-strong" aria-hidden="true" />
                    复盘与收获
                  </h3>
                  <div className="relative">
                    <Textarea
                      placeholder="任务完成后，可以在这里写下经验教训、收获，或老师/家长的批语…"
                      value={comments} readOnly={!!space}
                      onChange={(e) => setComments(e.target.value)}
                      className="min-h-[150px] resize-y border-sun/20 bg-card/80 text-sm leading-relaxed focus-visible:ring-sun/25"
                      onBlur={space?undefined:saveComments}
                      aria-label="任务复盘与收获"
                    />
                    {comments !== (task.comments || '') && (
                      <div className="mt-2 flex justify-end">
                        <Button size="sm" variant="warning" onClick={saveComments}>
                          保存修改
                        </Button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="h-16" />
              </div>
            </div>
          </div>
        </SheetContent>
      </Sheet>

      <TaskEditorSheet
        task={task}
        open={editorOpen}
        onOpenChange={setEditorOpen}
        onSaved={onDataChanged}
      />

      <RetroactiveTimeEditorDialog
        task={task}
        open={retroEditorOpen}
        onOpenChange={setRetroEditorOpen}
        onSaved={onDataChanged}
      />
    </>
  );
}
