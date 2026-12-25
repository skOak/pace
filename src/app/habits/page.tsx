'use client';
import { FlexPlanner } from '@/components/FlexPlanner';
import { useStudyUpdates } from '@/components/providers/useStudyUpdates';

import { localDay } from '@/lib/day';
import { useAuth } from '@/components/providers/AuthProvider';
import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { TaskActions } from '@/components/TaskActions';
import { HabitService } from '@/services/habit-service';
import { TaskService } from '@/services/task-service';
import { TaskStatus, type HabitTemplate, type Task } from '@/lib/types';
import { HabitEditorDialog } from '@/components/HabitEditorDialog';
import { HabitInsightSheet } from '@/components/HabitInsightSheet';
import { PageHeader } from '@/components/app/page-header';
import { SectionHeading } from '@/components/app/section-heading';
import { EmptyState } from '@/components/app/empty-state';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { formatDuration } from '@/lib/forecast-utils';
import { TONE, type Tone } from '@/lib/tones';
import { cn } from '@/lib/utils';
import {
  Plus,
  Repeat,
  BookOpen,
  Music,
  Dumbbell,
  Sparkles,
  CalendarCheck2,
  Clock,
  Flame,
  CheckCircle2,
  CheckCheck,
  TrendingUp,
  PlayCircle,
  SkipForward,
  MoreHorizontal,
  Pencil,
  CircleSlash,
  RotateCcw,
  CloudOff,
  ArrowRight,
  type LucideIcon,
} from 'lucide-react';

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];

type BadgeTone = 'primary' | 'mint' | 'sun' | 'sky' | 'grape' | 'neutral' | 'outline';
type HabitDisplayStatus = '待打卡' | '已打卡' | '进行中' | '休息日' | '待触发' | '已跳过' | '已暂停' | '已归档';

/** 从标题与标签启发式挑一个彩色图标胶囊，默认 Repeat/primary */
function getHabitVisual(habit: HabitTemplate): { icon: LucideIcon; tone: Tone } {
  const haystack = [habit.title, ...habit.tags].join(' ');
  if (/读|书|背诵|单词|英语|语文|晨读|阅读/.test(haystack)) return { icon: BookOpen, tone: 'mint' };
  if (/琴|音乐|歌|听|乐/.test(haystack)) return { icon: Music, tone: 'grape' };
  if (/跑|跳|练|体育|运动|健身|锻炼|球/.test(haystack)) return { icon: Dumbbell, tone: 'sun' };
  if (/整理|收拾|清洁|打扫|收纳|书桌/.test(haystack)) return { icon: Sparkles, tone: 'sky' };
  return { icon: Repeat, tone: 'primary' };
}

/** 频率的人话描述（逻辑与旧版一致） */
function getFrequencyText(habit: HabitTemplate): string {
  if (habit.frequency_type === 'Weekly') {
    if (habit.frequency_rule.length === 7) return '每天';
    if (habit.frequency_rule.join(',') === '1,2,3,4,5') return '上学日';
    if (habit.frequency_rule.join(',') === '6,7') return '周末';
    return `按周 (${habit.frequency_rule.map(d => WEEKDAYS[d - 1]).join('、')})`;
  }
  return `每月 (${habit.frequency_rule.length}天)`;
}

/** 状态推断（逻辑与旧版一致，仅补上语义色） */
function getDisplayStatus(habit: HabitTemplate, todaysTasks: Task[], todayDate: Date): { status: HabitDisplayStatus; badge: BadgeTone } {
  const hasGeneratedTask = todaysTasks.some(t => t.template_id === habit.id);
  const isRestDayToday = habit.status === 'active' && !HabitService.shouldGenerateToday(habit, todayDate);

  if (habit.status === 'archived') {
    return { status: '已归档', badge: 'outline' };
  }
  if (habit.status === 'paused') {
    return { status: '已暂停', badge: 'neutral' };
  }
  if (hasGeneratedTask) {
    const task = todaysTasks.find(t => t.template_id === habit.id);
    if (task?.status === TaskStatus.EXPIRED) return { status: '已跳过', badge: 'neutral' };
    if (task?.status === TaskStatus.COMPLETED) return { status: '已打卡', badge: 'mint' };
    if (task?.status === TaskStatus.RUNNING || task?.status === TaskStatus.PAUSED) return { status: '进行中', badge: 'sun' };
    return { status: '待打卡', badge: 'primary' };
  }
  if (isRestDayToday) return { status: '休息日', badge: 'sky' };
  return { status: '待触发', badge: 'grape' };
}

function HabitsSkeleton() {
  return (
    <div className="space-y-6 sm:space-y-8" aria-busy="true" aria-label="正在加载习惯列表">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <Skeleton className="size-12 shrink-0 rounded-2xl" />
          <div className="space-y-2">
            <Skeleton className="h-7 w-40" />
            <Skeleton className="h-4 w-64 max-w-full" />
          </div>
        </div>
        <Skeleton className="h-11 w-28 rounded-xl" />
      </div>
      <Skeleton className="h-24 rounded-[24px]" />
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-2">
        <Skeleton className="h-[228px] rounded-[22px]" />
        <Skeleton className="h-[228px] rounded-[22px]" />
        <Skeleton className="h-[228px] rounded-[22px]" />
        <Skeleton className="h-[228px] rounded-[22px]" />
      </div>
    </div>
  );
}

export default function HabitsPage() {
  const [habits, setHabits] = useState<HabitTemplate[]>([]);
  const [todaysTasks, setTodaysTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);

  // Dialog State
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingHabit, setEditingHabit] = useState<HabitTemplate | null>(null);
  const [skipHabit, setSkipHabit] = useState<HabitTemplate | null>(null);
  const [insightHabit, setInsightHabit] = useState<HabitTemplate | null>(null);
  const [deleteHabit, setDeleteHabit] = useState<HabitTemplate | null>(null);
  const [checkingInId, setCheckingInId] = useState<string | null>(null);

  const {space}=useAuth();
  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const allHabits = (await HabitService.getAll()).filter(h => h.frequency_type !== 'Flexible');
      const today = localDay();
      const tasks = await TaskService.getByDate(today);

      setHabits(allHabits.sort((a, b) => {
        const order = { active: 1, paused: 2, archived: 3 };
        if (a.status !== b.status) return order[a.status] - order[b.status];
        // 按创建时间降序
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      }));
      setTodaysTasks(tasks);
    } catch (e) {
      console.error('Failed to load habits', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useStudyUpdates(loadData);
  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleEdit = (habit: HabitTemplate) => {
    setEditingHabit(habit);
    setEditorOpen(true);
  };

  const handleCreate = () => {
    setEditingHabit(null);
    setEditorOpen(true);
  };

  const handleSaveDone = async (habitId: string) => {
    // 检查这个刚刚建好/改好的习惯是否恰好符合今天，且今天还没生成，符合则自动帮他省去手动点的麻烦
    const template = await HabitService.getById(habitId);
    if (template && template.status === 'active' && HabitService.shouldGenerateToday(template, new Date())) {
      const today = localDay();
      const tasks = await TaskService.getByDate(today);
      const alreadyGenerated = tasks.some(t => t.template_id === template.id);
      if (!alreadyGenerated) {
        await HabitService.generateTaskForDay(template, today);
      }
    }
    loadData();
  };

  const handleAddToToday = async (habit: HabitTemplate) => {
    const today = localDay();
    await HabitService.generateTaskForDay(habit, today);
    loadData(); // 刷新列表状态
  };

  /** 一键完成今天的打卡任务（今天的任务已在“今天”页生成） */
  const handleCheckIn = async (habit: HabitTemplate) => {
    const task = todaysTasks.find(t => t.template_id === habit.id && t.status === TaskStatus.PENDING);
    if (!task?.id || !habit.id) return;
    setCheckingInId(habit.id);
    try {
      await TaskService.updateStatus(task.id, TaskStatus.COMPLETED);
      await loadData();
    } catch (e) {
      console.error('Failed to check in habit', e);
    } finally {
      setCheckingInId(null);
    }
  };

  const handleSkipToday = (habit: HabitTemplate) => {
    setSkipHabit(habit);
  };

  const handleSkipConfirm = async (reason: 'external' | 'voluntary') => {
    if (!skipHabit) return;
    const generatedTask = todaysTasks.find(t => t.template_id === skipHabit.id);
    if (generatedTask && generatedTask.id) {
      // 更新为已过期并附加漏卡原因
      await TaskService.update(generatedTask.id, {
        status: TaskStatus.EXPIRED,
        skip_reason: reason
      });
      loadData();
    }
    setSkipHabit(null);
  };

  const handleRestart = async (habit: HabitTemplate) => {
    if (!habit.id) return;
    await HabitService.update(habit.id, { status: 'active' });
    await handleSaveDone(habit.id);
  };

  const handleConfirmDelete = async () => {
    if (!deleteHabit || !deleteHabit.id) return;
    try {
      await HabitService.delete(deleteHabit.id);
      loadData();
    } catch (e) {
      console.error('Failed to end habit', e);
    } finally {
      setDeleteHabit(null);
    }
  };

  if (loading && habits.length === 0) {
    return <HabitsSkeleton />;
  }

  const todayDate = new Date();
  const todayDow = todayDate.getDay() === 0 ? 7 : todayDate.getDay();

  const activeHabits = habits.filter(h => h.status === 'active');
  const inactiveHabits = habits.filter(h => h.status !== 'active');
  const dueToday = activeHabits.filter(
    h => todaysTasks.some(t => t.template_id === h.id) || HabitService.shouldGenerateToday(h, todayDate)
  ).length;
  const doneToday = activeHabits.filter(h =>
    todaysTasks.some(t => t.template_id === h.id && t.status === TaskStatus.COMPLETED)
  ).length;
  const rhythmPercent = dueToday > 0 ? Math.round((doneToday / dueToday) * 100) : 0;

  const summaryStats = [
    { key: 'due', label: '今日应打卡', value: dueToday, unit: '个', icon: CalendarCheck2, tone: 'mint' as Tone, hint: '按节奏待完成' },
    { key: 'done', label: '已打卡', value: doneToday, unit: '个', icon: CheckCheck, tone: 'primary' as Tone, hint: dueToday > 0 ? '继续保持' : '今日无任务' },
    { key: 'rhythm', label: '连续节奏', value: rhythmPercent, unit: '%', icon: Flame, tone: 'sun' as Tone, hint: '今日完成度' },
  ];

  const renderHabitCard = (habit: HabitTemplate) => {
    const visual = getHabitVisual(habit);
    const visualTone = TONE[visual.tone];
    const VisualIcon = visual.icon;
    const display = getDisplayStatus(habit, todaysTasks, todayDate);
    const todaysTask = todaysTasks.find(t => t.template_id === habit.id);
    const isActive = habit.status === 'active';
    const isWeekly = habit.frequency_type === 'Weekly';
    const scheduledDays = isWeekly
      ? habit.frequency_rule
      : (habit.frequency_rule.includes(todayDate.getDate()) ? [todayDow] : []);
    const showSkip = !space && isActive && display.status === '待打卡' && typeof todaysTask?.id === 'number';

    let primaryAction: React.ReactNode;
    if (!isActive || (space && display.status==='待打卡')) {
      primaryAction = (
        <Button
          variant="outline"
          size="sm"
          onClick={() => setInsightHabit(habit)}
          className="h-11 flex-1 border-border bg-card text-foreground hover:border-mint/30 hover:bg-mint-soft/60 hover:text-mint-strong sm:h-9 sm:flex-none"
        >
          <TrendingUp aria-hidden="true" />
          查看洞察
        </Button>
      );
    } else if (display.status === '待打卡') {
      primaryAction = (
        <Button
          size="sm"
          onClick={() => handleCheckIn(habit)}
          disabled={checkingInId === habit.id}
          className="h-11 flex-1 bg-mint-strong text-white shadow-[0_10px_24px_-12px_rgb(16_201_167/0.75)] hover:brightness-95 sm:h-9 sm:flex-none"
        >
          <CheckCircle2 aria-hidden="true" />
          {checkingInId === habit.id ? '打卡中…' : '完成打卡'}
        </Button>
      );
    } else if (display.status === '进行中') {
      primaryAction = (
        <Link
          href="/"
          className={cn(
            buttonVariants({ variant: 'soft', size: 'sm' }),
            'h-11 flex-1 gap-1.5 bg-mint-soft text-mint-strong hover:bg-mint/15 sm:h-9 sm:flex-none'
          )}
        >
          <ArrowRight aria-hidden="true" />
          去今天继续
        </Link>
      );
    } else if (display.status === '休息日' || display.status === '待触发') {
      primaryAction = (
        <Button
          variant="soft"
          size="sm"
          onClick={() => handleAddToToday(habit)}
          className="h-11 flex-1 bg-mint-soft text-mint-strong hover:bg-mint/15 sm:h-9 sm:flex-none"
        >
          <PlayCircle aria-hidden="true" />
          加入今天
        </Button>
      );
    } else {
      primaryAction = (
        <Button
          variant="outline"
          size="sm"
          onClick={() => setInsightHabit(habit)}
          className="h-11 flex-1 border-border bg-card text-foreground hover:border-mint/30 hover:bg-mint-soft/60 hover:text-mint-strong sm:h-9 sm:flex-none"
        >
          <TrendingUp aria-hidden="true" />
          查看洞察
        </Button>
      );
    }

    return (
      <Card
        key={habit.id}
        className={cn(
          'group/card relative overflow-hidden rounded-[22px] p-0 shadow-soft ring-1 ring-border/70 transition-[box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:shadow-lift',
          !isActive && 'opacity-80'
        )}
      >
        <span aria-hidden="true" className={cn('absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r', visualTone.gradient)} />
        <CardContent className="relative flex flex-1 flex-col gap-3.5 p-4 pt-5 sm:p-5 sm:pt-5">
          <div className="flex items-start gap-3">
            <span
              className={cn(
                'flex size-11 shrink-0 items-center justify-center rounded-2xl ring-1 ring-inset',
                visualTone.chip,
                visualTone.border
              )}
            >
              <VisualIcon className="size-5" aria-hidden="true" />
            </span>

            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-2">
                <h3 className="min-w-0 flex-1 truncate font-display text-[15px] font-bold tracking-tight text-foreground sm:text-base" title={habit.title}>
                  {habit.title}
                </h3>
                <Badge variant={display.badge} size="sm" className="shrink-0">
                  {display.status}
                </Badge>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-muted-foreground sm:text-xs">
                <span className="inline-flex items-center gap-1">
                  <CalendarCheck2 className="size-3.5" aria-hidden="true" />
                  {getFrequencyText(habit)}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="size-3.5" aria-hidden="true" />
                  {formatDuration(habit.estimated_duration)}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Flame className="size-3.5" aria-hidden="true" />
                  <span className="tabular-nums">{habit.generated_count || 0}</span> 次
                </span>
                {habit.end_type === 'date' && habit.end_date ? <span className="text-muted-foreground/80">至 {habit.end_date} 止</span> : null}
                {habit.end_type === 'occurrences' ? (
                  <span className="tabular-nums text-muted-foreground/80">
                    进行 {habit.generated_count || 0}/{habit.end_occurrences} 次
                  </span>
                ) : null}
              </div>
              {habit.tags.length > 0 ? (
                <div className="mt-1.5 flex flex-wrap items-center gap-1">
                  {habit.tags.map(tag => (
                    <Badge key={tag} variant="neutral" size="sm" className="max-w-[96px] truncate">
                      #{tag}
                    </Badge>
                  ))}
                </div>
              ) : null}
            </div>

            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`${habit.title} 更多操作`}
                    className="size-11 shrink-0 text-muted-foreground hover:text-foreground sm:size-9"
                  />
                }
              >
                <MoreHorizontal className="size-5 sm:size-[18px]" aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuItem onClick={() => setInsightHabit(habit)}>
                  <TrendingUp aria-hidden="true" />
                  查看洞察
                </DropdownMenuItem>
                {habit.status !== 'archived' ? (
                  <DropdownMenuItem onClick={() => handleEdit(habit)}>
                    <Pencil aria-hidden="true" />
                    修改设置
                  </DropdownMenuItem>
                ) : null}
                {habit.status !== 'active' ? (
                  <DropdownMenuItem onClick={() => handleRestart(habit)}>
                    <RotateCcw aria-hidden="true" />
                    重启习惯
                  </DropdownMenuItem>
                ) : null}
                {habit.status !== 'archived' ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onClick={() => setDeleteHabit(habit)}>
                      <CircleSlash aria-hidden="true" />
                      {(habit.generated_count || 0) > 0 ? '结束并归档' : '彻底删除'}
                    </DropdownMenuItem>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {/* 一周节奏点 */}
          <div
            className="flex items-center justify-between gap-1 rounded-xl bg-muted/60 px-2.5 py-2"
            role="img"
            aria-label={`${isWeekly ? '本周' : '每月'}节奏：${scheduledDays.length > 0 ? scheduledDays.map(d => `周${WEEKDAYS[d - 1]}`).join('、') : '无固定日'}`}
          >
            {WEEKDAYS.map((label, index) => {
              const day = index + 1;
              const scheduled = scheduledDays.includes(day);
              const isToday = day === todayDow;
              return (
                <div key={label} className="flex flex-1 flex-col items-center gap-1">
                  <span className={cn('text-[10px] leading-none font-semibold', isToday ? 'text-mint-strong' : 'text-muted-foreground/80')}>
                    {label}
                  </span>
                  <span
                    className={cn(
                      'size-2.5 rounded-full transition-colors',
                      scheduled ? (isActive ? 'bg-mint' : 'bg-mint/40') : 'bg-border',
                      isToday && 'ring-2 ring-mint/30 ring-offset-1 ring-offset-card'
                    )}
                  />
                </div>
              );
            })}
            {!isWeekly ? <span className="pl-1 text-[10px] font-medium whitespace-nowrap text-muted-foreground">每月规则</span> : null}
          </div>

          {/* 操作区 */}
          <div className="mt-auto flex flex-wrap items-center gap-2">
            {primaryAction}
            {todaysTask?.status===TaskStatus.COMPLETED && <TaskActions task={todaysTask} onSaved={loadData}/>}
            {showSkip ? (
              <Button
                variant="warning"
                size="sm"
                onClick={() => handleSkipToday(habit)}
                className="h-11 shrink-0 sm:h-9"
              >
                <SkipForward aria-hidden="true" />
                今日跳过
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>
    );
  };

  return (
    <div className="animate-rise space-y-6 sm:space-y-8">
      <PageHeader
        icon={Repeat}
        tone="mint"
        eyebrow="HABITS"
        title="习惯与计划"
        subtitle="固定习惯会自动加入今天，弹性计划可以自己选时间。"
        actions={
          <Button
            onClick={handleCreate}
            className="h-11 bg-mint-strong text-white shadow-[0_10px_24px_-12px_rgb(16_201_167/0.7)] hover:brightness-95 sm:h-10"
          >
            <Plus aria-hidden="true" />
            新建模板
          </Button>
        }
      />

      <FlexPlanner mode="habits" />
      {/* 今日节奏概览 */}
      <section className="relative overflow-hidden rounded-[24px] bg-card shadow-soft ring-1 ring-mint/15">
        <div aria-hidden="true" className="pointer-events-none absolute -top-16 right-0 size-48 rounded-full bg-mint-soft opacity-80 blur-3xl" />
        <div className="relative grid grid-cols-3 divide-x divide-border/70">
          {summaryStats.map((stat) => {
            const StatIcon = stat.icon;
            const statTone = TONE[stat.tone];
            return (
              <div key={stat.key} className="flex min-w-0 flex-col gap-1.5 p-3 sm:p-4">
                <span className="flex min-w-0 items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
                  <span className={cn('flex size-5 shrink-0 items-center justify-center rounded-md', statTone.chip)}>
                    <StatIcon className="size-3" aria-hidden="true" />
                  </span>
                  <span className="truncate">{stat.label}</span>
                </span>
                <span className="font-display text-xl font-extrabold tracking-tight text-foreground tabular-nums sm:text-2xl">
                  {stat.value}
                  <span className="ml-0.5 text-[11px] font-semibold text-muted-foreground">{stat.unit}</span>
                </span>
                <span className="hidden truncate text-[11px] text-muted-foreground sm:block">{stat.hint}</span>
              </div>
            );
          })}
        </div>
        <div className="relative h-1.5 w-full overflow-hidden bg-muted/70" aria-hidden="true">
          <div
            className="h-full rounded-r-full bg-gradient-to-r from-mint to-sky transition-[width] duration-700 ease-out"
            style={{ width: `${rhythmPercent}%` }}
          />
        </div>
      </section>

      {habits.length === 0 ? (
        <EmptyState
          icon={Repeat}
          tone="mint"
          title="还没有固定习惯"
          description="先建立一个最小节奏，比如每天早读 20 分钟，之后它会自动出现在今天。"
          action={
            <Button onClick={handleCreate} className="h-11 bg-mint-strong px-5 text-white hover:brightness-95">
              <Plus aria-hidden="true" />
              开始创建
            </Button>
          }
        />
      ) : (
        <div className="space-y-6">
          {activeHabits.length > 0 ? (
            <section className="space-y-3">
              <SectionHeading
                title="活跃节奏"
                count={activeHabits.length}
                toneClass="bg-mint"
                description="按规则自动出现在今天"
              />
              <div className="stagger-children grid gap-3 sm:gap-4 lg:grid-cols-2">
                {activeHabits.map(renderHabitCard)}
              </div>
            </section>
          ) : null}

          {inactiveHabits.length > 0 ? (
            <section className="space-y-3">
              <SectionHeading
                title="暂停与归档"
                count={inactiveHabits.length}
                toneClass="bg-muted-foreground/50"
                description="休息中，随时可以重启"
              />
              <div className="grid gap-3 sm:gap-4 lg:grid-cols-2">
                {inactiveHabits.map(renderHabitCard)}
              </div>
            </section>
          ) : null}
        </div>
      )}

      <HabitEditorDialog
        open={editorOpen}
        onOpenChange={setEditorOpen}
        habit={editingHabit}
        onSave={handleSaveDone}
      />

      <Dialog open={!!skipHabit} onOpenChange={(open) => !open && setSkipHabit(null)}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2.5">
              <span className="flex size-9 items-center justify-center rounded-xl bg-sun-soft text-sun-strong ring-1 ring-sun/25 ring-inset">
                <SkipForward className="size-[18px]" aria-hidden="true" />
              </span>
              跳过今日习惯
            </DialogTitle>
            <DialogDescription>
              将今日的「{skipHabit?.title}」标记为已跳过/已过期。请选择跳过的主要原因：
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2.5 py-1">
            <Button
              variant="warning"
              className="h-auto min-h-12 justify-start gap-2.5 py-3 text-left leading-snug whitespace-normal"
              onClick={() => handleSkipConfirm('external')}
            >
              <CloudOff className="shrink-0" aria-hidden="true" />
              因外部干扰跳过 (例如突发事件、身体不适)
            </Button>
            <Button
              variant="outline"
              className="h-auto min-h-12 justify-start gap-2.5 py-3 text-left leading-snug whitespace-normal"
              onClick={() => handleSkipConfirm('voluntary')}
            >
              <CircleSlash className="shrink-0" aria-hidden="true" />
              主动放弃 (例如今天不想做)
            </Button>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setSkipHabit(null)}>取消</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <HabitInsightSheet
        open={!!insightHabit}
        onOpenChange={(open) => !open && setInsightHabit(null)}
        habit={insightHabit}
      />

      <ConfirmDialog
        open={!!deleteHabit}
        onOpenChange={(open) => !open && setDeleteHabit(null)}
        title={(deleteHabit?.generated_count || 0) > 0 ? '确认结束并归档该习惯吗？' : '确认彻底结束并删除该习惯吗？'}
        description={(deleteHabit?.generated_count || 0) > 0 ? '该习惯已经产生过历史打卡记录，结束操作将仅作“归档”处理，能继续保留它的数据分析和历史图表。' : '该习惯尚未产生任何打卡记录，结束后将被彻底物理删除且无法恢复。'}
        confirmText={(deleteHabit?.generated_count || 0) > 0 ? '结束并归档' : '彻底结束'}
        isDestructive={true}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}