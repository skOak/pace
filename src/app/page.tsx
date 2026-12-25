'use client';
import { FlexPlanner } from '@/components/FlexPlanner';
import { useStudyUpdates } from '@/components/providers/useStudyUpdates';

import Link from 'next/link';
import {readClock, reconcileClock} from '@/services/study-service';
import {forecast, type StudyClock} from '@/lib/study-clock';
import { Timer, Users } from 'lucide-react';
import { localDay } from '@/lib/day';
import { useState, useEffect, useCallback } from 'react';
import { TaskService } from '@/services/task-service';
import { TaskExecutionService } from '@/services/task-execution-service';
import { ExecutionLogService } from '@/services/execution-log-service';
import { DailyAnchorService } from '@/services/daily-anchor-service';
import { SettingsService } from '@/services/settings-service';
import { calculateForecastTime, calculateDeviationRatio, formatTime, formatDuration } from '@/lib/forecast-utils';
import { TaskStatus, type Task, type DailyAnchor } from '@/lib/types';
import { DataService } from '@/services/data-service';
import { HabitService } from '@/services/habit-service';
import { ensureDbReady } from '@/lib/db';
import { DbErrorScreen } from '@/components/DbErrorScreen';
import { AddTaskDialog } from '@/components/AddTaskDialog';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { TaskFeedbackDialog } from '@/components/TaskFeedbackDialog';
import { TaskActionDialog, TaskHistory, UpcomingTasks } from '@/components/TaskActions';
import { canPostpone, practiceNote } from '@/lib/task-actions';
import { LiveTimer } from '@/components/LiveTimer';
import { TaskDetailWorkbench } from '@/components/TaskDetailWorkbench';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ProgressRing } from '@/components/ui/progress-ring';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { StatCard } from '@/components/app/stat-card';
import { SectionHeading } from '@/components/app/section-heading';
import { EmptyState } from '@/components/app/empty-state';
import { WeeklyStrip } from '@/components/WeeklyStrip';
import { GhostTimerDialog } from '@/components/GhostTimerDialog';

import { cn } from '@/lib/utils';
import {
  CheckCircle2, PlayCircle, Clock, PauseCircle, Target, Flame, Trash2, Zap, Star,
  MoreVertical, Sparkles, Moon, Sunrise, ListTodo, ArrowRight, ChevronDown,
  CalendarDays, Eye, Wind, TimerReset,
} from 'lucide-react';

export default function TodayPage() {
  const [deskClock,setDeskClock]=useState<StudyClock>();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [dbError, setDbError] = useState(false);
  const [startAnchor, setStartAnchor] = useState<string | null>(null);
  const [endAnchor, setEndAnchor] = useState<string | null>(null);
  const [totalActTime, setTotalActTime] = useState(0);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [activeRunningStartTime, setActiveRunningStartTime] = useState<number | null>(null);
  const [startAnchorDate, setStartAnchorDate] = useState<Date | null>(null);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [transitionTaskName, setTransitionTaskName] = useState('');
  const [profileName, setProfileName] = useState('');
  const [clearTodayOpen, setClearTodayOpen] = useState(false);
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [showCompleted, setShowCompleted] = useState(true);

  const [feedbackTask, setFeedbackTask] = useState<Task | null>(null);
  const [postpone, setPostpone] = useState<Task | null>(null);
  const [ghostTask, setGhostTask] = useState<Task | null>(null);

  useEffect(() => {
    const fetchProfile = async () => {
      try {
        const profile = await SettingsService.getProfile();
        if (profile?.name) setProfileName(profile.name);
      } catch {
        // 忽略资料读取失败，问候语回退到中性文案
      }
    };
    fetchProfile();
    window.addEventListener('pace_profile_updated', fetchProfile);
    return () => window.removeEventListener('pace_profile_updated', fetchProfile);
  }, []);

  const loadTasks = useCallback(async () => {
    try {
      await ensureDbReady();

      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error('数据读取操作超时，iOS 底层数据库事务可能遇阻。')), 12000)
      );

      const fetchData = async () => {
        await reconcileClock();
        await TaskService.expireOverdueTasks();
        await HabitService.bootstrapSync();

        if (new Date().getHours() >= 22) {
          await TaskExecutionService.expireTodayUnfinishedTasks();
        }

        const ghosts = await TaskExecutionService.suspendGhostTimers();
        const detectedGhost = ghosts.length > 0 ? ghosts[0] : null;

        const today = localDay();
        const {tasks:allTasks,previousMinutes} = await TaskService.dayPlan(today);
        const anchor = await DailyAnchorService.get(today);

        const taskIds = allTasks.map(t => t.id as number);
        const fetchedLogs = await ExecutionLogService.getByTaskIds(taskIds);

        const runningTask = allTasks.find(t => t.status === TaskStatus.RUNNING);
        let activeStartTime: number | null = null;
        if (runningTask && runningTask.id) {
          const activeLog = fetchedLogs.find(l => l.taskId === runningTask.id && !l.endTime);
          if (activeLog) {
            activeStartTime = new Date(activeLog.startTime).getTime();
          }
        }

        return { allTasks, anchor, activeStartTime, previousMinutes, detectedGhost };
      };

      const { allTasks, anchor, activeStartTime, previousMinutes, detectedGhost } = await Promise.race([
        fetchData(),
        timeoutPromise,
      ]) as {
        allTasks: Task[];
        previousMinutes: number;
        anchor: DailyAnchor | null;
        activeStartTime: number | null;
        detectedGhost: Task | null;
      };

      setTasks(allTasks);
      setDeskClock(await readClock());
      if (detectedGhost && !ghostTask) {
        setGhostTask(detectedGhost);
      }
      setStartAnchor(anchor?.start_anchor ? formatTime(new Date(anchor.start_anchor)) : null);
      setStartAnchorDate(anchor?.start_anchor ? new Date(anchor.start_anchor) : null);
      setEndAnchor(anchor?.end_anchor ? formatTime(new Date(anchor.end_anchor)) : null);
      setTotalActTime(previousMinutes + allTasks.reduce((sum: number, t: Task) => t.is_school_done ? sum : sum + t.act_time, 0));
      setActiveRunningStartTime(activeStartTime);

      setSelectedTask(prev => {
        if (!prev) return null;
        return allTasks.find((t: Task) => t.id === prev.id) || null;
      });
      setCurrentTime(new Date());
    } catch (error) {
      console.error('加载任务失败:', error);
      setDbError(true);
    } finally {
      setLoading(false);
    }
  }, [ghostTask]);

  useEffect(() => {
    let loadedDay=localDay();
    let late=new Date().getHours()>=22;
    const timer = setInterval(() => {
      const now = new Date();
      setCurrentTime(now);
      if (localDay(now)!==loadedDay || (now.getHours()>=22)!==late) {
        loadedDay=localDay(now);
        late=now.getHours()>=22;
        loadTasks();
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [loadTasks]);

  const [taskToSwitch, setTaskToSwitch] = useState<Task | null>(null);
  const [runningTaskForSwitch, setRunningTaskForSwitch] = useState<Task | null>(null);
  const [taskToDelete, setTaskToDelete] = useState<Task | null>(null);

  const handleStartTask = async (task: Task) => {
    if (new Date().getHours() >= 22) {
      alert('已经很晚啦，该休息了！明早再战吧！');
      await loadTasks();
      return;
    }

    const running = tasks.find(t => t.status === TaskStatus.RUNNING);
    if (running && running.id !== task.id) {
      setRunningTaskForSwitch(running);
      setTaskToSwitch(task);
    } else {
      triggerTransition(task, () => TaskExecutionService.startTask(task.id!));
    }
  };

  const confirmSwitch = async () => {
    if (taskToSwitch && runningTaskForSwitch) {
      triggerTransition(taskToSwitch, () => TaskExecutionService.startTask(taskToSwitch.id!, runningTaskForSwitch.id!));
    }
  };

  const triggerTransition = (task: Task, action: () => Promise<void>) => {
    setTaskToSwitch(null);
    setRunningTaskForSwitch(null);
    setTransitionTaskName(task.title);
    setIsTransitioning(true);

    setTimeout(async () => {
      setSelectedTask(task);
      await action();
      await loadTasks();
      setTimeout(() => setIsTransitioning(false), 500);
    }, 800);
  };

  const handlePauseTask = async (task: Task, e?: React.MouseEvent) => {
    e?.stopPropagation();
    await TaskExecutionService.pauseTask(task.id!);
    loadTasks();
  };

  const handleCompleteTask = async (task: Task, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setFeedbackTask(task);
  };

  const handleConfirmFeedback = async (comments: string) => {
    if (feedbackTask && feedbackTask.id) {
      if (comments.trim()) {
        await TaskService.update(feedbackTask.id, { comments: comments.trim() });
      }
      await TaskExecutionService.completeTask(feedbackTask.id);
      loadTasks();
      setFeedbackTask(null);
    }
  };

  useEffect(() => {
    loadTasks();
    const refresh=()=>void loadTasks();
    window.addEventListener('pace_clock_boundary',refresh);
    return ()=>window.removeEventListener('pace_clock_boundary',refresh);
  }, [loadTasks]);

  useStudyUpdates(loadTasks);
  if (dbError) {
    return <DbErrorScreen />;
  }

  if (loading) {
    return (
      <div className="space-y-5 pb-24">
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-2">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-9 w-64" />
            <Skeleton className="h-4 w-44" />
          </div>
          <Skeleton className="hidden h-16 w-52 sm:block" />
        </div>
        <Skeleton className="h-32 w-full rounded-[22px]" />
        <Skeleton className="h-48 w-full rounded-[28px]" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-24 rounded-[20px]" />)}
        </div>
        <div className="space-y-2.5">
          {[0, 1, 2].map(i => <Skeleton key={i} className="h-[76px] rounded-[20px]" />)}
        </div>
      </div>
    );
  }

  const runningTasks = tasks.filter((t) => t.status === TaskStatus.RUNNING);
  const pendingTasks = tasks.filter((t) => t.status === TaskStatus.PENDING || t.status === TaskStatus.PAUSED);
  const completedTasks = tasks.filter((t) => t.status === TaskStatus.COMPLETED);

  const elapsedSeconds = activeRunningStartTime ? (currentTime.getTime() - activeRunningStartTime) / 1000 : 0;
  const expectedFinishTime = formatTime(
    deskClock && deskClock.date===localDay(currentTime) && (!runningTasks.length || runningTasks[0].id===deskClock.taskId)
      ? forecast(tasks,deskClock,currentTime.getTime(),elapsedSeconds*1000).end
      : calculateForecastTime(tasks,currentTime,activeRunningStartTime),
    currentTime
  );
  const displayTotalTime = (totalActTime * 60 + elapsedSeconds) / 60;

  const isAllCompleted = tasks.length > 0 && pendingTasks.length === 0 && runningTasks.length === 0;
  const displayEndAnchor = isAllCompleted ? endAnchor : null;

  const hasManualStart = tasks.some(t =>
    t.status === TaskStatus.RUNNING ||
    t.status === TaskStatus.PAUSED ||
    (t.status === TaskStatus.COMPLETED && !t.is_school_done) ||
    (!t.is_school_done && t.act_time > 0)
  );

  const isSparkEligible = startAnchorDate && startAnchorDate.getHours() >= 17 && startAnchorDate.getHours() < 18;
  const sparkTaskId = isSparkEligible ? (runningTasks.length > 0 ? runningTasks[0].id : (pendingTasks.length > 0 ? pendingTasks[0].id : null)) : null;

  const runningTask = runningTasks[0] || null;
  const nextTask = pendingTasks[0] || null;
  const completedRatio = tasks.length > 0 ? Math.round((completedTasks.length / tasks.length) * 100) : 0;
  const remainingCount = pendingTasks.length + runningTasks.length;

  const runningEstSeconds = runningTask ? Math.max(1, runningTask.est_time * 60) : 1;
  const runningActSeconds = runningTask ? runningTask.act_time * 60 + (activeRunningStartTime ? elapsedSeconds : 0) : 0;
  const runningProgress = runningTask ? Math.min(100, (runningActSeconds / runningEstSeconds) * 100) : 0;
  const isOvertime = runningTask ? runningActSeconds > runningEstSeconds : false;

  const isLateNight = new Date().getHours() >= 22;

  const hour = currentTime.getHours();
  const greeting = hour < 5 ? '夜深了' : hour < 11 ? '早上好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好';
  const WEEKDAY_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const dateLabel = `${currentTime.getMonth() + 1}月${currentTime.getDate()}日 · ${WEEKDAY_LABELS[currentTime.getDay()]}`;

  const subtitle = isAllCompleted
    ? '今天的节奏已经全部走完，给自己一点掌声。'
    : runningTask
      ? `保持呼吸，专注在「${runningTask.title}」。`
      : remainingCount > 0
        ? `还有 ${remainingCount} 件事在等你，先从最重要的那件开始。`
        : '今天还没有安排任务，先写下一件想做的事。';

  const openAddTask = () => {
    document.dispatchEvent(new CustomEvent('pace:add-task'));
  };

  const renderDifficulty = (difficulty?: number) => {
    if (!difficulty) return null;
    return (
      <span className="flex items-center gap-0.5" aria-label={`难度 ${difficulty} 星`}>
        {[1, 2, 3].map(level => (
          <Star
            key={level}
            className={cn('size-3.5', level <= difficulty ? 'fill-sun text-sun' : 'text-border')}
            aria-hidden="true"
          />
        ))}
      </span>
    );
  };

  return (
    <>
      <div className="mx-auto w-full max-w-[1040px] space-y-6 pb-28 md:space-y-7 md:pb-12">
        {/* 问候区 */}
        <header className="animate-rise flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-muted-foreground">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-card px-2.5 py-1 shadow-soft ring-1 ring-border/70">
                <CalendarDays className="size-3.5 text-primary" aria-hidden="true" />
                {dateLabel}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-sun-soft px-2.5 py-1 text-sun-strong">
                <Flame className="size-3.5" aria-hidden="true" />
                今日总用时 {formatDuration(displayTotalTime)}
              </span>
            </div>
            <h1 className="mt-2.5 font-display text-[28px] font-extrabold tracking-tight text-foreground sm:text-[32px]">
              {greeting}
              {profileName ? <span className="text-gradient-primary">，{profileName}</span> : null}
            </h1>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{subtitle}</p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Link className="inline-flex h-11 items-center gap-2 rounded-2xl bg-primary px-4 font-bold text-white" href="/desk"><Timer size={18}/>进入书桌</Link>
            <Link className="inline-flex h-11 items-center gap-2 rounded-2xl bg-card px-3 font-semibold shadow-soft md:hidden" href="/family"><Users size={18}/>家庭</Link>
            {tasks.length > 0 && !hasManualStart && (
              <Button
                variant="destructive-soft"
                size="sm"
                onClick={() => setClearTodayOpen(true)}
                className="rounded-full"
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
                清空今日
              </Button>
            )}
            <div className="hidden items-center gap-2 sm:flex">
              <div className="rounded-2xl bg-card px-3.5 py-2 text-right shadow-soft ring-1 ring-border/70">
                <p className="flex items-center justify-end gap-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  <Sunrise className="size-3 text-sun" aria-hidden="true" /> 起止
                </p>
                <p className="font-display text-sm font-extrabold text-foreground tabular-nums">
                  {startAnchor || '--:--'}
                  <span className="mx-1 text-muted-foreground/50">~</span>
                  <span className={displayEndAnchor ? '' : 'text-muted-foreground/40'}>{displayEndAnchor || '--:--'}</span>
                </p>
              </div>
            </div>
          </div>
        </header>

        {/* 本周节奏 */}
        <div className="animate-rise">
          <WeeklyStrip />
        </div>

        {/* 专注 / 下一步 Hero */}
        <div className="animate-rise">
          {runningTask ? (
            <section
              aria-label="正在专注的任务"
              className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-primary via-[#5b5bf0] to-grape p-5 text-white shadow-glow sm:p-7"
            >
              <div className="pointer-events-none absolute -right-16 -top-20 size-64 rounded-full bg-white/10 blur-2xl" aria-hidden="true" />
              <div className="pointer-events-none absolute -bottom-24 -left-10 size-56 rounded-full bg-sky/30 blur-3xl" aria-hidden="true" />

              <div className="relative flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-bold ring-1 ring-white/20 backdrop-blur-sm">
                      <span className="size-1.5 animate-pulse rounded-full bg-mint" aria-hidden="true" />
                      专注中
                    </span>
                    {runningTask.id === sparkTaskId && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-sun px-2.5 py-1 text-[11px] font-bold text-sun-strong">
                        <Zap className="size-3 fill-current" aria-hidden="true" /> 闪电启动
                      </span>
                    )}
                    {isOvertime && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-bold ring-1 ring-white/20">
                        <TimerReset className="size-3" aria-hidden="true" /> 已超出预估
                      </span>
                    )}
                  </div>

                  <h2 className="mt-3 font-display text-2xl font-extrabold leading-tight tracking-tight text-balance sm:text-[30px]">
                    {runningTask.title}
                  </h2>

                  <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs font-medium text-white/80">
                    {runningTask.tags.map(tag => (
                      <span key={tag} className="rounded-full bg-white/10 px-2 py-0.5 ring-1 ring-white/15">
                        #{tag}
                      </span>
                    ))}
                    {renderDifficulty(runningTask.difficulty)}
                    <span className="inline-flex items-center gap-1">
                      <Clock className="size-3.5" aria-hidden="true" /> 预估 {formatDuration(runningTask.est_time)}
                    </span>
                  </div>

                  <div className="mt-5 flex flex-wrap items-center gap-2">
                    <Button
                      onClick={(e) => handlePauseTask(runningTask, e)}
                      className="h-11 rounded-full bg-white px-5 text-primary-strong shadow-lg hover:bg-white/90"
                    >
                      <PauseCircle className="size-4" aria-hidden="true" /> 暂停
                    </Button>
                    <Button
                      onClick={(e) => handleCompleteTask(runningTask, e)}
                      className="h-11 rounded-full border border-white/25 bg-white/15 px-5 text-white hover:bg-white/25"
                    >
                      <CheckCircle2 className="size-4" aria-hidden="true" /> 完成
                    </Button>
                    <button
                      onClick={() => setSelectedTask(runningTask)}
                      className="inline-flex h-11 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-white/85 transition-colors hover:bg-white/10 hover:text-white"
                    >
                      <Eye className="size-4" aria-hidden="true" /> 查看详情
                    </button>
                  </div>
                </div>

                <div className="flex shrink-0 items-center justify-center md:pr-2">
                  <ProgressRing
                    value={runningProgress}
                    size={152}
                    strokeWidth={10}
                    color={isOvertime ? '#FFD1C9' : '#FFFFFF'}
                    trackColor="rgba(255,255,255,0.22)"
                    glow
                    label={`当前任务进度 ${Math.round(runningProgress)}%`}
                  >
                    <div className="text-center text-white">
                      <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/65">专注时长</div>
                      <div className="mt-1 font-mono text-2xl font-bold tabular-nums">
                        <LiveTimer
                          taskId={runningTask.id!}
                          baseActTime={runningTask.act_time}
                          status={runningTask.status}
                          className="font-mono text-2xl font-bold tabular-nums text-white"
                        />
                      </div>
                      <div className="mt-1 text-[10px] font-medium text-white/65">/ {formatDuration(runningTask.est_time)}</div>
                    </div>
                  </ProgressRing>
                </div>
              </div>
            </section>
          ) : isAllCompleted ? (
            <section
              aria-label="今日任务已全部完成"
              className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-mint-soft via-card to-sky-soft p-6 ring-1 ring-mint/20 sm:p-8"
            >
              <div className="pointer-events-none absolute -right-10 -top-10 size-44 rounded-full bg-mint/20 blur-3xl" aria-hidden="true" />
              <div className="relative flex flex-col items-start gap-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-4">
                  <span className="flex size-14 shrink-0 items-center justify-center rounded-3xl bg-mint text-white shadow-glow-mint">
                    <CheckCircle2 className="size-7" aria-hidden="true" />
                  </span>
                  <div>
                    <h2 className="font-display text-xl font-extrabold tracking-tight text-foreground sm:text-2xl">
                      今天的节奏，全部走完了！
                    </h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      完成 {completedTasks.length} 项 · 专注 {formatDuration(displayTotalTime)}
                      {displayEndAnchor ? ` · ${displayEndAnchor} 收尾` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="mint" size="lg" className="rounded-full">
                    <Sparkles className="size-3.5" aria-hidden="true" /> 100% 达成
                  </Badge>
                </div>
              </div>
            </section>
          ) : nextTask ? (
            <section
              aria-label="下一个要开始的任务"
              className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-primary-soft via-card to-sky-soft/80 p-5 ring-1 ring-primary/10 sm:p-7"
            >
              <div className="pointer-events-none absolute -right-12 -top-16 size-56 rounded-full bg-primary/10 blur-3xl" aria-hidden="true" />
              <div className="relative flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-primary-strong">
                    <Sparkles className="size-3.5" aria-hidden="true" /> 接下来，专注这一件事
                  </p>
                  <h2 className="mt-2 font-display text-2xl font-extrabold leading-tight tracking-tight text-foreground text-balance sm:text-[28px]">
                    {nextTask.title}
                  </h2>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs font-medium text-muted-foreground">
                    {nextTask.tags.map(tag => (
                      <Badge key={tag} variant="neutral" className="rounded-full">#{tag}</Badge>
                    ))}
                    {renderDifficulty(nextTask.difficulty)}
                    <span className="inline-flex items-center gap-1">
                      <Clock className="size-3.5" aria-hidden="true" /> 预估 {formatDuration(nextTask.est_time)}
                    </span>
                    {nextTask.id === sparkTaskId && (
                      <Badge variant="sun" className="rounded-full">
                        <Zap className="size-3 fill-current" aria-hidden="true" /> 闪电时段
                      </Badge>
                    )}
                  </div>
                  <div className="mt-5 flex flex-wrap items-center gap-2">
                    <Button onClick={() => handleStartTask(nextTask)} className="h-11 rounded-full px-5">
                      <PlayCircle className="size-4" aria-hidden="true" />
                      {nextTask.status === TaskStatus.PAUSED ? '继续专注' : '开始专注'}
                    </Button>
                    <Button variant="outline" onClick={() => setSelectedTask(nextTask)} className="h-11 rounded-full">
                      <Eye className="size-4" aria-hidden="true" /> 看看详情
                    </Button>
                  </div>
                </div>

                <div className="flex shrink-0 items-center justify-center">
                  <ProgressRing
                    value={completedRatio}
                    size={132}
                    strokeWidth={10}
                    color="var(--primary)"
                    label={`今日完成进度 ${completedRatio}%`}
                  >
                    <div className="text-center">
                      <div className="font-display text-2xl font-extrabold text-primary-strong tabular-nums">
                        {completedRatio}%
                      </div>
                      <div className="text-[10px] font-semibold text-muted-foreground">今日完成</div>
                    </div>
                  </ProgressRing>
                </div>
              </div>
            </section>
          ) : (
            <EmptyState
              icon={Wind}
              tone="primary"
              title="今天想先做什么？"
              description="把脑海里第一件事写下来，Pace 会陪你把它变成一段专注的时间。"
              action={
                <Button onClick={openAddTask}>
                  <PlayCircle className="size-4" aria-hidden="true" /> 添加第一个任务
                </Button>
              }
            />
          )}
        </div>

        <FlexPlanner onChange={loadTasks}/>
        <div className="flex justify-end"><TaskHistory onSaved={loadTasks}/></div>
        <UpcomingTasks />
        {/* 数据概览 */}
        <div className="animate-rise grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatCard
            icon={CheckCircle2}
            tone="mint"
            label="完成进度"
            value={<>{completedTasks.length}<span className="text-sm font-semibold text-muted-foreground"> / {tasks.length}</span></>}
            progress={completedRatio}
          />
          <StatCard
            icon={Clock}
            tone="primary"
            label="专注时长"
            value={formatDuration(displayTotalTime)}
            hint={runningTask ? '含正在进行的实时累计' : '按实际执行时间累计'}
          />
          <StatCard
            icon={Moon}
            tone="sun"
            label="预计收尾"
            value={expectedFinishTime}
            hint={startAnchor ? `今天 ${startAnchor} 起步` : '开始第一项后自动推算'}
          />
          <StatCard
            icon={ListTodo}
            tone="coral"
            label="待完成"
            value={<>{remainingCount}<span className="text-sm font-semibold text-muted-foreground"> 项</span></>}
            hint={isLateNight ? '夜深啦，先休息吧' : remainingCount === 0 ? '节奏已清空' : '按计划逐项推进'}
          />
        </div>

        {/* 待办 */}
        <section className="animate-rise space-y-3">
          <SectionHeading
            title="待办队列"
            count={pendingTasks.length}
            toneClass="bg-coral"
            description={isLateNight ? '已经进入晚安时间，明天再继续。' : '点击任务查看详情，或直接开始专注。'}
          />

          {pendingTasks.length === 0 ? (
            <div className="rounded-[20px] border border-dashed border-border bg-card/60 p-6 text-center">
              <p className="text-sm font-medium text-muted-foreground">
                {tasks.length === 0 ? '还没有任务，点右下角的 + 开始安排今天。' : '待办已经清空，享受这份轻松。'}
              </p>
            </div>
          ) : isLateNight ? (
            <div className="flex items-center gap-3 rounded-[20px] bg-sun-soft p-4 ring-1 ring-sun/20">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-sun text-white">
                <Moon className="size-5" aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm font-bold text-sun-strong">已经 22:00 啦，该休息了</p>
                <p className="mt-0.5 text-xs text-sun-strong/80">仍在期限内的弹性任务会放回计划，其他未完成任务会过期。</p>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              {pendingTasks.map((task) => {
                const isSparkTask = task.id === sparkTaskId;
                return (
                  <article
                    key={task.id}
                    onClick={() => setSelectedTask(task)}
                    className={cn(
                      'group relative flex cursor-pointer items-center gap-3 rounded-[20px] bg-card p-3 shadow-soft ring-1 ring-border/70 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lift sm:p-4',
                      isSparkTask && 'ring-sun/40'
                    )}
                  >
                    <span
                      className={cn(
                        'flex size-11 shrink-0 items-center justify-center rounded-2xl',
                        task.status === TaskStatus.PAUSED ? 'bg-sun-soft text-sun-strong' : 'bg-primary-soft text-primary-strong'
                      )}
                    >
                      {task.status === TaskStatus.PAUSED ? (
                        <PauseCircle className="size-5" aria-hidden="true" />
                      ) : (
                        <PlayCircle className="size-5" aria-hidden="true" />
                      )}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h3 className="min-w-0 truncate font-semibold text-foreground">{task.title}</h3>
                        {task.study?.extraOf != null && <Badge variant="primary" size="sm">额外练习</Badge>}
                        {isSparkTask && <Zap className="size-4 shrink-0 fill-sun text-sun" aria-label="闪电时段" />}
                        {renderDifficulty(task.difficulty)}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-muted-foreground">
                        {task.study?.extraOf == null && practiceNote(task)}
                        {task.tags.slice(0, 3).map(tag => (
                          <Badge key={tag} variant="neutral" size="sm" className="rounded-full">#{tag}</Badge>
                        ))}
                        <span className="inline-flex items-center gap-1">
                          <Clock className="size-3.5" aria-hidden="true" />
                          {task.status === TaskStatus.PAUSED ? (
                            <>
                              <LiveTimer
                                taskId={task.id!}
                                baseActTime={task.act_time}
                                status={task.status}
                                className="font-mono tabular-nums text-sun-strong"
                              />
                              <span>/ 预估 {formatDuration(task.est_time)}</span>
                            </>
                          ) : (
                            <>预估 {formatDuration(task.est_time)}</>
                          )}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={(e) => { e.stopPropagation(); handleStartTask(task); }}
                        className="h-10 gap-1.5 rounded-full px-3.5 max-sm:w-11 max-sm:px-0"
                        aria-label={task.status === TaskStatus.PAUSED ? `继续 ${task.title}` : `开始 ${task.title}`}
                      >
                        <PlayCircle className="size-4" aria-hidden="true" />
                        <span className="max-sm:sr-only">{task.status === TaskStatus.PAUSED ? '继续' : '开始'}</span>
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={(e) => { e.stopPropagation(); handleCompleteTask(task); }}
                        className="size-10 text-mint-strong hover:bg-mint-soft"
                        aria-label={`完成 ${task.title}`}
                        title="标记完成"
                      >
                        <CheckCircle2 className="size-[18px]" aria-hidden="true" />
                      </Button>
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Button
                              size="icon"
                              variant="ghost"
                              className="size-10"
                              aria-label={`更多操作：${task.title}`}
                            />
                          }
                        >
                          <MoreVertical className="size-4" aria-hidden="true" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent side="bottom" align="end" sideOffset={6} className="w-44">
                          <DropdownMenuItem onClick={() => setSelectedTask(task)}>
                            <Eye className="size-4" aria-hidden="true" /> 查看详情
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => { handleStartTask(task); }}>
                            <PlayCircle className="size-4" aria-hidden="true" /> {task.status === TaskStatus.PAUSED ? '继续专注' : '开始专注'}
                          </DropdownMenuItem>
                          {canPostpone(task) && <DropdownMenuItem onClick={()=>setPostpone(task)}>改天继续</DropdownMenuItem>}
                          {!task.study?.period && task.act_time === 0 && (
                            <DropdownMenuItem variant="destructive" onClick={() => setTaskToDelete(task)}>
                              <Trash2 className="size-4" aria-hidden="true" /> 删除任务
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* 已完成 */}
        {completedTasks.length > 0 && (
          <section className="animate-rise space-y-3">
            <div className="flex items-center justify-between">
              <SectionHeading
                title="已完成"
                count={completedTasks.length}
                toneClass="bg-mint"
                className="flex-1"
              />
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowCompleted(v => !v)}
                aria-expanded={showCompleted}
                className="rounded-full text-muted-foreground"
              >
                {showCompleted ? '收起' : '展开'}
                <ChevronDown className={cn('size-4 transition-transform', showCompleted && 'rotate-180')} aria-hidden="true" />
              </Button>
            </div>

            {showCompleted && (
              <div className="overflow-hidden rounded-[20px] bg-card shadow-soft ring-1 ring-border/70">
                {completedTasks.map((task, index) => {
                  const ratio = calculateDeviationRatio(task);
                  const isNA = ratio === -1;
                  const isGood = isNA ? true : ratio <= 1.0;
                  const ratioPercent = isNA ? 0 : Math.round(ratio * 100);
                  return (
                    <div
                      key={task.id}
                      onClick={() => setSelectedTask(task)}
                      className={cn(
                        'group relative flex cursor-pointer items-center gap-3 px-4 py-3 transition-colors hover:bg-mint-soft/25',
                        index > 0 && 'border-t border-border/60'
                      )}
                    >
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-mint-soft text-mint-strong">
                        <CheckCircle2 className="size-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-muted-foreground line-through decoration-border">
                          {task.title}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          {task.study?.extraOf != null && <Badge variant="primary" size="sm">额外练习</Badge>}
                          {task.is_school_done ? (
                            <Badge variant="neutral" size="sm" className="rounded-full">校内完成</Badge>
                          ) : (
                            <Badge variant={isGood ? 'mint' : 'destructive'} size="sm" className="rounded-full">
                              {ratioPercent}% 用时
                            </Badge>
                          )}
                          {renderDifficulty(task.difficulty)}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-mono text-xs font-semibold text-foreground tabular-nums">
                          {task.is_school_done && !task.act_time ? '用时未填' : isNA ? formatDuration(task.act_time) : `${formatDuration(task.act_time)} / ${formatDuration(task.est_time)}`}
                        </p>
                        <div className="mt-1 h-1 w-20 overflow-hidden rounded-full bg-muted">
                          <div
                            className={cn('h-full rounded-full', isNA ? 'bg-muted-foreground/40' : isGood ? 'bg-mint' : 'bg-destructive')}
                            style={{ width: `${isNA ? 100 : Math.min(ratioPercent, 100)}%` }}
                          />
                        </div>
                      </div>
                      <ArrowRight className="size-4 shrink-0 text-muted-foreground/40 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden="true" />
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>

      <AddTaskDialog onTaskAdded={loadTasks} defaultStatus={TaskStatus.PENDING} />

      {/* 切换任务确认 */}
      <Dialog open={!!taskToSwitch} onOpenChange={(open) => !open && setTaskToSwitch(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="flex size-9 items-center justify-center rounded-xl bg-sun-soft text-sun-strong">
                <Target className="size-[18px]" aria-hidden="true" />
              </span>
              切换专注任务？
            </DialogTitle>
            <DialogDescription className="pt-1">
              任务 <strong className="text-foreground">{runningTaskForSwitch?.title}</strong> 正在执行中。
              先暂停它，再切换到 <strong className="text-foreground">{taskToSwitch?.title}</strong>？
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="mt-3">
            <Button variant="outline" onClick={() => setTaskToSwitch(null)}>继续当前专注</Button>
            <Button onClick={confirmSwitch}>暂停并开始新任务</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 删除确认 */}
      <Dialog open={!!taskToDelete} onOpenChange={(open) => !open && setTaskToDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="flex size-9 items-center justify-center rounded-xl bg-destructive-soft text-destructive">
                <Trash2 className="size-[18px]" aria-hidden="true" />
              </span>
              删除这个任务？
            </DialogTitle>
            <DialogDescription className="pt-1">
              任务 <strong className="text-foreground">{taskToDelete?.title}</strong> 尚未执行。删除后不可恢复，也不会计入统计。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="mt-3">
            <Button variant="outline" onClick={() => setTaskToDelete(null)}>取消</Button>
            <Button
              variant="destructive"
              onClick={async () => {
                if (taskToDelete?.id) {
                  await TaskService.delete(taskToDelete.id);
                  setTaskToDelete(null);
                  loadTasks();
                }
              }}
            >
              确认删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 沉浸转场 */}
      {isTransitioning && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#101430]/95 backdrop-blur-md animate-in fade-in duration-500">
          <div className="relative flex flex-col items-center text-center animate-in zoom-in-95 duration-500 delay-150">
            <div className="relative mb-8 flex size-28 items-center justify-center">
              <span className="absolute inset-0 rounded-full border border-white/20 animate-ring-pulse" aria-hidden="true" />
              <span className="absolute inset-3 rounded-full border border-white/10 animate-breathe" aria-hidden="true" />
              <Wind className="size-9 text-white/85" aria-hidden="true" />
            </div>
            <h2 className="font-display text-2xl font-bold tracking-[0.12em] text-white/95">
              深呼吸{profileName ? `，${profileName}` : ''}
            </h2>
            <p className="mt-3 text-sm text-white/65">
              准备进入
              <span className="mx-1.5 font-semibold text-sky">{transitionTaskName}</span>
              的时间
            </p>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={clearTodayOpen}
        onOpenChange={setClearTodayOpen}
        title="清空今日重置"
        description="确定要清空今天的所有任务和记录吗？如果你不小心导入了错误的批量文本，这是一个很好的后悔药。此操作不可恢复。"
        confirmText="清空"
        cancelText="取消"
        isDestructive={true}
        onConfirm={async () => {
          const today = localDay();
          await DataService.clearTodayData(today);
          await loadTasks();
        }}
      />

      <TaskDetailWorkbench
        task={selectedTask}
        open={!!selectedTask}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedTask(null);
            loadTasks();
          }
        }}
        onDataChanged={loadTasks}
        onRequestComplete={(t) => {
          setFeedbackTask(t);
          setSelectedTask(null);
        }}
      />

      <TaskFeedbackDialog
        task={feedbackTask}
        open={!!feedbackTask}
        onOpenChange={(open) => !open && setFeedbackTask(null)}
        onConfirm={handleConfirmFeedback}
      />
      {postpone && <TaskActionDialog task={postpone} kind="later" close={()=>setPostpone(null)} onSaved={loadTasks}/>}
      <GhostTimerDialog
        task={ghostTask}
        open={!!ghostTask}
        onOpenChange={(open) => !open && setGhostTask(null)}
        onSaved={() => {
          setGhostTask(null);
          loadTasks();
        }}
      />
    </>
  );
}
