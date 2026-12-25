'use client';

import React, { useState } from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/app/empty-state';
import { AlertTriangle, Clock, Pencil, Plus } from 'lucide-react';
import { type Task, type ExecutionLog, TaskStatus } from '@/lib/types';
import { cn } from '@/lib/utils';
import { RetroactiveTaskDialog } from './RetroactiveTaskDialog';

import { insightMinutes, insightTags, shortTitle } from '@/lib/insight-tags';
import { TagDot, tagClass, tagStyle, type TagControl } from './InsightTags';

export interface DailyTimelineProps extends TagControl {
  logs: ExecutionLog[];
  tasks: Task[];
  nowMs: number;
  readOnly?: boolean;
  onDataChanged?: () => void;
}

const formatClock = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export function DailyTimeline({
  logs,
  tasks,
  nowMs,
  selection,
  select,
  readOnly = false,
  onDataChanged,
}: DailyTimelineProps) {
  const [retroDialogOpen, setRetroDialogOpen] = useState(false);
  const [retroStartTime, setRetroStartTime] = useState<Date>(new Date());
  const [retroEndTime, setRetroEndTime] = useState<Date>(new Date());

  const HALF_HOUR = 30 * 60 * 1000;

  const timelineBlocks = logs.flatMap((log) => {
    const task = tasks.find((t) => t.id === log.taskId);
    if (!task || task.is_school_done || (!log.endTime && task.status !== TaskStatus.RUNNING)) return [];
    const startMs = new Date(log.startTime).getTime();
    const endMs = log.endTime ? new Date(log.endTime).getTime() : nowMs;
    if (!(endMs > startMs)) return [];

    return [
      {
        log,
        tags: insightTags(task),
        key: log.id ?? log.taskId + '-' + log.startTime,
        task,
        startMs,
        endMs,
        durationMs: endMs - startMs,
      },
    ];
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
    fallbackNow.getHours() - 1,
  ).getTime();
  const fallbackMax = new Date(
    fallbackNow.getFullYear(),
    fallbackNow.getMonth(),
    fallbackNow.getDate(),
    fallbackNow.getHours() + 1,
  ).getTime();

  // 时间区间按半小时取整，且保证至少 1 小时，标签与色块使用同一组边界
  const minTime = hasBlocks ? roundedMin : fallbackMin;
  const maxTime = hasBlocks ? Math.max(roundedMax, roundedMin + 60 * 60 * 1000) : fallbackMax;

  const totalTimelineMs = Math.max(maxTime - minTime, 1);

  // 时间轴的真实边界（用于标签与色块定位，确保两端标签和色块一致）
  const startLabel = formatClock(minTime);
  const endLabel = formatClock(maxTime);
  const trackTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
    ratio,
    label: formatClock(minTime + ratio * totalTimelineMs),
  }));

  // 检查时间重叠
  const isConflict = (block: (typeof timelineBlocks)[number]) => {
    return timelineBlocks.some(
      (other) => other.log.id !== block.log.id && block.startMs < other.endMs && block.endMs > other.startMs,
    );
  };

  type Block = (typeof timelineBlocks)[number];
  const matches = (block: Block) => !!selection && block.tags.includes(selection.tag);
  const visibleTag = (block: Block) => (selection && matches(block) ? selection.tag : block.tags[0]);
  const toggleSelected = (block: Block) =>
    select(selection?.logId === block.key ? null : { tag: visibleTag(block), logId: block.key });

  const openRetroDialog = (start: Date, end: Date) => {
    setRetroStartTime(start);
    setRetroEndTime(end);
    setRetroDialogOpen(true);
  };

  const handleBlankClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const percentage = e.detail === 0 ? 0.5 : Math.min(1, Math.max(0, clickX / rect.width));
    const clickedTimeMs = minTime + percentage * totalTimelineMs;

    // Suggest a 30 minute block around the clicked time
    openRetroDialog(new Date(clickedTimeMs - 15 * 60 * 1000), new Date(clickedTimeMs + 15 * 60 * 1000));
  };

  const tagLegend = Array.from(new Set(timelineBlocks.flatMap((b) => b.tags)));
  const selectedBlocks = timelineBlocks.filter(matches);
  const detail = selectedBlocks.find((b) => b.key === selection?.logId);
  const selectedMinutes = selectedBlocks.reduce((n, b) => n + b.durationMs, 0) / 60000;

  const sortedBlocks = [...timelineBlocks].sort((a, b) => a.startMs - b.startMs);

  return (
    <>
      <Card className="relative z-10 w-full overflow-visible">
        <CardHeader className="pb-4">
          <div className="flex items-start gap-2.5">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sun-soft text-sun-strong">
              <Clock className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <CardTitle className="text-base">当日专注时间轴</CardTitle>
              <CardDescription>
                {startLabel} – {endLabel} · 点击标签查看对应时段。{!readOnly && '点击空白处可补录。'}
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="overflow-visible">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="时间轴标签">
            {tagLegend.map((tag) => {
              const active = selection?.tag === tag;
              return (
                <button
                  type="button"
                  key={tag}
                  aria-pressed={active}
                  className={cn(
                    'inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold hover:bg-muted',
                    active ? 'bg-primary-soft ring-1 ring-inset ring-primary' : 'bg-muted/50',
                  )}
                  onClick={() => select(active ? null : { tag })}
                >
                  <TagDot tag={tag} />
                  <span className="break-all">{tag}</span>
                </button>
              );
            })}
            {timelineBlocks.some((b) => !b.log.endTime) && (
              <span className="inline-flex items-center gap-1 text-xs">
                <Clock className="size-4 animate-pulse" />
                进行中
              </span>
            )}
            {timelineBlocks.some(isConflict) && (
              <span className="inline-flex items-center gap-1 text-xs text-destructive">
                <AlertTriangle className="size-4" />
                时间重叠
              </span>
            )}
          </div>
          <div className="relative mt-5 mb-2">
            <div
              role="group"
              aria-label="在家计时片段"
              className="relative h-12 w-full min-w-0 rounded-xl bg-muted"
            >
              {!readOnly && (
                <button
                  type="button"
                  className="absolute inset-0 cursor-crosshair rounded-xl focus-visible:ring-2 focus-visible:ring-primary"
                  aria-label="补录专注片段"
                  onClick={handleBlankClick}
                />
              )}
              {timelineBlocks.map((block) => {
                const leftPct = ((block.startMs - minTime) / totalTimelineMs) * 100;
                const widthPct = (block.durationMs / totalTimelineMs) * 100;
                const active = !block.log.endTime;
                const conflict = isConflict(block);
                const tag = visibleTag(block);
                const highlighted = matches(block);
                const selected = selection?.logId === block.key;
                return (
                  <button
                    type="button"
                    key={block.key}
                    aria-pressed={highlighted}
                    aria-label={
                      block.task.title +
                      '，' +
                      tag +
                      '，' +
                      formatClock(block.startMs) +
                      ' 至 ' +
                      (active ? '进行中' : formatClock(block.endMs)) +
                      '，' +
                      insightMinutes(block.durationMs / 60000) +
                      (conflict ? '，时间重叠' : '')
                    }
                    className={cn(
                      'absolute h-full rounded-md transition-transform hover:z-20 focus-visible:z-30 focus-visible:ring-2 focus-visible:ring-foreground',
                      highlighted && 'z-10 scale-y-110',
                      selected && 'z-20 scale-y-125',
                      selection && !highlighted && 'opacity-55',
                    )}
                    style={{ left: leftPct + '%', width: widthPct + '%', minWidth: '3px' }}
                    onClick={() => toggleSelected(block)}
                  >
                    <span
                      className={cn(
                        'insight-block flex h-full items-center justify-center overflow-hidden rounded-md text-xs font-bold shadow-sm',
                        tagClass(tag),
                        active && 'motion-safe:animate-pulse',
                        conflict && 'ring-2 ring-destructive',
                        selected && !conflict && 'ring-2 ring-foreground ring-offset-1 ring-offset-card',
                      )}
                      style={tagStyle(tag)}
                      aria-hidden
                    >
                      <span className="insight-abbr truncate">{shortTitle(block.task.title)}</span>
                      <span className="insight-title truncate px-1">{block.task.title}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            {/* 刻度标签：与轴的开始/结束边界一致 */}
            <div className="relative mt-2 h-4" aria-hidden="true">
              {trackTicks.map((tick) => (
                <span
                  key={tick.ratio}
                  className={cn(
                    'absolute -translate-x-1/2 text-[11px] font-medium tabular-nums text-muted-foreground',
                    tick.ratio === 0 && 'translate-x-0',
                    tick.ratio === 1 && '-translate-x-full',
                    tick.ratio === 0.25 && 'hidden sm:inline',
                    tick.ratio === 0.75 && 'hidden sm:inline',
                  )}
                  style={{ left: `${tick.ratio * 100}%` }}
                >
                  {tick.label}
                </span>
              ))}
            </div>
          </div>

          {selection && (
            <div className="mt-4 flex items-center gap-2 rounded-xl bg-muted/70 px-3 text-sm">
              <TagDot tag={selection.tag} />
              <div aria-live="polite" className="min-w-0 flex-1 break-words py-2">
                <strong>{selection.tag}</strong> · {selectedBlocks.length} 段 · 在家{' '}
                {insightMinutes(selectedMinutes)}
                {detail && (
                  <div className="text-xs text-muted-foreground">
                    {detail.task.title} · {formatClock(detail.startMs)} –{' '}
                    {detail.log.endTime ? formatClock(detail.endMs) : '进行中'} ·{' '}
                    {insightMinutes(detail.durationMs / 60000)}
                  </div>
                )}
              </div>
              <Button
                type="button"
                className="min-h-11"
                size="sm"
                variant="ghost"
                onClick={() => select(null)}
              >
                显示全部
              </Button>
            </div>
          )}
          {timelineBlocks.length === 0 ? (
            <EmptyState
              icon={Clock}
              tone="sun"
              compact
              title="这个时段还没有专注记录"
              description={
                readOnly
                  ? '孩子开始计时后，这里会显示专注记录。'
                  : '点击时间轴空白处补录，或直接补录一段刚刚完成的专注。'
              }
              action={
                !readOnly && (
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
                )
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
                {sortedBlocks.map((block) => {
                  const blockId = block.key;
                  const isActive = !block.log.endTime;
                  const isSelected = matches(block);
                  const conflict = isConflict(block);
                  const tag = visibleTag(block);
                  const durationLabel = insightMinutes(block.durationMs / 60000);

                  return (
                    <button
                      key={`legend-${blockId}`}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSelected(block);
                      }}
                      className={cn(
                        'flex min-h-11 items-start gap-2.5 rounded-xl border p-3 text-left text-sm shadow-soft transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2',
                        isSelected
                          ? 'border-primary/30 bg-primary-soft'
                          : 'border-border/70 bg-muted/40 hover:bg-muted/70',
                        selection && !isSelected && 'opacity-50',
                        conflict && !isSelected && 'border-destructive/30 bg-destructive-soft/40',
                      )}
                    >
                      <span className="mt-1 flex">
                        <TagDot tag={tag} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span
                          className={cn(
                            'flex items-center gap-1 truncate font-semibold',
                            isSelected ? 'text-primary-strong' : 'text-foreground',
                          )}
                        >
                          <span className="truncate">{block.task.title}</span>
                          {block.task.is_adjusted && (
                            <Pencil className="size-3 shrink-0 text-muted-foreground" aria-label="人工修正" />
                          )}
                          {conflict && (
                            <AlertTriangle
                              className="size-3.5 shrink-0 text-destructive"
                              aria-label="时间重叠"
                            />
                          )}
                        </span>
                        <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
                          <span className="break-all">{tag}</span>
                          <span className="font-mono tabular-nums">{formatClock(block.startMs)}</span>
                          <span className="text-border">~</span>
                          {isActive ? (
                            <span className="font-semibold text-sun-strong">进行中</span>
                          ) : (
                            <span className="font-mono tabular-nums">{formatClock(block.endMs)}</span>
                          )}
                          <span
                            className={cn(
                              'rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums',
                              isSelected
                                ? 'bg-primary/15 text-primary-strong'
                                : 'bg-muted text-muted-foreground',
                            )}
                          >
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
