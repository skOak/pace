'use client';
import { useStudyUpdates } from '@/components/providers/useStudyUpdates';

import { useAuth } from '@/components/providers/AuthProvider';
import { useCallback, useEffect, useState, use, type ComponentProps, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import {
  type LucideIcon,
  Activity,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  Clock,
  MessageSquare,
  PenLine,
  Plus,
  RotateCcw,
  Send,
  Target,
  TrendingUp,
  TriangleAlert,
  Users,
} from 'lucide-react';
import { GoalService } from '@/services/goal-service';
import { GoalStatus, type Goal, type GoalComment, type Task } from '@/lib/types';
import { cn } from '@/lib/utils';
import { TONE, type Tone } from '@/lib/tones';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ProgressRing } from '@/components/ui/progress-ring';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { EmptyState } from '@/components/app/empty-state';
import {
  DifficultyStars,
  formatMinutes,
  getDeadlineInfo,
  type DeadlineUrgency,
} from '@/components/goals/goal-card';
import { GoalEditorDialog } from '@/components/goals/goal-editor-dialog';
import { GoalSessionDialog } from '@/components/goals/goal-session-dialog';
import { MarkdownViewer } from '@/components/MarkdownViewer';
import { VideoEmbed } from '@/components/VideoEmbed';
import { TaskDetailWorkbench } from '@/components/TaskDetailWorkbench';

type BadgeVariant = ComponentProps<typeof Badge>['variant'];

const SESSION_STATUS: Record<string, { label: string; variant: BadgeVariant }> = {
  PENDING: { label: '待办', variant: 'neutral' },
  RUNNING: { label: '进行中', variant: 'primary' },
  PAUSED: { label: '已暂停', variant: 'sun' },
  COMPLETED: { label: '已完成', variant: 'mint' },
  DEFERRED: { label: '已另行安排', variant: 'neutral' },
  EXPIRED: { label: '已过期', variant: 'destructive' },
  DRAFT: { label: '草稿', variant: 'neutral' },
};

const DEADLINE_BADGE: Record<DeadlineUrgency, BadgeVariant> = {
  overdue: 'destructive',
  today: 'sun',
  soon: 'sun',
  normal: 'neutral',
};

const formatSessionDate = (iso: string) =>
  new Date(iso).toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });

const formatCommentTime = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** 详情页复用的分栏卡片：图标胶囊 + 标题 + 数量 + 操作。 */
function Panel({
  icon: Icon,
  title,
  count,
  action,
  tone = 'grape',
  className,
  children,
}: {
  icon: LucideIcon;
  title: string;
  count?: number;
  action?: ReactNode;
  tone?: Tone;
  className?: string;
  children: ReactNode;
}) {
  const t = TONE[tone];
  return (
    <Card className={cn('gap-0 py-0', className)}>
      <div className="flex items-center justify-between gap-2 border-b border-border/70 px-5 py-4">
        <div className="flex min-w-0 items-center gap-2">
          <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-xl', t.chip)}>
            <Icon className="size-4" aria-hidden="true" />
          </span>
          <h2 className="truncate font-display text-base font-extrabold tracking-tight text-foreground">{title}</h2>
          {typeof count === 'number' ? (
            <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold text-muted-foreground tabular-nums">
              {count}
            </span>
          ) : null}
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      <div className="px-5 py-4">{children}</div>
    </Card>
  );
}

export default function GoalDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const router = useRouter();
  const resolvedParams = use(params);
  const goalId = resolvedParams.id;

  const [goal, setGoal] = useState<Goal | null>(null);
  const [progressTime, setProgressTime] = useState(0);
  const [sessions, setSessions] = useState<Task[]>([]);
  const [comments, setComments] = useState<GoalComment[]>([]);

  const [loading, setLoading] = useState(true);
  const [newComment, setNewComment] = useState('');
  const {space,homeOrigin}=useAuth();
  const [manualRole, setUserRole] = useState<'child' | 'parent'>('child');
  const userRole=homeOrigin?(space?'parent':'child'):manualRole;
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [isSessionDialogOpen, setIsSessionDialogOpen] = useState(false);
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [workbenchOpen, setWorkbenchOpen] = useState(false);

  const fetchData = useCallback(async () => {
    try {
      const fetchedGoal = await GoalService.getById(goalId);
      if (!fetchedGoal) setGoal(null);
      if (fetchedGoal) {
        setGoal(fetchedGoal);
        const [time, sess, comms] = await Promise.all([
          GoalService.getGoalProgress(goalId),
          GoalService.getSessionsByGoalId(goalId),
          GoalService.getComments(goalId),
        ]);
        setProgressTime(time);
        const sortedSessions = sess.sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at));
        setSessions(sortedSessions);
        setComments(comms);

        setSelectedTask(current => {
          if (!current) return current;
          return sortedSessions.find(s => s.id === current.id) || current;
        });
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [goalId]);

  useStudyUpdates(fetchData);
  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const handlePostComment = async () => {
    if (!newComment.trim()) return;
    try {
      await GoalService.addComment(goalId, userRole, newComment.trim());
      setNewComment('');
      const comms = await GoalService.getComments(goalId);
      setComments(comms);
    } catch (err) {
      console.error('Failed to post comment', err);
    }
  };

  const handleToggleStatus = async () => {
    if (!goal) return;
    const isEnded = goal.status === GoalStatus.DONE || goal.status === GoalStatus.ARCHIVED;
    await GoalService.update(goal.id, { status: isEnded ? GoalStatus.ACTIVE : GoalStatus.DONE });
    fetchData();
  };

  const handleBack = () => {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      router.back();
    } else {
      router.push('/goals');
    }
  };

  if (loading) {
    return (
      <div className="space-y-4 md:space-y-6" aria-busy="true" aria-label="正在加载目标详情">
        <Skeleton className="h-16 rounded-[22px]" />
        <Skeleton className="h-44 rounded-[24px]" />
        <div className="grid gap-4 md:grid-cols-2 md:gap-5">
          <Skeleton className="h-80 rounded-[22px]" />
          <div className="space-y-4 md:space-y-5">
            <Skeleton className="h-48 rounded-[22px]" />
            <Skeleton className="h-64 rounded-[22px]" />
          </div>
        </div>
      </div>
    );
  }

  if (!goal) {
    return (
      <EmptyState
        icon={Target}
        tone="grape"
        title="长线目标不存在或已被删除"
        description="目标可能已经被删除，或者链接已经失效。回到目标列表看看其它的长期挑战吧。"
        action={
          <Button onClick={() => router.push('/goals')} className="h-11 gap-2 sm:h-10">
            <ArrowLeft className="size-4" aria-hidden="true" />
            返回目标列表
          </Button>
        }
      />
    );
  }

  const total = goal.total_estimated_duration || 0;
  const progressRatio = total > 0 ? Math.min(100, Math.round((progressTime / total) * 100)) : 0;
  const remainingTime = Math.max(0, total - progressTime);
  const isOvertime = progressTime > total;
  const isEnded = goal.status === GoalStatus.DONE || goal.status === GoalStatus.ARCHIVED;
  const deadline = getDeadlineInfo(goal.deadline);

  return (
    <div className="space-y-4 md:space-y-6">
      {/* 顶部栏：移动端吸附在 h-14 的 MobileTopBar 下方，桌面端贴顶。
          使用近乎不透明的卡片底 + 模糊，避免滚动内容透过标题栏。 */}
      <header className="sticky top-14 z-20 -mx-4 -mt-4 border-b border-border/70 bg-card px-4 py-3 shadow-[0_10px_24px_-22px_rgb(26_33_64/0.45)] sm:-mx-6 sm:px-6 md:top-0 md:-mx-8 md:-mt-8 md:bg-card/85 md:px-8 md:py-4 md:backdrop-blur-xl">
        <div className="flex flex-col gap-2.5 md:flex-row md:items-start md:justify-between md:gap-4">
          <div className="flex min-w-0 items-start gap-2.5">
            <Button
              variant="ghost"
              size="icon-lg"
              aria-label="返回目标列表"
              onClick={handleBack}
              className="shrink-0 text-muted-foreground"
            >
              <ArrowLeft className="size-5" aria-hidden="true" />
            </Button>

            <span
              aria-hidden="true"
              className="mt-0.5 flex size-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-grape to-sky text-white shadow-soft ring-1 ring-inset ring-white/25"
            >
              <Target className="size-5" />
            </span>

            <div className="min-w-0 flex-1 pt-0.5">
              <div className="flex items-start gap-1">
                <h1 className="min-w-0 flex-1 line-clamp-2 font-display text-lg leading-snug font-extrabold tracking-tight break-words text-foreground sm:text-xl">
                  {goal.title}
                </h1>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="编辑目标"
                  onClick={() => setIsEditorOpen(true)}
                  className="shrink-0 text-muted-foreground"
                >
                  <PenLine className="size-4" aria-hidden="true" />
                </Button>
              </div>

              <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[11px] font-semibold text-muted-foreground">
                {deadline ? (
                  <Badge
                    variant={isEnded ? 'neutral' : DEADLINE_BADGE[deadline.urgency]}
                    size="sm"
                    title={`截止 ${deadline.dateLabel}`}
                  >
                    <CalendarDays aria-hidden="true" />
                    {isEnded ? `截止 ${deadline.dateLabel}` : deadline.label}
                    {!isEnded && deadline.urgency !== 'normal' ? (
                      <span className="opacity-70">· {deadline.dateLabel}</span>
                    ) : null}
                  </Badge>
                ) : (
                  <Badge variant="neutral" size="sm">
                    <CalendarDays aria-hidden="true" />
                    未设截止
                  </Badge>
                )}
                <span className="inline-flex items-center gap-1">
                  <DifficultyStars level={goal.difficulty} muted={isEnded} />
                  <span className="sr-only">主观难度</span>
                </span>
                {isEnded ? (
                  <Badge variant="neutral" size="sm">
                    已结束
                  </Badge>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 md:shrink-0">
            <Button
              variant="outline"
              onClick={handleToggleStatus}
              className={cn(
                'h-11 flex-1 gap-1.5 sm:h-10 md:flex-none',
                isEnded
                  ? undefined
                  : 'border-sun/30 bg-sun-soft text-sun-strong hover:border-sun/40 hover:bg-sun/25 hover:text-sun-strong'
              )}
            >
              {isEnded ? (
                <RotateCcw className="size-4" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="size-4" aria-hidden="true" />
              )}
              {isEnded ? '重启目标' : '结束目标'}
            </Button>

            {!isEnded ? (
              <Button
                onClick={() => setIsSessionDialogOpen(true)}
                className="h-11 flex-1 gap-1.5 bg-grape shadow-glow hover:bg-grape-strong sm:h-10 md:flex-none"
              >
                <CalendarPlus className="size-4" aria-hidden="true" />
                导入今日任务
              </Button>
            ) : null}
          </div>
        </div>
      </header>

      {/* 进度概览 */}
      <section
        aria-label="执行进度"
        className="relative animate-rise overflow-hidden rounded-[24px] bg-card p-5 shadow-soft ring-1 ring-border/70 sm:p-6"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-20 size-64 rounded-full bg-grape-soft/70 blur-3xl"
        />
        <div className="relative flex flex-col items-center gap-5 sm:flex-row sm:items-center sm:gap-6">
          <ProgressRing
            value={progressRatio}
            size={124}
            strokeWidth={11}
            color={isEnded ? 'var(--muted-foreground)' : isOvertime ? 'var(--destructive)' : 'var(--grape)'}
            className="shrink-0"
            label={`目标完成度 ${progressRatio}%`}
          >
            <span className="font-display text-[26px] leading-none font-extrabold text-foreground tabular-nums">
              {progressRatio}%
            </span>
            <span className="mt-1 text-[10px] font-bold tracking-wide text-muted-foreground">执行进度</span>
          </ProgressRing>

          <div className="w-full min-w-0 flex-1 space-y-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-lg font-extrabold tracking-tight text-foreground">进度概览</h2>
              {isEnded ? (
                <Badge variant="neutral">
                  <CheckCircle2 aria-hidden="true" />
                  已结束
                </Badge>
              ) : isOvertime ? (
                <Badge variant="destructive">
                  <TriangleAlert aria-hidden="true" />
                  已超预算
                </Badge>
              ) : progressRatio >= 100 ? (
                <Badge variant="mint">
                  <CheckCircle2 aria-hidden="true" />
                  预算已达成
                </Badge>
              ) : (
                <Badge variant="grape">
                  <TrendingUp aria-hidden="true" />
                  稳步推进
                </Badge>
              )}
            </div>

            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
              <div className="rounded-xl bg-muted/50 px-3 py-2">
                <dt className="text-[10px] font-bold tracking-wide text-muted-foreground">已投入</dt>
                <dd className="font-display text-base font-extrabold text-foreground tabular-nums">
                  {formatMinutes(progressTime)}
                </dd>
              </div>
              <div className="rounded-xl bg-muted/50 px-3 py-2">
                <dt className="text-[10px] font-bold tracking-wide text-muted-foreground">总预算</dt>
                <dd className="font-display text-base font-extrabold text-foreground tabular-nums">
                  {formatMinutes(total)}
                </dd>
              </div>
              <div
                className={cn(
                  'col-span-2 rounded-xl px-3 py-2 sm:col-span-1',
                  isEnded ? 'bg-muted/60' : isOvertime ? 'bg-destructive-soft' : 'bg-grape-soft/70'
                )}
              >
                <dt
                  className={cn(
                    'text-[10px] font-bold tracking-wide',
                    isEnded ? 'text-muted-foreground' : isOvertime ? 'text-destructive' : 'text-grape-strong'
                  )}
                >
                  {isOvertime ? '超出' : '剩余'}
                </dt>
                <dd
                  className={cn(
                    'font-display text-base font-extrabold tabular-nums',
                    isEnded ? 'text-muted-foreground' : isOvertime ? 'text-destructive' : 'text-grape-strong'
                  )}
                >
                  {isOvertime ? formatMinutes(progressTime - total) : formatMinutes(remainingTime)}
                </dd>
              </div>
            </dl>

            <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <div
                className={cn(
                  'h-full rounded-full transition-[width] duration-700 ease-out',
                  isEnded ? 'bg-muted-foreground/40' : isOvertime ? 'bg-destructive' : 'bg-gradient-to-r from-grape to-sky'
                )}
                style={{ width: `${progressRatio}%` }}
              />
            </div>

            {isEnded ? (
              <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <RotateCcw className="size-3.5 shrink-0" aria-hidden="true" />
                目标已结束，重启后可以继续在这里记录投入。
              </p>
            ) : isOvertime ? (
              <p className="flex items-start gap-2 rounded-xl bg-destructive-soft px-3 py-2.5 text-xs leading-relaxed font-semibold text-destructive">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                已超出预算 {formatMinutes(progressTime - total)}，可以考虑调整总预算，或先收尾当前阶段。
              </p>
            ) : (
              <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Clock className="size-3.5 shrink-0" aria-hidden="true" />
                剩余 {formatMinutes(remainingTime)}，按当前节奏继续推进。
              </p>
            )}
          </div>
        </div>
      </section>

      {/* 内容区：左侧资料，右侧工作台（片段 + 日记） */}
      <div className="grid items-start gap-4 animate-rise md:grid-cols-2 md:gap-5">
        <Panel
          icon={BookOpen}
          title="项目背景与资料"
          tone="grape"
          action={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="编辑项目资料"
              onClick={() => setIsEditorOpen(true)}
              className="text-muted-foreground"
            >
              <PenLine className="size-4" aria-hidden="true" />
            </Button>
          }
        >
          {goal.description ? (
            <div className="flex min-w-0 flex-col gap-2">
              <VideoEmbed text={goal.description} />
              <MarkdownViewer content={goal.description} />
            </div>
          ) : (
            <EmptyState
              compact
              icon={BookOpen}
              tone="grape"
              title="还没有补充资料"
              description="把参考链接、行动指南或视频整理到这里，让每次执行都不再重新找资料。"
              action={
                <Button
                  variant="secondary"
                  onClick={() => setIsEditorOpen(true)}
                  className="h-11 gap-2 sm:h-10"
                >
                  <PenLine className="size-4" aria-hidden="true" />
                  补充资料
                </Button>
              }
            />
          )}
        </Panel>

        <div className="flex min-w-0 flex-col gap-4 md:gap-5">
          <Panel
            icon={Activity}
            title="执行片段"
            count={sessions.length}
            tone="grape"
            action={
              !isEnded ? (
                <Button
                  variant="soft"
                  size="sm"
                  onClick={() => setIsSessionDialogOpen(true)}
                  className="h-11 gap-1.5 sm:h-9"
                >
                  <Plus className="size-4" aria-hidden="true" />
                  导入
                </Button>
              ) : undefined
            }
          >
            {sessions.length === 0 ? (
              <EmptyState
                compact
                icon={Activity}
                tone="grape"
                title="还没有执行片段"
                description={
                  isEnded
                    ? '这个目标没有留下执行片段。'
                    : '把大目标拆成 25 分钟能完成的小片段，今天就能迈出第一步。'
                }
                action={
                  !isEnded ? (
                    <Button
                      variant="secondary"
                      onClick={() => setIsSessionDialogOpen(true)}
                      className="h-11 gap-2 sm:h-10"
                    >
                      <CalendarPlus className="size-4" aria-hidden="true" />
                      导入今日任务
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <ul className="space-y-2">
                {sessions.map(session => {
                  const status = SESSION_STATUS[session.status] ?? {
                    label: session.status,
                    variant: 'neutral' as BadgeVariant,
                  };
                  return (
                    <li key={session.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTask(session);
                          setWorkbenchOpen(true);
                        }}
                        aria-label={`打开执行片段：${session.title}`}
                        className="group flex w-full items-center gap-2.5 rounded-2xl border border-border/70 bg-card p-3 text-left transition-[border-color,background-color] duration-200 outline-none hover:border-grape/30 hover:bg-grape-soft/40 focus-visible:ring-2 focus-visible:ring-ring/50"
                      >
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-grape-soft text-grape-strong">
                          <Activity className="size-4" aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span
                            className="block truncate text-sm font-semibold text-foreground"
                            title={session.title}
                          >
                            {session.title}
                          </span>
                          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-medium text-muted-foreground">
                            <span className="inline-flex items-center gap-1">
                              <CalendarDays className="size-3" aria-hidden="true" />
                              {session.study?.continuation ? session.date : formatSessionDate(session.created_at)}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Clock className="size-3" aria-hidden="true" />
                              <span className="tabular-nums">{formatMinutes(session.act_time || 0)}</span>
                            </span>
                          </span>
                        </span>
                        <Badge variant={status.variant} size="sm" className="shrink-0">
                          {status.label}
                        </Badge>
                        <span
                          aria-hidden="true"
                          className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-grape-soft text-grape-strong transition-colors duration-200 group-hover:bg-grape group-hover:text-white"
                        >
                          <ArrowRight className="size-4" />
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          <Panel icon={MessageSquare} title="进度日记与反馈" count={comments.length} tone="mint">
            <div className="space-y-3" aria-live="polite" aria-relevant="additions">
              {comments.length === 0 ? (
                <EmptyState
                  compact
                  icon={MessageSquare}
                  tone="mint"
                  title="还没有进度日记"
                  description="记录一次进展、困难或调整，家长也可以留下鼓励，让每次推进都有回声。"
                  action={
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => document.getElementById('goal-comment-input')?.focus()}
                      className="h-11 gap-1.5 sm:h-9"
                    >
                      <PenLine className="size-4" aria-hidden="true" />
                      写第一条
                    </Button>
                  }
                />
              ) : (
                comments.map(comment => {
                  const isParent = comment.user_role === 'parent';
                  return (
                    <div
                      key={comment.id}
                      className={cn('flex flex-col gap-1', isParent ? 'items-start' : 'items-end')}
                    >
                      <span className="flex items-center gap-1.5 px-1 text-[10px] font-semibold text-muted-foreground">
                        {isParent ? (
                          <Users className="size-3" aria-hidden="true" />
                        ) : (
                          <PenLine className="size-3" aria-hidden="true" />
                        )}
                        {isParent ? '家长点评' : '记录进度'} · {formatCommentTime(comment.created_at)}
                      </span>
                      <div
                        className={cn(
                          'max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed break-words whitespace-pre-wrap',
                          isParent
                            ? 'rounded-tl-md bg-muted text-foreground ring-1 ring-border/70'
                            : 'rounded-tr-md bg-gradient-to-br from-grape to-grape-strong text-white shadow-soft'
                        )}
                      >
                        {comment.content}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="-mx-5 -mb-4 mt-4 space-y-2.5 rounded-b-[22px] border-t border-border/70 bg-muted/30 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                {homeOrigin?<span className="text-sm font-bold text-primary-strong">{space?'家长点评':'记录进度'}</span>:                 <div role="group" aria-label="留言身份" className="inline-flex rounded-xl bg-muted p-1">
                  <button
                    type="button"
                    aria-pressed={userRole === 'child'}
                    onClick={() => setUserRole('child')}
                    className={cn(
                      'inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors sm:min-h-8',
                      userRole === 'child'
                        ? 'bg-card text-grape-strong shadow-soft'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    <PenLine className="size-3.5" aria-hidden="true" />
                    记录进度
                  </button>
                  <button
                    type="button"
                    aria-pressed={userRole === 'parent'}
                    onClick={() => setUserRole('parent')}
                    className={cn(
                      'inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors sm:min-h-8',
                      userRole === 'parent'
                        ? 'bg-card text-mint-strong shadow-soft'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    <Users className="size-3.5" aria-hidden="true" />
                    家长点评
                  </button>
                </div>}
                <span className="hidden text-[10px] font-medium text-muted-foreground sm:inline">
                  ⌘ / Ctrl + Enter 发送
                </span>
              </div>

              <div className="flex items-end gap-2">
                <Textarea
                  id="goal-comment-input"
                  aria-label={userRole === 'child' ? '记录进度' : '家长点评'}
                  rows={2}
                  className="min-h-[52px] flex-1 resize-none text-sm"
                  placeholder={
                    userRole === 'child'
                      ? '记录下现在的想法、困难或进度...'
                      : '写下鼓励的话语或调整建议...'
                  }
                  value={newComment}
                  onChange={e => setNewComment(e.target.value)}
                  onKeyDown={e => {
                    // 仅支持非中文输入状态下的 ctrl+enter 或 command+enter 发送
                    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                      e.preventDefault();
                      handlePostComment();
                    }
                  }}
                />
                <Button
                  size="icon-lg"
                  aria-label="发送留言"
                  onClick={handlePostComment}
                  disabled={!newComment.trim()}
                  className="bg-grape hover:bg-grape-strong"
                >
                  <Send className="size-5" aria-hidden="true" />
                </Button>
              </div>
            </div>
          </Panel>
        </div>
      </div>

      {/* 顶部按钮调用的 导入片段 对话框 */}
      <GoalSessionDialog
        open={isSessionDialogOpen}
        onOpenChange={setIsSessionDialogOpen}
        onSessionAdded={fetchData}
        goal={goal}
      />

      {/* 隐藏的 GoalEditorDialog 用于内容编辑 */}
      <GoalEditorDialog
        open={isEditorOpen}
        onOpenChange={setIsEditorOpen}
        goal={goal}
        onGoalSaved={fetchData}
      />

      <TaskDetailWorkbench
        task={selectedTask}
        open={workbenchOpen}
        onOpenChange={setWorkbenchOpen}
        onDataChanged={fetchData}
      />
    </div>
  );
}
