'use client';
import { useStudyUpdates } from '@/components/providers/useStudyUpdates';

import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CalendarClock, Clock, Plus, Target } from 'lucide-react';
import { GoalService } from '@/services/goal-service';
import { type Goal } from '@/lib/types';
import { formatMinutes, getDeadlineInfo, GoalCard } from '@/components/goals/goal-card';
import { GoalEditorDialog } from '@/components/goals/goal-editor-dialog';
import { PageHeader } from '@/components/app/page-header';
import { SectionHeading } from '@/components/app/section-heading';
import { StatCard } from '@/components/app/stat-card';
import { EmptyState } from '@/components/app/empty-state';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import type { Tone } from '@/lib/tones';

const URGENCY_TONE: Record<string, Tone> = {
  overdue: 'destructive',
  today: 'sun',
  soon: 'sun',
  normal: 'grape',
};

export default function GoalsPage() {
  const [activeGoals, setActiveGoals] = useState<Goal[]>([]);
  const [completedGoals, setCompletedGoals] = useState<Goal[]>([]);
  const [progressById, setProgressById] = useState<Record<string, number>>({});
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const fetchGoals = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const allGoals = await GoalService.getAll();

      allGoals.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

      const active = allGoals.filter(g => g.status === 'ACTIVE' || !g.status);
      // 将完成或者归档的目标都当作已结束
      const ended = allGoals.filter(g => g.status === 'DONE' || g.status === 'ARCHIVED');

      const progressTimes = await Promise.all(
        active.map(goal => GoalService.getGoalProgress(goal.id).catch(() => 0))
      );

      setActiveGoals(active);
      setCompletedGoals(ended);
      setProgressById(
        active.reduce<Record<string, number>>((acc, goal, index) => {
          acc[goal.id] = progressTimes[index] || 0;
          return acc;
        }, {})
      );
    } catch (err) {
      console.error('Failed to load goals:', err);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useStudyUpdates(fetchGoals);
  useEffect(() => {
    fetchGoals();
  }, [fetchGoals]);

  const totalBudget = activeGoals.reduce((sum, goal) => sum + (goal.total_estimated_duration || 0), 0);
  const totalDone = activeGoals.reduce((sum, goal) => sum + (progressById[goal.id] || 0), 0);
  const totalRemaining = Math.max(0, totalBudget - totalDone);
  const overallProgress = totalBudget > 0 ? Math.round((totalDone / totalBudget) * 100) : 0;

  const nearestDeadline = activeGoals
    .map(goal => ({ goal, info: getDeadlineInfo(goal.deadline) }))
    .filter((entry): entry is { goal: Goal; info: NonNullable<ReturnType<typeof getDeadlineInfo>> } => entry.info !== null)
    .sort((a, b) => a.info.days - b.info.days)[0];

  const deadlineTone = nearestDeadline ? URGENCY_TONE[nearestDeadline.info.urgency] : 'slate';

  const openEditor = () => setIsEditorOpen(true);

  const newGoalButton = (
    <Button onClick={openEditor} className="h-11 w-full gap-2 bg-grape shadow-glow hover:bg-grape-strong sm:h-10 sm:w-auto">
      <Plus className="size-4" aria-hidden="true" />
      新目标
    </Button>
  );

  return (
    <div className="space-y-6 animate-rise md:space-y-8">
      <PageHeader
        icon={Target}
        tone="grape"
        eyebrow="Goals"
        title="目标"
        subtitle="将长期挑战拆解为微小的行动片段，稳步向前。"
        actions={newGoalButton}
      />

      {loading ? (
        <div className="space-y-6 md:space-y-8" aria-busy="true" aria-label="正在加载目标">
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
            <Skeleton className="h-[104px] rounded-[20px]" />
            <Skeleton className="h-[104px] rounded-[20px]" />
            <Skeleton className="col-span-2 h-[104px] rounded-[20px] lg:col-span-1" />
          </div>
          <div className="space-y-4">
            <Skeleton className="h-5 w-28 rounded-full" />
            <div className="grid gap-4 sm:gap-5 md:grid-cols-2 xl:grid-cols-3">
              {[0, 1, 2].map(i => (
                <Skeleton key={i} className="h-[220px] rounded-[22px]" />
              ))}
            </div>
          </div>
        </div>
      ) : loadError ? (
        <EmptyState
          icon={AlertCircle}
          tone="destructive"
          title="目标加载失败"
          description="读取本地数据时出了点问题。重试一次，或稍后回来看看。"
          action={
            <Button variant="outline" onClick={fetchGoals} className="h-11 gap-2 sm:h-10">
              重新加载
            </Button>
          }
        />
      ) : activeGoals.length === 0 && completedGoals.length === 0 ? (
        <EmptyState
          icon={Target}
          tone="grape"
          title="还没有长期目标"
          description="设定一个大目标（例如读完一本书、完成一次大作业），再把时间投入拆成今天能完成的小片段，一步步推进。"
          action={
            <Button onClick={openEditor} className="h-11 gap-2 sm:h-10">
              <Plus className="size-4" aria-hidden="true" />
              设定第一个目标
            </Button>
          }
        />
      ) : (
        <div className="space-y-8">
          {/* 概览数据 */}
          <section aria-label="目标概览" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
            <StatCard
              icon={Target}
              tone="grape"
              label="进行中目标"
              value={activeGoals.length}
              hint={activeGoals.length > 0 ? `共 ${completedGoals.length} 个已结束` : '从一个新目标开始'}
              progress={activeGoals.length > 0 ? overallProgress : 0}
            />
            <StatCard
              icon={Clock}
              tone="sky"
              label="总剩余时长"
              value={formatMinutes(totalRemaining)}
              hint={`预算 ${formatMinutes(totalBudget)} · 已完成 ${overallProgress}%`}
              progress={overallProgress}
            />
            <StatCard
              icon={CalendarClock}
              tone={deadlineTone}
              label="最近截止"
              value={nearestDeadline ? nearestDeadline.info.shortLabel : '—'}
              hint={
                nearestDeadline ? (
                  <span className="line-clamp-1">
                    {nearestDeadline.info.dateLabel} · {nearestDeadline.goal.title}
                  </span>
                ) : (
                  '暂无设置截止日期的目标'
                )
              }
              className="col-span-2 lg:col-span-1"
            />
          </section>

          {/* 进行中的目标 */}
          <section aria-label="进行中的目标" className="space-y-4">
            <SectionHeading
              title="进行中"
              count={activeGoals.length}
              toneClass="bg-grape"
              description="按创建时间排列，点击卡片查看进度、片段与日记。"
            />
            {activeGoals.length > 0 ? (
              <div className="grid gap-4 stagger-children sm:gap-5 md:grid-cols-2 xl:grid-cols-3">
                {activeGoals.map(goal => (
                  <GoalCard key={goal.id} goal={goal} onUpdate={fetchGoals} />
                ))}
              </div>
            ) : (
              <EmptyState
                compact
                icon={Target}
                tone="grape"
                title="暂无进行中的目标"
                description="新建一个目标，或从下方已结束的目标中重启一个。"
                action={
                  <Button variant="secondary" onClick={openEditor} className="h-11 gap-2 sm:h-10">
                    <Plus className="size-4" aria-hidden="true" />
                    新目标
                  </Button>
                }
              />
            )}
          </section>

          {/* 已结束的目标 */}
          {completedGoals.length > 0 ? (
            <section aria-label="已结束的目标" className="space-y-4">
              <SectionHeading
                title="已结束"
                count={completedGoals.length}
                toneClass="bg-muted-foreground/40"
                description="完成或归档的目标会收在这里，进入详情可以随时重启。"
              />
              <div className="grid gap-4 stagger-children sm:gap-5 md:grid-cols-2 xl:grid-cols-3">
                {completedGoals.map(goal => (
                  <GoalCard key={goal.id} goal={goal} onUpdate={fetchGoals} muted />
                ))}
              </div>
            </section>
          ) : null}
        </div>
      )}

      <GoalEditorDialog
        open={isEditorOpen}
        onOpenChange={setIsEditorOpen}
        onGoalSaved={fetchGoals}
      />
    </div>
  );
}