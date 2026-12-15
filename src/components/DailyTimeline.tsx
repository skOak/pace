'use client';

import React, { useState } from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/app/empty-state';
import { AlertTriangle, Clock, Pencil, Plus } from 'lucide-react';
import { Task, ExecutionLog } from '@/lib/types';
import { formatDuration } from '@/lib/forecast-utils';
import { cn } from '@/lib/utils';
import { RetroactiveTaskDialog } from './RetroactiveTaskDialog';

/** 用设计系统 chart token 给标签着色，保持与洞察页图表一致 */
const TAG_COLORS = [
  'var(--color-chart-1)',
  'var(--color-chart-2)',
  'var(--color-chart-3)',
  'var(--color-chart-4)',
  'var(--color-chart-5)',
  'var(--color-accent)',
  'var(--color-primary-strong)',
  'var(--color-sun-strong)',
];

export interface DailyTimelineProps {
  logs: ExecutionLog[];
  tasks: Task[];
  tagStats?: { tag: string; totalTime: number }[];
  onDataChanged?: () => void;
}

const formatClock = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export function DailyTimeline({ logs, tasks, tagStats = [], onDataChanged }: DailyTimelineProps) {
  const [selectedLogId, setSelectedLogId] = useState<number | string | null>(null);
  const [retroDialogOpen, setRetroDialogOpen] = useState(false);
  const [retroStartTime, setRetroStartTime] = useState<Date>(new Date());
  const [retroEndTime, setRetroEndTime] = useState<Date>(new Date());

  const nowMs = new Date().getTime();
  const HALF_HOUR = 30 * 60 * 1000;

  const timelineBlocks = logs.flatMap(log => {
    const task = tasks.find(t => t.id === log.taskId);
    if (!task) return [];
    const startMs = new Date(log.startTime).getTime();
    const endMs = log.endTime ? new Date(log.endTime).getTime() : nowMs;

    return [{
      log,
      task,
      startMs,
      endMs,
      durationMs: endMs - startMs
    }];
  });

  const hasBlocks = timelineBlocks.length > 0;
  const rawMin = timelineBlocks.reduce((min, block) => Math.min(min, block.startMs), Infinity);
  const rawMax = timelineBlocks.reduce((max, block) => Math.max(max, block.endMs), -Infinity);
  const roundedMin = Math.floor(rawMin / HALF_HOUR) * HALF_HOUR;
  const roundedMax = Math.ceil(rawMax / HALF_HOUR) * HALF_HOUR;

  // 没有记录时也展示一个可点击的当前时间窗，方便快速补录
  const fallbackNow = new Date();
  const fallbackMin = new Date(
    fallbackNow.getFullYear(),
    fallbackNow.getMonth(),
    fallbackNow.getDate(),
    fallbackNow.getHours() - 1
  ).getTime();
  const fallbackMax = new Date(
    fallbackNow.getFullYear(),
    fallbackNow.getMonth(),
    fallbackNow.getDate(),
    fallbackNow.getHours() + 1
  ).getTime();

  // 时间区间按半小时取整，且保证至少 1 小时，标签与色块使用同一组边界
  const minTime = hasBlocks ? roundedMin : fallbackMin;
  const maxTime = hasBlocks ? Math.max(roundedMax, roundedMin + 60 * 60 * 1000) : fallbackMax;

  const totalTimelineMs = Math.max(maxTime - minTime, 1);

  // 时间轴的真实边界（用于标签与色块定位，确保两端标签和色块一致）
  const startLabel = formatClock(minTime);
  const endLabel = formatClock(maxTime);
  const trackTicks = [0, 0.25, 0.5, 0.75, 1].map(ratio => ({
    ratio,
    label: formatClock(minTime + ratio * totalTimelineMs),
  }));

  // 检查时间重叠
  const isConflict = (block: (typeof timelineBlocks)[number]) => {
    return timelineBlocks.some(other =>
      other.log.id !== block.log.id &&
      block.startMs < other.endMs &&
      block.endMs > other.startMs
    );
  };

  const colorIndexFor = (block: (typeof timelineBlocks)[number]) => {
    let colorIndex = 0;
    if (block.task.tags?.length > 0) {
      const tagStatIndex = tagStats.findIndex(ts => ts.tag === block.task.tags[0]);
      if (tagStatIndex !== -1) colorIndex = tagStatIndex;
    }
    return colorIndex;
  };

  const blockColor = (block: (typeof timelineBlocks)[number]) =>
    isConflict(block) ? 'var(--color-destructive)' : TAG_COLORS[colorIndexFor(block) % TAG_COLORS.length];

  const toggleSelected = (blockId: number | string) =>
    setSelectedLogId(prev => (prev === blockId ? null : blockId));

  const openRetroDialog = (start: Date, end: Date) => {
    setRetroStartTime(start);
    setRetroEndTime(end);
    setRetroDialogOpen(true);
  };

  const handleBlankClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const percentage = Math.min(1, Math.max(0, clickX / rect.width));
    const clickedTimeMs = minTime + percentage * totalTimelineMs;

    // Suggest a 30 minute block around the clicked time
    openRetroDialog(new Date(clickedTimeMs - 15 * 60 * 1000), new Date(clickedTimeMs + 15 * 60 * 1000));
  };

  const handleBlankKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    const now = new Date();
    openRetroDialog(new Date(now.getTime() - 15 * 60 * 1000), new Date(now.getTime() + 15 * 60 * 1000));
  };

  const tagLegend = Array.from(
    new Map(
      timelineBlocks.map(block => {
        const tag = block.task.tags?.[0] || '未分类';
        return [tag, blockColor(block)] as const;
      })
    ).entries()
  );

  const sortedBlocks = [...timelineBlocks].sort((a, b) => a.startMs - b.startMs);

  return (
    <>
      <Card className="relative z-10 w-full overflow-visible" onClick={() => setSelectedLogId(null)}>
        <CardHeader className="pb-4">
          <div className="flex items-start gap-2.5">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sun-soft text-sun-strong">
              <Clock className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <CardTitle className="text-base">当日专注时间轴</CardTitle>
              <CardDescription>
                {startLabel} – {endLabel} 的专注片段排布，点击空白处可快速补录。
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="overflow-visible">
          {/* 图例 */}
          <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-full bg-primary" aria-hidden="true" />
              已结束片段
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 animate-pulse rounded-full bg-sun" aria-hidden="true" />
              进行中
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-full bg-destructive" aria-hidden="true" />
              时间重叠
            </span>
            {tagLegend.length > 0 && (
              <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <span className="font-semibold text-foreground/70">标签：</span>
                {tagLegend.map(([tag, color]) => (
                  <span key={tag} className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
                    <span className="max-w-24 truncate">{tag}</span>
                  </span>
                ))}
              </span>
            )}
          </div>

          {/* 时间轴轨道 */}
          <div className="relative mt-12 mb-2">
            <div className="absolute -top-7 inset-x-0 flex items-center justify-between text-xs font-semibold tabular-nums text-muted-foreground">
              <span>{startLabel}</span>
              <span>{endLabel}</span>
            </div>

            <div
              className="group relative h-12 w-full min-w-0 cursor-crosshair rounded-xl bg-muted ring-1 ring-inset ring-border/60 transition-colors hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              onClick={handleBlankClick}
              onKeyDown={handleBlankKeyDown}
              role="button"
              tabIndex={0}
              aria-label={`专注时间轴，范围 ${startLabel} 至 ${endLabel}。按回车补录当前时段专注记录。`}
              title="点击空白处补录记录"
            >
              {timelineBlocks.map((block, idx) => {
                const blockId = block.log.id || `idx-${idx}`;
                const leftPct = ((block.startMs - minTime) / totalTimelineMs) * 100;
                const widthPct = (block.durationMs / totalTimelineMs) * 100;
                const isActive = !block.log.endTime;
                const isSelected = selectedLogId === blockId;
                const conflict = isConflict(block);
                const color = blockColor(block);
                const durationLabel = formatDuration(block.durationMs / 60000);
                // 浮层按色块位置对齐，避免贴近边缘时把页面撑出横向滚动
                const tooltipAlign = leftPct > 60 ? 'right-0' : leftPct < 20 ? 'left-0' : 'left-1/2 -translate-x-1/2';

                return (
                  <div
                    key={`log-${blockId}`}
                    role="button"
                    tabIndex={0}
                    aria-pressed={isSelected}
                    aria-label={`${block.task.title}，${formatClock(block.startMs)} 至 ${isActive ? '进行中' : formatClock(block.endMs)}，时长 ${durationLabel}${conflict ? '，与其它记录时间重叠' : ''}`}
                    className={cn(
                      'absolute h-full cursor-pointer rounded-md transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2',
                      'after:absolute after:inset-y-0 after:-inset-x-1.5 after:content-[\'\']',
                      isSelected ? 'z-[60]' : 'z-10 hover:z-50',
                      selectedLogId && !isSelected ? 'opacity-30' : 'opacity-100'
                    )}
                    style={{
                      left: `${Math.max(0, leftPct)}%`,
                      width: `${Math.min(100 - leftPct, widthPct)}%`,
                      minWidth: '4px'
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSelected(blockId);
                    }}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter' && e.key !== ' ') return;
                      e.preventDefault();
                      e.stopPropagation();
                      toggleSelected(blockId);
                    }}
                  >
                    <div
                      className={cn(
                        'h-full w-full origin-center rounded-md border border-white/25 shadow-sm transition-transform',
                        isActive && 'animate-pulse ring-2 ring-sun/40',
                        isSelected ? 'scale-y-[1.35] ring-2 ring-primary shadow-md' : 'hover:scale-y-110',
                        conflict && 'border-2 border-destructive'
                      )}
                      style={{ backgroundColor: color }}
                    />

                    {/* 选中后的浮层信息 */}
                    {isSelected && (
                      <div
                        className={cn(
                          'pointer-events-none absolute bottom-[calc(100%+14px)] z-[70] flex max-w-[240px] origin-bottom animate-in fade-in zoom-in-95 flex-col items-center whitespace-nowrap rounded-xl border border-border bg-card px-3.5 py-2.5 text-card-foreground shadow-lift',
                          tooltipAlign
                        )}
                      >
                        <div className="mb-1.5 flex items-center gap-1.5">
                          <span className="size-2 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
                          <span className="max-w-[180px] truncate text-xs font-semibold">
                            {block.task.title}
                          </span>
                          {block.task.is_adjusted && (
                            <Pencil className="size-3 text-muted-foreground" aria-label="该记录经过人工修正" />
                          )}
                          {conflict && <AlertTriangle className="size-3 text-destructive" aria-label="时间重叠" />}
                        </div>
                        <div className="flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
                          <span>{formatClock(block.startMs)}</span>
                          <span className="text-border">~</span>
                          {isActive ? (
                            <span className="animate-pulse font-bold text-sun-strong">进行中</span>
                          ) : (
                            <span>{formatClock(block.endMs)}</span>
                          )}
                        </div>
                        <div
                          className={cn(
                            'absolute top-full border-[6px] border-transparent border-t-card',
                            leftPct > 60 ? 'right-4' : leftPct < 20 ? 'left-4' : 'left-1/2 -translate-x-1/2'
                          )}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* 刻度标签：与轴的开始/结束边界一致 */}
            <div className="relative mt-2 h-4" aria-hidden="true">
              {trackTicks.map(tick => (
                <span
                  key={tick.ratio}
                  className={cn(
                    'absolute -translate-x-1/2 text-[11px] font-medium tabular-nums text-muted-foreground',
                    tick.ratio === 0 && 'translate-x-0',
                    tick.ratio === 1 && '-translate-x-full',
                    tick.ratio === 0.25 && 'hidden sm:inline',
                    tick.ratio === 0.75 && 'hidden sm:inline'
                  )}
                  style={{ left: `${tick.ratio * 100}%` }}
                >
                  {tick.label}
                </span>
              ))}
            </div>
          </div>

          {timelineBlocks.length === 0 ? (
            <EmptyState
              icon={Clock}
              tone="sun"
              compact
              title="这个时段还没有专注记录"
              description="点击时间轴空白处补录，或直接补录一段刚刚完成的专注。"
              action={
                <Button
                  variant="soft"
                  className="h-11 px-4"
                  onClick={(e) => {
                    e.stopPropagation();
                    const now = new Date();
                    openRetroDialog(new Date(now.getTime() - 30 * 60 * 1000), now);
                  }}
                >
                  <Plus aria-hidden="true" />
                  补录专注
                </Button>
              }
            />
          ) : (
            <div className="mt-6">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold tracking-wide text-muted-foreground">
                  时间片段 <span className="tabular-nums">{timelineBlocks.length}</span>
                </h3>
                <span className="text-[11px] text-muted-foreground">点击或按回车查看详情</span>
              </div>
              <div className="grid max-h-72 grid-cols-1 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2 xl:grid-cols-3">
                {sortedBlocks.map((block, idx) => {
                  const blockId = block.log.id || `idx-${idx}`;
                  const isActive = !block.log.endTime;
                  const isSelected = selectedLogId === blockId;
                  const conflict = isConflict(block);
                  const color = blockColor(block);
                  const durationLabel = formatDuration(block.durationMs / 60000);

                  return (
                    <button
                      key={`legend-${blockId}`}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSelected(blockId);
                      }}
                      className={cn(
                        'flex min-h-11 items-start gap-2.5 rounded-xl border p-3 text-left text-sm shadow-soft transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2',
                        isSelected
                          ? 'border-primary/30 bg-primary-soft'
                          : 'border-border/70 bg-muted/40 hover:bg-muted/70',
                        selectedLogId && !isSelected && 'opacity-50',
                        conflict && !isSelected && 'border-destructive/30 bg-destructive-soft/40'
                      )}
                    >
                      <span
                        className="mt-1 size-2.5 shrink-0 rounded-full shadow-sm"
                        style={{ backgroundColor: color }}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1">
                        <span className={cn('flex items-center gap-1 truncate font-semibold', isSelected ? 'text-primary-strong' : 'text-foreground')}>
                          <span className="truncate">{block.task.title}</span>
                          {block.task.is_adjusted && (
                            <Pencil className="size-3 shrink-0 text-muted-foreground" aria-label="人工修正" />
                          )}
                          {conflict && <AlertTriangle className="size-3.5 shrink-0 text-destructive" aria-label="时间重叠" />}
                        </span>
                        <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
                          <span className="font-mono tabular-nums">{formatClock(block.startMs)}</span>
                          <span className="text-border">~</span>
                          {isActive ? (
                            <span className="font-semibold text-sun-strong">进行中</span>
                          ) : (
                            <span className="font-mono tabular-nums">{formatClock(block.endMs)}</span>
                          )}
                          <span className={cn('rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums', isSelected ? 'bg-primary/15 text-primary-strong' : 'bg-muted text-muted-foreground')}>
                            {durationLabel}
                          </span>
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <RetroactiveTaskDialog 
        open={retroDialogOpen}
        onOpenChange={setRetroDialogOpen}
        defaultStartTime={retroStartTime}
        defaultEndTime={retroEndTime}
        onTaskCreated={() => {
          if (onDataChanged) onDataChanged();
        }}
      />
    </>
  );
}