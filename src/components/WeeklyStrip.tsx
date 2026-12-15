'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, Check, Flame, Minus } from 'lucide-react';
import { StatsService, DayStat } from '@/services/stats-service';
import { cn } from '@/lib/utils';

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function WeeklyStrip() {
  const [stats, setStats] = useState<DayStat[]>([]);

  useEffect(() => {
    const loadStats = async () => {
      const end = new Date();
      const start = new Date();
      start.setDate(end.getDate() - 6);

      const startDateStr = start.toISOString().slice(0, 10);
      const endDateStr = end.toISOString().slice(0, 10);

      const s = await StatsService.getDailyStats(startDateStr, endDateStr);
      setStats(s);
    };
    loadStats();
  }, []);

  if (stats.length === 0) return null;

  const todayStr = new Date().toISOString().slice(0, 10);
  const successDays = stats.filter((d) => d.status === 'SUCCESS').length;

  const dayLabel = (dateStr: string) => {
    if (dateStr === todayStr) return '今天';
    return WEEKDAYS[new Date(dateStr + 'T00:00:00').getDay()];
  };

  return (
    <section
      aria-label="最近七天的节奏达成情况"
      className="overflow-hidden rounded-[22px] bg-card p-3.5 shadow-soft ring-1 ring-border/70 sm:p-4"
    >
      <div className="mb-3 flex items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-2">
          <span className="flex size-7 items-center justify-center rounded-lg bg-sun-soft text-sun-strong">
            <Flame className="size-4" aria-hidden="true" />
          </span>
          <h2 className="font-display text-sm font-extrabold tracking-tight text-foreground">本周节奏</h2>
        </div>
        <p className="text-[11px] font-semibold text-muted-foreground">
          <span className="font-display text-sm font-extrabold text-sun-strong tabular-nums">{successDays}</span>
          <span className="mx-1">/ 7 天达标</span>
        </p>
      </div>

      <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
        {stats.map((day) => {
          const isToday = day.date === todayStr;
          const success = day.status === 'SUCCESS';
          const warning = day.status === 'WARNING';
          const dateNum = Number(day.date.slice(8, 10));

          return (
            <div
              key={day.date}
              title={`${day.date}：${
                success ? '节奏完美' : warning ? '节奏失衡' : day.totalTasks === 0 ? '休息 / 无任务' : '进行中'
              }（完成 ${day.completedTasks}/${day.totalTasks}）`}
              className={cn(
                'group relative flex flex-col items-center justify-center gap-1 rounded-2xl px-0.5 py-2 transition-all duration-200 sm:py-2.5',
                success
                  ? 'bg-mint-soft/80 ring-1 ring-mint/20'
                  : warning
                    ? 'bg-sun-soft/80 ring-1 ring-sun/20'
                    : 'bg-muted/50 ring-1 ring-transparent',
                isToday && 'ring-2 ring-primary/50',
                'hover:-translate-y-0.5 hover:shadow-soft'
              )}
            >
              <span
                className={cn(
                  'text-[10px] font-bold leading-none',
                  isToday ? 'text-primary-strong' : 'text-muted-foreground'
                )}
              >
                {dayLabel(day.date)}
              </span>
              <span
                className={cn(
                  'font-display text-sm font-extrabold leading-none tabular-nums sm:text-base',
                  isToday ? 'text-primary-strong' : 'text-foreground'
                )}
              >
                {dateNum}
              </span>
              <span
                className={cn(
                  'mt-0.5 flex size-4 items-center justify-center rounded-full',
                  success
                    ? 'bg-mint-strong text-white'
                    : warning
                      ? 'bg-sun-strong text-white'
                      : 'bg-muted-foreground/15 text-muted-foreground'
                )}
              >
                {success ? (
                  <Check className="size-3" strokeWidth={3} aria-hidden="true" />
                ) : warning ? (
                  <AlertTriangle className="size-2.5" strokeWidth={2.6} aria-hidden="true" />
                ) : (
                  <Minus className="size-2.5" strokeWidth={3} aria-hidden="true" />
                )}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}