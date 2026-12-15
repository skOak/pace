'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CalendarClock, Clock, Star, Target } from 'lucide-react';
import { type Goal } from '@/lib/types';
import { GoalService } from '@/services/goal-service';
import { Badge } from '@/components/ui/badge';
import { ProgressRing } from '@/components/ui/progress-ring';
import { cn } from '@/lib/utils';

/** 格式化分钟数为 `2h 30m` / `45m`，长线目标与片段进度共用 */
export function formatMinutes(minutes: number) {
  const value = Math.max(0, Math.round(minutes));
  if (value < 60) return `${value}m`;
  const h = Math.floor(value / 60);
  const m = value % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export type DeadlineUrgency = 'overdue' | 'today' | 'soon' | 'normal';

export interface DeadlineInfo {
  urgency: DeadlineUrgency;
  /** 距离截止日期还有几天（今天=0，负数=已逾期） */
  days: number;
  /** 卡片徽标文案 */
  label: string;
  /** 概览统计里的短文案 */
  shortLabel: string;
  /** MM-DD 格式的截止日期 */
  dateLabel: string;
}

/**
 * 计算截止日期与紧急度。截止当天算 0 天，明天算 1 天。
 * 日期只精确到天，因此统一按「当天 23:59」处理，避免时区造成提前一天。
 */
export function getDeadlineInfo(deadline?: string): DeadlineInfo | null {
  if (!deadline) return null;

  let target: Date;
  if (/^\d{4}-\d{2}-\d{2}$/.test(deadline)) {
    const [y, m, d] = deadline.split('-').map(Number);
    target = new Date(y, m - 1, d, 23, 59, 59, 999);
  } else {
    target = new Date(deadline);
  }
  if (Number.isNaN(target.getTime())) return null;

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const startOfTarget = new Date(target);
  startOfTarget.setHours(0, 0, 0, 0);
  const days = Math.round((startOfTarget.getTime() - startOfToday.getTime()) / 86_400_000);
  const dateLabel = `${String(startOfTarget.getMonth() + 1).padStart(2, '0')}-${String(
    startOfTarget.getDate()
  ).padStart(2, '0')}`;

  if (days < 0) {
    return {
      urgency: 'overdue',
      days,
      label: `已逾期 ${Math.abs(days)} 天`,
      shortLabel: `逾期 ${Math.abs(days)} 天`,
      dateLabel,
    };
  }
  if (days === 0) {
    return { urgency: 'today', days, label: '今天截止', shortLabel: '今天截止', dateLabel };
  }
  if (days <= 3) {
    return { urgency: 'soon', days, label: `还剩 ${days} 天`, shortLabel: `${days} 天后`, dateLabel };
  }
  return { urgency: 'normal', days, label: `截止 ${dateLabel}`, shortLabel: `${days} 天后`, dateLabel };
}

const URGENCY_BADGE: Record<DeadlineUrgency, 'destructive' | 'sun' | 'neutral'> = {
  overdue: 'destructive',
  today: 'sun',
  soon: 'sun',
  normal: 'neutral',
};

export function DifficultyStars({ level, muted }: { level?: number; muted?: boolean }) {
  const value = Math.min(3, Math.max(1, level || 1));
  return (
    <span className="inline-flex items-center gap-0.5" role="img" aria-label={`难度 ${value} / 3`}>
      {[1, 2, 3].map((i) => (
        <Star
          key={i}
          aria-hidden="true"
          className={cn(
            'size-3.5',
            i <= value
              ? muted
                ? 'fill-muted-foreground/60 text-muted-foreground/60'
                : 'fill-sun-strong text-sun-strong'
              : 'fill-transparent text-muted-foreground/25'
          )}
        />
      ))}
    </span>
  );
}

interface GoalCardProps {
  goal: Goal;
  onUpdate?: () => void;
  /** 已结束目标使用弱化样式 */
  muted?: boolean;
}

export function GoalCard({ goal, muted = false }: GoalCardProps) {
  const [progressTime, setProgressTime] = useState(0);

  useEffect(() => {
    let mounted = true;
    const fetchProgress = async () => {
      try {
        const time = await GoalService.getGoalProgress(goal.id);
        if (mounted) setProgressTime(time);
      } catch (e) {
        console.error('Failed to fetch goal progress', e);
      }
    };
    fetchProgress();

    return () => { mounted = false; };
  }, [goal.id]);

  const total = goal.total_estimated_duration || 0;
  const progressRatio = total > 0 ? Math.min(100, Math.round((progressTime / total) * 100)) : 0;
  const remainingTime = Math.max(0, total - progressTime);
  const isOverBudget = total > 0 && progressTime > total;
  const deadline = getDeadlineInfo(goal.deadline);

  const ringColor = muted
    ? 'var(--muted-foreground)'
    : isOverBudget
      ? 'var(--destructive)'
      : 'var(--grape)';

  return (
    <Link
      href={`/goals/${goal.id}`}
      aria-label={`查看目标 ${goal.title}`}
      className={cn(
        'group relative flex h-full flex-col gap-4 overflow-hidden rounded-[22px] bg-card p-5 text-left shadow-soft ring-1 ring-border/70 outline-none transition-[transform,box-shadow] duration-200',
        'hover:-translate-y-0.5 hover:shadow-lift focus-visible:ring-2 focus-visible:ring-ring/60',
        muted ? 'opacity-75 hover:opacity-100' : 'hover:ring-grape/25'
      )}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-12 -right-10 size-32 rounded-full bg-grape-soft/70 blur-2xl"
      />

      <div className="relative flex items-start gap-3">
        <span
          className={cn(
            'flex size-11 shrink-0 items-center justify-center rounded-2xl shadow-soft ring-1 ring-inset',
            muted
              ? 'bg-muted text-muted-foreground ring-border'
              : 'bg-gradient-to-br from-grape to-sky text-white ring-white/25'
          )}
        >
          <Target className="size-5" aria-hidden="true" />
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3
              className={cn(
                'min-w-0 flex-1 line-clamp-2 font-display text-[15px] leading-snug font-extrabold tracking-tight break-words sm:text-base',
                muted ? 'text-muted-foreground' : 'text-foreground'
              )}
            >
              {goal.title}
            </h3>
            <ProgressRing
              value={progressRatio}
              size={56}
              strokeWidth={6}
              color={ringColor}
              className="shrink-0"
              label={`${goal.title} 进度 ${progressRatio}%`}
            >
              <span className="font-display text-xs leading-none font-extrabold text-foreground tabular-nums">
                {progressRatio}%
              </span>
            </ProgressRing>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5">
            {deadline ? (
              <Badge variant={muted ? 'neutral' : URGENCY_BADGE[deadline.urgency]} size="sm">
                <CalendarClock aria-hidden="true" />
                {muted ? `截止 ${deadline.dateLabel}` : deadline.label}
              </Badge>
            ) : (
              <Badge variant="neutral" size="sm">
                <CalendarClock aria-hidden="true" />
                未设截止
              </Badge>
            )}
            <DifficultyStars level={goal.difficulty} muted={muted} />
            {muted ? (
              <Badge variant="neutral" size="sm">
                已结束
              </Badge>
            ) : null}
          </div>
        </div>
      </div>

      <div className="relative mt-auto space-y-2">
        <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-muted-foreground">
          <span className="min-w-0 truncate">
            已完成{' '}
            <span className={cn('tabular-nums', muted ? 'text-muted-foreground' : 'text-foreground')}>
              {formatMinutes(progressTime)}
            </span>{' '}
            / {formatMinutes(total)}
          </span>
          <span className="flex shrink-0 items-center gap-1.5">
            <span
              className={cn(
                'tabular-nums whitespace-nowrap',
                isOverBudget && !muted ? 'text-destructive' : muted ? 'text-muted-foreground' : 'text-grape-strong'
              )}
            >
              {isOverBudget ? `超出 ${formatMinutes(progressTime - total)}` : `还剩 ${formatMinutes(remainingTime)}`}
            </span>
            <span
              aria-hidden="true"
              className={cn(
                'flex size-6 items-center justify-center rounded-full bg-grape-soft text-grape-strong transition-transform duration-200 group-hover:translate-x-0.5',
                muted && 'bg-muted text-muted-foreground'
              )}
            >
              <ArrowRight className="size-3.5" />
            </span>
          </span>
        </div>

        <div className="h-2 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
          <div
            className={cn(
              'h-full rounded-full transition-[width] duration-700 ease-out',
              muted
                ? 'bg-muted-foreground/40'
                : isOverBudget
                  ? 'bg-destructive'
                  : 'bg-gradient-to-r from-grape to-sky'
            )}
            style={{ width: `${progressRatio}%` }}
          />
        </div>

        <p className="sr-only">
          <Clock aria-hidden="true" /> {goal.title}：已完成 {formatMinutes(progressTime)}，总计{' '}
          {formatMinutes(total)}
          {isOverBudget ? '，已超出预算' : `，剩余 ${formatMinutes(remainingTime)}`}
        </p>
      </div>
    </Link>
  );
}