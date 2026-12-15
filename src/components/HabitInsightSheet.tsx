'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { HabitTemplate, TaskStatus } from '@/lib/types';
import { TaskService } from '@/services/task-service';
import { ExecutionLogService } from '@/services/execution-log-service';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, BarChart, Bar } from 'recharts';
import { TrendingUp, AlertTriangle, Clock, CheckCircle2, Activity } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { TONE } from '@/lib/tones';
import { cn } from '@/lib/utils';

interface HabitInsightSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  habit: HabitTemplate | null;
}

export function HabitInsightSheet({ open, onOpenChange, habit }: HabitInsightSheetProps) {
  const [loading, setLoading] = useState(false);

  // 预估进化论数据
  const [evolutionData, setEvolutionData] = useState<{ date: string; est: number; act: number }[]>([]);
  // 漏卡分析数据
  const [skipStats, setSkipStats] = useState({ external: 0, voluntary: 0, default: 0, totalExpired: 0 });
  // 节奏稳定性
  const [rhythm, setRhythm] = useState({ avgTime: '', stdDevMin: 0, sampleSize: 0 });

  const loadInsights = useCallback(async () => {
    if (!habit) return;
    setLoading(true);
    try {
      const allTasks = await TaskService.getAll();
      const habitTasks = allTasks.filter(t => t.template_id === habit.id).sort((a, b) => a.date.localeCompare(b.date));

      // 1. 预估进化论 (只统计已完成或至少有进展的)
      const evoData = habitTasks
        .filter(t => t.status === TaskStatus.COMPLETED || t.act_time > 0)
        .map(t => ({
          date: t.date.slice(5), // MM-DD
          est: t.est_time || 0,
          act: t.act_time || 0
        }));
      setEvolutionData(evoData);

      // 2. 漏卡分析
      const expiredTasks = habitTasks.filter(t => t.status === TaskStatus.EXPIRED);
      const extCount = expiredTasks.filter(t => t.skip_reason === 'external').length;
      const volCount = expiredTasks.filter(t => t.skip_reason === 'voluntary').length;
      const defCount = expiredTasks.length - extCount - volCount;
      setSkipStats({ external: extCount, voluntary: volCount, default: defCount, totalExpired: expiredTasks.length });

      // 3. 节奏稳定性
      const completedTasks = habitTasks.filter(t => t.status === TaskStatus.COMPLETED);
      const startTimesMin: number[] = [];

      for (const t of completedTasks) {
        const logs = await ExecutionLogService.getByTaskId(t.id!);
        if (logs && logs.length > 0) {
          // 只看当天的初次启动时间
          const firstLog = logs.sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime())[0];
          const st = new Date(firstLog.startTime);
          startTimesMin.push(st.getHours() * 60 + st.getMinutes());
        }
      }

      if (startTimesMin.length > 0) {
        const sum = startTimesMin.reduce((a, b) => a + b, 0);
        const avg = sum / startTimesMin.length;
        const variance = startTimesMin.reduce((acc, curr) => acc + Math.pow(curr - avg, 2), 0) / startTimesMin.length;
        const stdDev = Math.sqrt(variance);

        const avgH = Math.floor(avg / 60).toString().padStart(2, '0');
        const avgM = Math.floor(avg % 60).toString().padStart(2, '0');

        setRhythm({
          avgTime: `${avgH}:${avgM}`,
          stdDevMin: Math.round(stdDev),
          sampleSize: startTimesMin.length
        });
      }

    } catch (error) {
      console.error("Failed to load habit insights", error);
    } finally {
      setLoading(false);
    }
  }, [habit]);

  useEffect(() => {
    if (open && habit) {
      loadInsights();
    } else {
      setEvolutionData([]);
      setSkipStats({ external: 0, voluntary: 0, default: 0, totalExpired: 0 });
      setRhythm({ avgTime: '', stdDevMin: 0, sampleSize: 0 });
    }
  }, [open, habit, loadInsights]);

  const sectionTitle = 'flex items-center gap-2 border-b border-border/70 pb-2 font-display text-sm font-extrabold tracking-tight text-foreground';
  const emptyHint = 'flex items-center gap-2 rounded-xl bg-muted/60 px-4 py-3 text-sm text-muted-foreground';

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto border-l-0 p-0 pb-24 shadow-lift sm:max-w-md sm:rounded-l-[26px] sm:border-l md:max-w-lg lg:max-w-2xl">
        <div className="sticky top-0 z-10 border-b border-border/70 bg-card/85 px-5 py-4 pr-12 backdrop-blur-md sm:px-6">
          <SheetHeader className="gap-0.5 p-0">
            <SheetTitle className="flex items-center gap-2.5 text-lg">
              <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset', TONE.mint.chip, TONE.mint.border)}>
                <TrendingUp className="size-[18px]" aria-hidden="true" />
              </span>
              <span className="min-w-0 truncate">习惯洞察：{habit?.title}</span>
              {habit?.status === 'archived' ? (
                <Badge variant="neutral" className="shrink-0">已结束</Badge>
              ) : null}
            </SheetTitle>
            <SheetDescription className="pl-[46px]">
              客观还原该习惯在长周期下的数据表现与改进空间。
            </SheetDescription>
          </SheetHeader>
        </div>

        <div className="space-y-7 p-5 sm:p-6">
          {loading ? (
            <div className="space-y-6" aria-busy="true" aria-label="正在分析习惯数据">
              <div className="space-y-3">
                <Skeleton className="h-4 w-40" />
                <div className="grid grid-cols-2 gap-3">
                  <Skeleton className="h-20 rounded-xl" />
                  <Skeleton className="h-20 rounded-xl" />
                </div>
              </div>
              <div className="space-y-3">
                <Skeleton className="h-4 w-48" />
                <Skeleton className="h-56 rounded-xl" />
              </div>
              <div className="space-y-3">
                <Skeleton className="h-4 w-44" />
                <Skeleton className="h-20 rounded-xl" />
              </div>
            </div>
          ) : (
            <>
              {/* Rhythm Stability */}
              <section className="space-y-3">
                <h3 className={sectionTitle}>
                  <span className={cn('flex size-6 items-center justify-center rounded-lg', TONE.mint.chip)}>
                    <Clock className="size-3.5" aria-hidden="true" />
                  </span>
                  节奏稳定性 <span className="font-sans text-[11px] font-medium text-muted-foreground">Rhythm Stability</span>
                </h3>
                {rhythm.sampleSize === 0 ? (
                  <p className={emptyHint}>
                    <Activity className="size-4 shrink-0" aria-hidden="true" />
                    尚无足够打卡记录，无法测算启动节奏。
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <div className={cn('rounded-xl p-4 ring-1 ring-inset', TONE.mint.soft, TONE.mint.border)}>
                      <p className={cn('mb-1 text-xs font-semibold', TONE.mint.softText)}>平均启动时间</p>
                      <p className={cn('font-display text-2xl font-extrabold tabular-nums', TONE.mint.softText)}>{rhythm.avgTime}</p>
                    </div>
                    <div className={cn('rounded-xl p-4 ring-1 ring-inset', TONE.sky.soft, TONE.sky.border)}>
                      <p className={cn('mb-1 text-xs font-semibold', TONE.sky.softText)}>波动标准差</p>
                      <p className={cn('flex items-baseline gap-1 font-display text-2xl font-extrabold tabular-nums', TONE.sky.softText)}>
                        ±{rhythm.stdDevMin} <span className="text-xs font-semibold">分钟</span>
                      </p>
                    </div>
                  </div>
                )}
                <p className="px-1 text-[11px] text-muted-foreground">
                  * 波动越小，代表你的身体生物钟对该习惯越规律。
                </p>
              </section>

              {/* Estimation Evolution */}
              <section className="space-y-3">
                <h3 className={sectionTitle}>
                  <span className={cn('flex size-6 items-center justify-center rounded-lg', TONE.primary.chip)}>
                    <TrendingUp className="size-3.5" aria-hidden="true" />
                  </span>
                  预估进化论 <span className="font-sans text-[11px] font-medium text-muted-foreground">Estimation Evolution</span>
                </h3>
                {evolutionData.length < 2 ? (
                  <p className={emptyHint}>
                    <TrendingUp className="size-4 shrink-0" aria-hidden="true" />
                    需完成至少 2 次才可展示收敛曲线。
                  </p>
                ) : (
                  <div className="h-64 rounded-xl border border-border/70 bg-card p-3 shadow-soft">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={evolutionData} margin={{ top: 5, right: 20, bottom: 5, left: -20 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                        <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} dy={10} />
                        <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                        <Tooltip
                          contentStyle={{ borderRadius: '12px', border: '1px solid var(--border)', backgroundColor: 'var(--card)', boxShadow: '0 20px 44px -20px rgb(26 33 64 / 0.24)' }}
                          itemStyle={{ fontSize: '13px', paddingTop: '4px' }}
                          labelStyle={{ color: 'var(--muted-foreground)', fontSize: '12px', marginBottom: '4px' }}
                        />
                        <Legend iconType="circle" wrapperStyle={{ fontSize: '12px', marginTop: '10px' }} />
                        <Line type="monotone" name="预估时长" dataKey="est" stroke="var(--muted-foreground)" strokeWidth={2} dot={{ r: 4, strokeWidth: 0 }} />
                        <Line type="monotone" name="实际时长" dataKey="act" stroke="var(--primary)" strokeWidth={2} dot={{ r: 4, strokeWidth: 0, fill: 'var(--primary)' }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </section>

              {/* Skip Analysis */}
              <section className="space-y-3">
                <h3 className={sectionTitle}>
                  <span className={cn('flex size-6 items-center justify-center rounded-lg', TONE.sun.chip)}>
                    <AlertTriangle className="size-3.5" aria-hidden="true" />
                  </span>
                  漏卡分析 <span className="font-sans text-[11px] font-medium text-muted-foreground">Skip Retrospective</span>
                </h3>
                {skipStats.totalExpired === 0 ? (
                  <p className={cn('flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-medium ring-1 ring-inset', TONE.mint.soft, TONE.mint.softText, TONE.mint.border)}>
                    <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                    太棒了，目前保持着 0 漏卡的完美记录！
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="flex flex-col gap-2.5">
                      <div className={cn('flex items-center justify-between rounded-xl px-3 py-2.5 ring-1 ring-inset', TONE.sun.soft, TONE.sun.border)}>
                        <span className={cn('text-xs font-semibold', TONE.sun.softText)}>因外部干扰</span>
                        <span className={cn('font-display text-lg font-extrabold tabular-nums', TONE.sun.softText)}>{skipStats.external} 次</span>
                      </div>
                      <div className={cn('flex items-center justify-between rounded-xl px-3 py-2.5 ring-1 ring-inset', TONE.destructive.soft, TONE.destructive.border)}>
                        <span className={cn('text-xs font-semibold', TONE.destructive.softText)}>主动放弃</span>
                        <span className={cn('font-display text-lg font-extrabold tabular-nums', TONE.destructive.softText)}>{skipStats.voluntary} 次</span>
                      </div>
                      <div className="flex items-center justify-between rounded-xl bg-muted px-3 py-2.5 ring-1 ring-border ring-inset">
                        <span className="text-xs font-semibold text-muted-foreground">默认失效</span>
                        <span className="font-display text-lg font-extrabold text-muted-foreground tabular-nums">{skipStats.default} 次</span>
                      </div>
                    </div>
                    {/* 柱状图直观展示 */}
                    <div className="h-40 rounded-xl border border-border/70 bg-card p-2">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          layout="vertical"
                          data={[
                            { name: '外部干扰', count: skipStats.external, fill: 'var(--sun)' },
                            { name: '主动放弃', count: skipStats.voluntary, fill: 'var(--destructive)' },
                            { name: '自然过期', count: skipStats.default, fill: 'var(--muted-foreground)' },
                          ]}
                          margin={{ top: 10, right: 30, left: 20, bottom: 5 }}
                        >
                          <XAxis type="number" hide />
                          <YAxis dataKey="name" type="category" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                          <Tooltip cursor={{ fill: 'transparent' }} contentStyle={{ borderRadius: '12px', border: '1px solid var(--border)', backgroundColor: 'var(--card)', boxShadow: '0 20px 44px -20px rgb(26 33 64 / 0.24)' }} />
                          <Bar dataKey="count" radius={[0, 6, 6, 0]} barSize={16} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}