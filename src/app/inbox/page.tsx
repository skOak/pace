'use client';
import { useStudyUpdates } from '@/components/providers/useStudyUpdates';

import { localDay } from '@/lib/day';
import { useState, useEffect, useCallback, useRef } from 'react';
import { TaskService } from '@/services/task-service';
import { TaskStatus, type Task } from '@/lib/types';
import { ensureDbReady } from '@/lib/db';
import { DbErrorScreen } from '@/components/DbErrorScreen';
import { AddTaskDialog } from '@/components/AddTaskDialog';
import { TaskDetailWorkbench } from '@/components/TaskDetailWorkbench';
import { PageHeader } from '@/components/app/page-header';
import { SectionHeading } from '@/components/app/section-heading';
import { EmptyState } from '@/components/app/empty-state';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { TONE } from '@/lib/tones';
import { cn } from '@/lib/utils';
import {
  Inbox,
  Trash2,
  CalendarCheck2,
  Plus,
  StickyNote,
  Clock3,
  Star,
  ListChecks,
  CheckCircle2,
  Loader2,
  Sparkles,
  CornerDownLeft,
} from 'lucide-react';

/** 用相对时间展示草稿创建时间，超过一周回落为 MM/DD */
function formatRelativeTime(iso: string): string {
  const created = new Date(iso);
  if (Number.isNaN(created.getTime())) return '';
  const diffMin = Math.floor((Date.now() - created.getTime()) / 60000);
  if (diffMin < 1) return '刚刚';
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} 小时前`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay === 1) return '昨天';
  if (diffDay < 7) return `${diffDay} 天前`;
  return `${created.getMonth() + 1}/${created.getDate()}`;
}

function InboxSkeleton() {
  return (
    <div className="space-y-6 sm:space-y-8" aria-busy="true" aria-label="正在加载收集箱">
      <div className="flex items-start gap-3.5">
        <Skeleton className="size-12 shrink-0 rounded-2xl" />
        <div className="w-full space-y-2">
          <Skeleton className="h-7 w-40" />
          <Skeleton className="h-4 w-64 max-w-full" />
        </div>
      </div>
      <Skeleton className="h-[136px] rounded-[24px]" />
      <div className="space-y-3">
        <Skeleton className="h-5 w-36" />
        <Skeleton className="h-[96px] rounded-[22px]" />
        <Skeleton className="h-[96px] rounded-[22px]" />
        <Skeleton className="h-[96px] rounded-[22px]" />
      </div>
    </div>
  );
}

export default function InboxPage() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [dbError, setDbError] = useState(false);
  const [taskToDelete, setTaskToDelete] = useState<Task | null>(null);
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);

  // 快速捕获
  const [draftTitle, setDraftTitle] = useState('');
  const [capturing, setCapturing] = useState(false);
  const [movingAll, setMovingAll] = useState(false);
  const [flashMessage, setFlashMessage] = useState<string | null>(null);
  const captureInputRef = useRef<HTMLInputElement>(null);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showFlash = useCallback((message: string) => {
    setFlashMessage(message);
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    flashTimerRef.current = setTimeout(() => setFlashMessage(null), 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    };
  }, []);

  const loadTasks = useCallback(async () => {
    try {
      await ensureDbReady();
      const drafts = await TaskService.getByStatus(TaskStatus.DRAFT);
      setTasks(drafts);
      setSelectedTask(prev => {
        if (!prev) return null;
        return drafts.find((t: Task) => t.id === prev.id) || null;
      });
    } catch (error) {
      console.error('加载任务失败:', error);
      setDbError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useStudyUpdates(loadTasks);
  useEffect(() => {
    loadTasks();
  }, [loadTasks]);

  /** 快速捕获：不打断当前心流，先丢进收集箱 */
  const handleCapture = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const title = draftTitle.trim();
    if (!title || capturing) return;

    setCapturing(true);
    try {
      await TaskService.create({ title, status: TaskStatus.DRAFT, est_time: 0 });
      setDraftTitle('');
      await loadTasks();
      showFlash('已收进收集箱');
      captureInputRef.current?.focus();
    } catch (error) {
      console.error('创建草稿失败:', error);
    } finally {
      setCapturing(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!taskToDelete?.id) return;
    try {
      await TaskService.delete(taskToDelete.id);
      setTaskToDelete(null);
      await loadTasks();
    } catch (error) {
      console.error('删除任务失败:', error);
    }
  };

  const handleMoveToToday = async (id: number) => {
    try {
      const today = localDay();
      await TaskService.update(id, { status: TaskStatus.PENDING, date: today });
      await loadTasks();
    } catch (error) {
      console.error('移动任务失败:', error);
    }
  };

  const handleMoveAllToToday = async () => {
    if (movingAll) return;
    setMovingAll(true);
    try {
      const today = localDay();
      for (const task of tasks) {
        if (typeof task.id === 'number') {
          await TaskService.update(task.id, { status: TaskStatus.PENDING, date: today });
        }
      }
      await loadTasks();
      showFlash('草稿已全部排入今天');
    } catch (error) {
      console.error('批量移动任务失败:', error);
    } finally {
      setMovingAll(false);
    }
  };

  if (dbError) {
    return <DbErrorScreen />;
  }

  if (loading) {
    return <InboxSkeleton />;
  }

  return (
    <>
      <div className="animate-rise space-y-6 sm:space-y-8">
        <PageHeader
          icon={Inbox}
          tone="coral"
          eyebrow="INBOX"
          title="收集箱"
          subtitle={
            <>
              先接住每一个想法，晚点再安排日期与时长 ·{' '}
              <span className="whitespace-nowrap font-semibold text-accent-strong tabular-nums">{tasks.length} 条草稿待整理</span>
            </>
          }
          actions={
            tasks.length > 1 ? (
              <Button
                variant="outline"
                onClick={handleMoveAllToToday}
                disabled={movingAll}
                className="h-11 border-accent/25 bg-card text-accent-strong hover:border-accent/40 hover:bg-coral-soft hover:text-accent-strong sm:h-10"
              >
                {movingAll ? <Loader2 className="animate-spin" aria-hidden="true" /> : <ListChecks aria-hidden="true" />}
                全部排入今天
              </Button>
            ) : undefined
          }
        />

        {/* 快速捕获 */}
        <Card className="relative overflow-hidden rounded-[24px] p-0 shadow-soft ring-1 ring-accent/15">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-16 right-0 size-48 rounded-full bg-coral-soft opacity-70 blur-3xl"
          />
          <div className="relative flex items-start gap-3 p-4 sm:p-5">
            <span className={cn('hidden size-11 shrink-0 items-center justify-center rounded-2xl ring-1 ring-inset sm:flex', TONE.coral.chip, TONE.coral.border)}>
              <Sparkles className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-display text-[11px] font-bold tracking-[0.16em] text-accent-strong uppercase">Quick capture</p>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">先收进来，不用立刻决定什么时候做。</p>
              <form onSubmit={handleCapture} className="mt-3 flex flex-col gap-2 sm:flex-row">
                <Input
                  ref={captureInputRef}
                  value={draftTitle}
                  onChange={(event) => setDraftTitle(event.target.value)}
                  placeholder="此刻想到什么？例如：问老师下周考试范围"
                  aria-label="快速捕获一个想法"
                  maxLength={200}
                  className="h-12 flex-1 border-accent/20 bg-card text-[15px] focus-visible:border-accent/60 focus-visible:ring-accent/15"
                />
                <Button
                  type="submit"
                  disabled={capturing}
                  className="h-12 bg-accent-strong px-5 text-white shadow-[0_10px_24px_-12px_rgb(255_107_74/0.65)] hover:brightness-95 sm:w-auto"
                >
                  {capturing ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Plus aria-hidden="true" />}
                  收进收集箱
                </Button>
              </form>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <CornerDownLeft className="size-3.5" aria-hidden="true" />
                  回车快速收纳 · 草稿不会挤进今天的日程
                </span>
                {flashMessage ? (
                  <span role="status" className="inline-flex items-center gap-1 font-semibold text-accent-strong">
                    <CheckCircle2 className="size-3.5" aria-hidden="true" />
                    {flashMessage}
                  </span>
                ) : null}
              </div>
            </div>
          </div>
        </Card>

        {/* 草稿列表 */}
        <section className="space-y-3">
          <SectionHeading
            title="待整理草稿"
            count={tasks.length}
            toneClass="bg-accent"
            description={tasks.length > 0 ? '点击卡片查看详情，或直接排入今天开始安排。' : undefined}
          />

          {tasks.length === 0 ? (
            <EmptyState
              icon={Inbox}
              tone="coral"
              title="收集箱空空如也"
              description="把一闪而过的念头先放进来，等有空再决定它属于哪一天。"
              action={
                <Button
                  onClick={() => captureInputRef.current?.focus()}
                  className="h-11 bg-accent-strong px-5 text-white shadow-[0_10px_24px_-12px_rgb(255_107_74/0.65)] hover:brightness-95"
                >
                  <Plus aria-hidden="true" />
                  写下第一个想法
                </Button>
              }
            />
          ) : (
            <div className="stagger-children grid gap-3">
              {tasks.map((task) => (
                <article
                  key={task.id}
                  onClick={() => setSelectedTask(task)}
                  className="group relative cursor-pointer overflow-hidden rounded-[22px] bg-card shadow-soft ring-1 ring-border/70 transition-[box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:shadow-lift focus-within:ring-accent/30"
                >
                  {/* 便签纸顶部色条 + 柔和纸面 */}
                  <span aria-hidden="true" className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-accent via-sun/70 to-grape/50" />
                  <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-coral-soft/60 to-transparent" />

                  <div className="relative flex flex-wrap items-start gap-x-4 gap-y-3 p-4 sm:p-5">
                    <div className="flex min-w-0 flex-1 basis-full items-start gap-3.5 sm:basis-0">
                      <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset', TONE.coral.chip, TONE.coral.border)}>
                        <StickyNote className="size-[18px]" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            setSelectedTask(task);
                          }}
                          className="block w-full rounded-md text-left font-sans outline-none focus-visible:ring-[3px] focus-visible:ring-accent/30"
                        >
                          <h3 className="line-clamp-2 font-display text-[15px] leading-snug font-bold text-foreground transition-colors group-hover:text-accent-strong sm:text-base">
                            {task.title}
                          </h3>
                        </button>
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] font-medium text-muted-foreground">
                          <span className="inline-flex items-center gap-1" suppressHydrationWarning>
                            <Clock3 className="size-3.5" aria-hidden="true" />
                            {formatRelativeTime(task.created_at)}
                          </span>
                          {typeof task.difficulty === 'number' && task.difficulty > 0 ? (
                            <span className="inline-flex items-center gap-0.5" aria-label={`难度 ${task.difficulty} 星`}>
                              {Array.from({ length: Math.min(5, task.difficulty) }).map((_, index) => (
                                <Star key={index} className="size-3.5 fill-sun text-sun" aria-hidden="true" />
                              ))}
                            </span>
                          ) : null}
                          {task.tags.length > 0 ? (
                            <span className="flex flex-wrap items-center gap-1">
                              {task.tags.map((tag) => (
                                <Badge key={tag} variant="coral" size="sm">
                                  {tag}
                                </Badge>
                              ))}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    <div className="flex w-full shrink-0 items-center gap-2 sm:w-auto sm:self-center">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`删除草稿：${task.title}`}
                        title="删除草稿"
                        onClick={(event) => {
                          event.stopPropagation();
                          setTaskToDelete(task);
                        }}
                        className="size-11 text-muted-foreground hover:bg-destructive-soft hover:text-destructive focus-visible:bg-destructive-soft focus-visible:text-destructive sm:size-9"
                      >
                        <Trash2 className="size-[18px]" aria-hidden="true" />
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={(event) => {
                          event.stopPropagation();
                          if (typeof task.id === 'number') handleMoveToToday(task.id);
                        }}
                        title="排入今天"
                        className="h-11 flex-1 border-accent/25 bg-card text-accent-strong hover:border-accent/40 hover:bg-coral-soft hover:text-accent-strong sm:h-9 sm:flex-none"
                      >
                        <CalendarCheck2 className="size-4" aria-hidden="true" />
                        排入今天
                      </Button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* 添加草稿的 FAB 置于动画外层（保持原有行为） */}
      <AddTaskDialog onTaskAdded={loadTasks} defaultStatus={TaskStatus.DRAFT} />

      {/* 删除草稿确认对话框 */}
      <Dialog open={!!taskToDelete} onOpenChange={(open) => !open && setTaskToDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2.5">
              <span className="flex size-9 items-center justify-center rounded-xl bg-destructive-soft text-destructive ring-1 ring-destructive/20 ring-inset">
                <Trash2 className="size-[18px]" aria-hidden="true" />
              </span>
              确定删除草稿？
            </DialogTitle>
            <DialogDescription>
              草稿 <strong>{taskToDelete?.title}</strong> 将被永久删除。此操作不可恢复。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="mt-4">
            <Button variant="outline" onClick={() => setTaskToDelete(null)}>取消</Button>
            <Button variant="destructive" onClick={handleDeleteConfirm}>确认删除</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
      />
    </>
  );
}