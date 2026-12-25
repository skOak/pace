'use client';
import { completedInRange } from '@/lib/flex';
import { FlexReport } from '@/components/FlexPlanner';
import { useAuth } from '@/components/providers/AuthProvider';
import { useStudyUpdates } from '@/components/providers/useStudyUpdates';

import { localDay } from '@/lib/day';
import { useState, useEffect } from 'react';
import { StatsService, DayStat, TagStat } from '@/services/stats-service';
import { ExecutionLogService } from '@/services/execution-log-service';
import { Task, TaskStatus, DailyAnchor, ExecutionLog } from '@/lib/types';
import { calculateDeviationRatio, formatDuration } from '@/lib/forecast-utils';
import { ensureDbReady } from '@/lib/db';
import { DbErrorScreen } from '@/components/DbErrorScreen';
import { PageHeader } from '@/components/app/page-header';
import { StatCard } from '@/components/app/stat-card';
import { EmptyState } from '@/components/app/empty-state';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import {
  Activity,
  AlertCircle,
  ArrowDownWideNarrow,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Clock,
  Lightbulb,
  ListChecks,
  PieChart,
  Sparkles,
  Tags,
  Target,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import {
  BarChart as RBarChart,
  Bar,
  CartesianGrid,
  Cell,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  type TooltipValueType,
} from 'recharts';
import { DailyTimeline } from '@/components/DailyTimeline';

type DateRange = 'today' | 'yesterday' | 'week' | 'month' | 'year';
type SortBy = 'default' | 'actualTime' | 'deviation';

const RANGE_TABS: { value: DateRange; label: string }[] = [
  { value: 'today', label: '今日' },
  { value: 'yesterday', label: '昨日' },
  { value: 'week', label: '近 7 天' },
  { value: 'month', label: '近 30 天' },
  { value: 'year', label: '近 1 年' },
];

const SORT_OPTIONS: { value: SortBy; label: string }[] = [
  { value: 'default', label: '默认排列' },
  { value: 'actualTime', label: '实际耗时最长' },
  { value: 'deviation', label: '偏差最大' },
];

/** 图表统一取设计系统 chart token，保证浅色/深色下都成立 */
const CHART_COLORS = [
  'var(--color-chart-1)',
  'var(--color-chart-2)',
  'var(--color-chart-3)',
  'var(--color-chart-4)',
  'var(--color-chart-5)',
];

const TOOLTIP_STYLE = {
  backgroundColor: 'var(--card)',
  border: '1px solid var(--border)',
  borderRadius: '14px',
  boxShadow: 'var(--shadow-lift)',
  fontFamily: 'inherit',
  fontSize: '12px',
  padding: '8px 12px',
} as const;

const TOOLTIP_LABEL_STYLE = {
  color: 'var(--foreground)',
  fontWeight: 700,
  fontSize: '12px',
  marginBottom: '4px',
} as const;

const TOOLTIP_ITEM_STYLE = {
  color: 'var(--muted-foreground)',
  fontSize: '12px',
} as const;

const AXIS_TICK = { fill: 'var(--color-muted-foreground)', fontSize: 11 } as const;

function toDateKey(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseDateKey(key: string) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function CardHeading({
  icon: Icon,
  iconClass,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  iconClass: string;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <CardHeader className="flex flex-row items-start justify-between gap-3 pb-4">
      <div className="flex min-w-0 items-start gap-2.5">
        <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-lg', iconClass)}>
          <Icon className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <CardTitle className="text-base">{title}</CardTitle>
          {description ? <CardDescription>{description}</CardDescription> : null}
        </div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </CardHeader>
  );
}

/** GitHub 风格热力图：月视图格子更大，年视图更密；移动端在卡片内横向滚动 */
function ActivityHeatmap({ stats }: { stats: DayStat[] }) {
  if (stats.length === 0) {
    return (
      <EmptyState
        icon={CalendarDays}
        tone="sun"
        compact
        title="暂无热力图数据"
        description="完成任务并记录专注后，这里会点亮你每天的节奏。"
      />
    );
  }

  const dense = stats.length > 40;
  const byDate = new Map(stats.map(stat => [stat.date, stat]));
  const firstDate = parseDateKey(stats[0].date);
  const lastDate = parseDateKey(stats[stats.length - 1].date);
  const gridStart = new Date(firstDate);
  gridStart.setDate(gridStart.getDate() - ((gridStart.getDay() + 6) % 7)); // 以周一为一周起点

  const cells: { key: string; stat?: DayStat; inRange: boolean }[] = [];
  const cursor = new Date(gridStart);
  while (cursor <= lastDate || cells.length % 7 !== 0) {
    const key = toDateKey(cursor);
    cells.push({ key, stat: byDate.get(key), inRange: cursor >= firstDate && cursor <= lastDate });
    cursor.setDate(cursor.getDate() + 1);
  }

  const weeks: (typeof cells)[] = [];
  for (let i = 0; i < cells.length; i += 7) {
    weeks.push(cells.slice(i, i + 7));
  }

  // 月份标签：每周一列的起点换月时打一个标签
  const monthLabels: { week: number; label: string }[] = [];
  let lastMonth = -1;
  weeks.forEach((week, weekIndex) => {
    const weekStart = parseDateKey(week[0].key);
    const month = weekStart.getMonth();
    if (month !== lastMonth) {
      lastMonth = month;
      monthLabels.push({ week: weekIndex, label: `${month + 1}月` });
    }
  });

  const successDays = stats.filter(stat => stat.status === 'SUCCESS').length;
  const warningDays = stats.filter(stat => stat.status === 'WARNING').length;
  const completedTasks = stats.reduce((sum, stat) => sum + stat.completedTasks, 0);
  const summary = `${stats.length} 天中节奏达标 ${successDays} 天、需要留意 ${warningDays} 天，共完成 ${completedTasks} 个任务`;

  const statusLabel = (stat: DayStat) =>
    stat.status === 'SUCCESS' ? '节奏达标' : stat.status === 'WARNING' ? '需要留意' : '记录不完整';

  return (
    <div className={cn(dense
      ? '[--heat-cell:10px] [--heat-gap:2px] sm:[--heat-cell:13px] sm:[--heat-gap:3px]'
      : '[--heat-cell:26px] [--heat-gap:5px] sm:[--heat-cell:34px] sm:[--heat-gap:7px]')}
    >
      <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <div className="overflow-x-auto pb-1">
            <div className="flex w-max min-w-full gap-2">
          {/* 星期几（周一/周三/周五/周日） */}
          <div
            className="mt-5 grid shrink-0 text-[10px] leading-none text-muted-foreground"
            style={{ gridTemplateRows: 'repeat(7, var(--heat-cell))', gap: 'var(--heat-gap)' }}
            aria-hidden="true"
          >
            <span className="flex items-center" style={{ gridRowStart: 1 }}>一</span>
            <span className="flex items-center" style={{ gridRowStart: 3 }}>三</span>
            <span className="flex items-center" style={{ gridRowStart: 5 }}>五</span>
            <span className="flex items-center" style={{ gridRowStart: 7 }}>日</span>
          </div>

          <div>
            <div className="relative mb-1 h-4" aria-hidden="true">
              {monthLabels.map(monthLabel => (
                <span
                  key={`${monthLabel.week}-${monthLabel.label}`}
                  className="absolute top-0 whitespace-nowrap text-[10px] font-medium text-muted-foreground"
                  style={{ left: `calc(${monthLabel.week} * (var(--heat-cell) + var(--heat-gap)))` }}
                >
                  {monthLabel.label}
                </span>
              ))}
            </div>

            <div
              className="grid"
              role="img"
              aria-label={`Pace 达成热力图：${summary}。`}
              style={{
                gridTemplateColumns: `repeat(${weeks.length}, var(--heat-cell))`,
                gridTemplateRows: 'repeat(7, var(--heat-cell))',
                gridAutoFlow: 'column',
                gap: 'var(--heat-gap)',
              }}
            >
              {weeks.flatMap(week =>
                week.map(cell => {
                  const cellClass = !cell.inRange
                    ? 'bg-transparent'
                    : cell.stat?.status === 'SUCCESS'
                      ? dense
                        ? 'bg-mint'
                        : 'bg-mint-soft text-mint-strong ring-1 ring-inset ring-mint/30'
                      : cell.stat?.status === 'WARNING'
                        ? dense
                          ? 'bg-sun'
                          : 'bg-sun-soft text-sun-strong ring-1 ring-inset ring-sun/30'
                        : dense
                          ? 'bg-muted'
                          : 'bg-muted text-muted-foreground';

                  const title = cell.inRange
                    ? cell.stat
                      ? `${cell.key} · ${statusLabel(cell.stat)} · 完成 ${cell.stat.completedTasks}/${cell.stat.totalTasks} 个任务`
                      : `${cell.key} · 无记录`
                    : undefined;

                  return (
                    <span
                      key={cell.key}
                      title={title}
                      aria-hidden="true"
                      className={cn(
                        'flex items-center justify-center font-semibold tabular-nums transition-transform',
                        dense ? 'rounded-[3px] text-[10px]' : 'rounded-md text-[11px]',
                        cellClass,
                        cell.inRange && cell.stat && 'hover:scale-110'
                      )}
                      style={{ width: 'var(--heat-cell)', height: 'var(--heat-cell)' }}
                    >
                      {!dense && cell.inRange ? parseDateKey(cell.key).getDate() : null}
                    </span>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>

        {!dense && (
          <dl className="grid shrink-0 grid-cols-3 gap-2 sm:gap-3 lg:w-[260px] lg:grid-cols-1">
            <div className="rounded-xl border border-mint/20 bg-mint-soft/70 p-3 lg:flex lg:items-center lg:justify-between">
              <dt className="text-[11px] font-semibold text-mint-strong">节奏达标</dt>
              <dd className="mt-0.5 font-display text-xl font-extrabold tabular-nums text-foreground lg:mt-0">
                {successDays}<span className="ml-0.5 text-xs font-medium text-muted-foreground">天</span>
              </dd>
            </div>
            <div className="rounded-xl border border-sun/25 bg-sun-soft/70 p-3 lg:flex lg:items-center lg:justify-between">
              <dt className="text-[11px] font-semibold text-sun-strong">需要留意</dt>
              <dd className="mt-0.5 font-display text-xl font-extrabold tabular-nums text-foreground lg:mt-0">
                {warningDays}<span className="ml-0.5 text-xs font-medium text-muted-foreground">天</span>
              </dd>
            </div>
            <div className="rounded-xl border border-border/70 bg-muted/50 p-3 lg:flex lg:items-center lg:justify-between">
              <dt className="text-[11px] font-semibold text-muted-foreground">完成任务</dt>
              <dd className="mt-0.5 font-display text-xl font-extrabold tabular-nums text-foreground lg:mt-0">
                {completedTasks}<span className="ml-0.5 text-xs font-medium text-muted-foreground">个</span>
              </dd>
            </div>
          </dl>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-3 rounded-[3px] bg-muted ring-1 ring-inset ring-border/60" aria-hidden="true" />
          无记录
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className={cn('rounded-[3px]', dense ? 'size-3 bg-mint' : 'size-3 bg-mint-soft ring-1 ring-inset ring-mint/40')} aria-hidden="true" />
          节奏达标
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className={cn('rounded-[3px]', dense ? 'size-3 bg-sun' : 'size-3 bg-sun-soft ring-1 ring-inset ring-sun/40')} aria-hidden="true" />
          需要留意
        </span>
        {dense && (
          <span className="ml-auto tabular-nums text-muted-foreground/90">
            共完成 <b className="font-bold text-foreground">{completedTasks}</b> 个任务
          </span>
        )}
      </div>
    </div>
  );
}

function InsightsSkeleton() {
  return (
    <div className="space-y-6 pb-24 md:space-y-8" aria-busy="true" aria-label="正在加载洞察数据">
      <span className="sr-only">深入思考与数据聚合中...</span>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3.5">
          <Skeleton className="size-12 shrink-0 rounded-2xl" />
          <div className="space-y-2">
            <Skeleton className="h-7 w-36" />
            <Skeleton className="h-4 w-64 max-w-full" />
          </div>
        </div>
        <Skeleton className="h-12 w-full rounded-full sm:w-80" />
      </div>
      <div className="grid gap-3 sm:grid-cols-3 sm:gap-4">
        <Skeleton className="h-[104px] rounded-[20px]" />
        <Skeleton className="h-[104px] rounded-[20px]" />
        <Skeleton className="h-[104px] rounded-[20px]" />
      </div>
      <Skeleton className="h-[220px] rounded-[22px]" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-[300px] rounded-[22px]" />
        <Skeleton className="h-[300px] rounded-[22px]" />
      </div>
      <Skeleton className="h-[200px] rounded-[22px]" />
    </div>
  );
}

export default function InsightsPage() {
  const {space}=useAuth();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [anchors, setAnchors] = useState<DailyAnchor[]>([]);
  const [tagStats, setTagStats] = useState<TagStat[]>([]);
  const [dayStats, setDayStats] = useState<DayStat[]>([]);
  const [logs, setLogs] = useState<ExecutionLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [dbError, setDbError] = useState(false);
  const [dateRange, setDateRange] = useState<DateRange>('today');
  const [sortBy, setSortBy] = useState<SortBy>('default');
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  useEffect(() => {
    const loadData = async () => {
      setLoading(true);
      try {
        await ensureDbReady();
        const now = new Date();
        const start = new Date();
        let endStr = localDay(now);
        if (dateRange === 'today') {
           // start relies on today
        } else if (dateRange === 'yesterday') {
           start.setDate(now.getDate() - 1);
           endStr = localDay(start);
        } else if (dateRange === 'week') {
           start.setDate(now.getDate() - 6);
        } else if (dateRange === 'month') {
           start.setDate(now.getDate() - 29);
        } else if (dateRange === 'year') {
           start.setDate(now.getDate() - 364);
        }

        const startStr = localDay(start);

        const timeoutPromise = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('数据读取超时')), 12000));
        const [t, a, ts, ds] = await Promise.race([
          Promise.all([
            StatsService.getTasksInRange(startStr, endStr),
            StatsService.getAnchorsInRange(startStr, endStr),
            StatsService.getTagStats(startStr, endStr),
            StatsService.getDailyStats(startStr, endStr)
          ]),
          timeoutPromise
        ]) as [Task[], DailyAnchor[], TagStat[], DayStat[]];
        
        setTasks(t);
        setAnchors(a);
        setTagStats(ts);
        setDayStats(ds);

        if (dateRange === 'today' || dateRange === 'yesterday') {
           const logTasks = (t as Task[]).filter(task => !!task.id);
           const taskIds = logTasks.map(task => task.id as number);
           const fetchedLogs = await ExecutionLogService.getByTaskIds(taskIds);
           setLogs(fetchedLogs);
        } else {
           setLogs([]);
        }

      } catch (error: unknown) {
        console.error('Failed to load insights data', error);
        setDbError(true);
      } finally {
        setLoading(false);
      }
    };
    loadData();
  }, [dateRange, refreshTrigger]);

  useStudyUpdates(()=>setRefreshTrigger(v=>v+1));
  if (dbError) {
    return <DbErrorScreen />;
  }

  if (loading) {
    return <InsightsSkeleton />;
  }

  const allCompletedTasks = completedInRange(tasks);
  const validCompletedTasks = allCompletedTasks.filter(t => !t.is_school_done);
  const expiredTasks = tasks.filter(t => t.status === TaskStatus.EXPIRED);
  const totalCompleted = allCompletedTasks.length; // 任务数依然统计全部完成的
  
  const estimatedTasks = validCompletedTasks.filter(t => t.est_time > 0);
  const totalEstTime = estimatedTasks.reduce((sum, t) => sum + t.est_time, 0);
  // 偏差比较必须完全对齐：只取既有预估时间、又不是校内默认完成的任务
  const totalActTimeForDeviation = estimatedTasks.reduce((sum, t) => sum + t.act_time, 0);
  const totalActTimeOverall = validCompletedTasks.reduce((sum, t) => sum + t.act_time, 0);
  
  let overallDeviation = 0;
  if (totalEstTime > 0) {
    overallDeviation = Math.round((totalActTimeForDeviation / totalEstTime) * 100);
  }

  const isOverallGood = overallDeviation > 0 && overallDeviation <= 120; // 0-120% is acceptable
  const ratioHint = totalEstTime === 0
    ? '本阶段还没有带预估时间的完成任务'
    : overallDeviation === 0
      ? '已完成任务还没有实际计时'
      : isOverallGood
        ? '实际用时在预估的 120% 以内，节奏稳定'
        : '实际用时超出预估较多，可以适当放宽估时';

  // Recharts Bar Chart Data (Sorted by duration descending)
  const barData = tagStats
    .filter(t => t.totalTime > 0)
    .sort((a, b) => b.totalTime - a.totalTime)
    .map(t => ({
      name: t.tag,
      value: t.totalTime
    }));

  const barSummary = barData.length > 0
    ? `标签投入时长排行：${barData.slice(0, 5).map(item => `${item.name} ${formatDuration(item.value)}`).join('，')}`
    : '暂无标签数据';

  // Recharts Line Chart Data (Anchors)
  const formatHour = (iso?: string) => {
    if (!iso) return null;
    const d = new Date(iso);
    return d.getHours() + d.getMinutes() / 60;
  };
  
  const anchorChartData = dayStats.map(ds => {
    const a = anchors.find(x => x.date === ds.date);
    return {
      date: ds.date.slice(5), // MM-DD
      start: a?.start_anchor ? formatHour(a.start_anchor) : null,
      end: a?.end_anchor ? formatHour(a.end_anchor) : null,
    };
  });

  const anchorValues = anchorChartData
    .flatMap(item => [item.start, item.end])
    .filter((v): v is number => typeof v === 'number');
  const anchorYMin = anchorValues.length > 0 ? Math.max(0, Math.floor(Math.min(...anchorValues)) - 1) : 6;
  const anchorYMax = anchorValues.length > 0 ? Math.min(24, Math.ceil(Math.max(...anchorValues)) + 1) : 24;
  const hasAnchorData = anchorValues.length > 0;

  const anchorSummary = (() => {
    const rows = anchorChartData.filter(item => item.start !== null || item.end !== null);
    if (rows.length === 0) return '暂无起止时间数据';
    const latest = rows[rows.length - 1];
    const fmt = (value: number | null) => {
      if (value === null) return '未记录';
      const h = Math.floor(value);
      const m = Math.round((value - h) * 60);
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    };
    return `起止时间趋势图，共 ${rows.length} 天有记录。最近一天开始 ${fmt(latest.start)}，结束 ${fmt(latest.end)}。`;
  })();

  // Timeline Data Computation
  const isSingleDay = dateRange === 'today' || dateRange === 'yesterday';

  // 效率偏差聚类只展示有预估数据的标签
  const efficiencyStats = tagStats.filter(stat => stat.efficiency > 0);

  // 已完成任务偏差列表
  const sortedList = [...validCompletedTasks];
  if (sortBy === 'actualTime') {
    sortedList.sort((a, b) => b.act_time - a.act_time);
  } else if (sortBy === 'deviation') {
    sortedList.sort((a, b) => {
      const devA = (a.est_time > 0) ? Math.abs(a.act_time - a.est_time) : -1;
      const devB = (b.est_time > 0) ? Math.abs(b.act_time - b.est_time) : -1;
      return devB - devA;
    });
  }

  return (
    <div className="space-y-6 pb-24 md:space-y-8">
      <PageHeader
        icon={PieChart}
        tone="sun"
        eyebrow="Insights"
        title={space?.selected?space.selected.name+'的学习洞察':'学习洞察'}
        subtitle={space?'查看孩子的实际用时、任务完成情况和每一天的学习节奏。':'看看自己在哪里花了时间，下次安排得更从容。'}
        actions={
          <Tabs value={dateRange} onValueChange={(value) => setDateRange(value as DateRange)}>
            <TabsList
              aria-label="选择统计时间范围"
              className="h-12 max-w-full justify-start overflow-x-auto p-1.5 sm:justify-center"
            >
              {RANGE_TABS.map(option => (
                <TabsTrigger key={option.value} value={option.value} className="h-full px-3 text-xs sm:text-sm">
                  {option.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        }
      />

      <section className="grid grid-cols-3 gap-3 rounded-3xl bg-card py-5 px-3 shadow-soft ring-1 ring-border/60" aria-label="学习节奏">
        {[[tasks.reduce((n,t)=>n+(t.study?.pomodoros??0),0),'完成番茄轮次'],
          [tasks.filter(t=>t.template_id&&!t.study?.period&&t.status===TaskStatus.COMPLETED).length+' / '+tasks.filter(t=>t.template_id&&!t.study?.period&&t.status!==TaskStatus.DRAFT).length,'习惯打卡'],
          [tasks.filter(t=>t.status===TaskStatus.PAUSED).length,'暂停中任务']].map(([count,label])=><div key={label} className="text-center">
          <strong className="block text-xl text-primary-strong">{count}</strong>
          <span className="text-xs text-muted-foreground">{label}</span>
        </div>)}
      </section>
      <FlexReport range={dateRange} />
      {/* 阶段总览 */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
        <StatCard
          icon={ListChecks}
          tone="sun"
          label="此阶段已完成"
          value={<>{totalCompleted}<span className="ml-1 text-sm font-semibold text-muted-foreground">个</span></>}
          hint={`其中 ${validCompletedTasks.length} 个计入专注偏差分析`}
        />
        <StatCard
          icon={Clock}
          tone="sky"
          label="专注时长 / 预估"
          value={
            <span>
              {formatDuration(totalActTimeOverall)}
              <span className="ml-1.5 text-sm font-semibold text-muted-foreground">
                / {formatDuration(totalEstTime)}
              </span>
            </span>
          }
          hint="已完成任务的实际投入与预估对比"
        />
        <StatCard
          icon={isOverallGood ? Target : Zap}
          tone={totalEstTime > 0 && isOverallGood ? 'mint' : 'sun'}
          label="总体耗时比 (实际 / 预估)"
          value={totalEstTime > 0 ? `${overallDeviation}%` : '—'}
          hint={ratioHint}
        />
      </div>

      {/* 达成热力图：仅在 30 天 / 1 年视图显示 */}
      {(dateRange === 'month' || dateRange === 'year') && (
        <Card>
          <CardHeading
            icon={CalendarDays}
            iconClass="bg-sun-soft text-sun-strong"
            title="Pace 达成热力图"
            description={dateRange === 'year' ? '过去一年每天的节奏状态，越亮代表节奏越稳定。' : '过去 30 天每天的节奏状态，颜色越亮代表节奏越稳定。'}
            action={
              <Badge variant="sun" size="sm" className="hidden sm:inline-flex">
                {dateRange === 'year' ? '近 1 年' : '近 30 天'}
              </Badge>
            }
          />
          <CardContent>
            <ActivityHeatmap stats={dayStats} />
          </CardContent>
        </Card>
      )}

      {/* 当日时间轴：单日视图始终渲染，无记录时给出补录入口 */}
      {isSingleDay && (
        <DailyTimeline 
          logs={logs} 
          tasks={tasks} 
          tagStats={tagStats} 
          onDataChanged={() => setRefreshTrigger(v => v + 1)} 
        />
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* 标签时长排行 */}
        <Card className="min-w-0">
          <CardHeading
            icon={BarChart3}
            iconClass="bg-grape-soft text-grape-strong"
            title="标签投入时长排行"
            description="按累计专注时长排序，看看时间流向了哪里。"
          />
          <CardContent className="pb-4">
            {barData.length > 0 ? (
              <div className="h-[250px] w-full min-w-0" role="img" aria-label={barSummary}>
                <ResponsiveContainer width="100%" height="100%">
                  <RBarChart data={barData} layout="vertical" margin={{ top: 4, right: 16, left: 0, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="4 4" horizontal={true} vertical={false} stroke="var(--color-border)" />
                    <XAxis type="number" hide />
                    <YAxis
                      type="category"
                      dataKey="name"
                      axisLine={false}
                      tickLine={false}
                      tick={{ ...AXIS_TICK, fontSize: 12, fontWeight: 500 }}
                      width={72}
                    />
                    <RechartsTooltip
                      cursor={{ fill: 'var(--color-muted)', opacity: 0.6 }}
                      contentStyle={TOOLTIP_STYLE}
                      labelStyle={TOOLTIP_LABEL_STYLE}
                      itemStyle={TOOLTIP_ITEM_STYLE}
                      formatter={(value?: TooltipValueType) => [formatDuration(Number(value)), '投入时长'] as [string, string]}
                    />
                    <Bar dataKey="value" radius={[0, 6, 6, 0]} barSize={24} isAnimationActive={false}>
                      {barData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                      ))}
                    </Bar>
                  </RBarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <EmptyState
                icon={Tags}
                tone="grape"
                compact
                title="暂无标签数据"
                description="给任务打上标签后，这里会显示各标签的投入时长排行，帮你发现时间流向。"
              />
            )}
          </CardContent>
        </Card>

        {/* 能量锚点趋势 */}
        <Card className="min-w-0">
          <CardHeading
            icon={Activity}
            iconClass="bg-sky-soft text-sky-strong"
            title="起止时间趋势"
            description="每天开始与结束专注的时间点，用来观察作息是否稳定。"
          />
          <CardContent className="pb-4">
            {hasAnchorData ? (
              <>
                <div className="h-[250px] w-full min-w-0" role="img" aria-label={anchorSummary}>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={anchorChartData} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="4 4" vertical={false} stroke="var(--color-border)" />
                      <XAxis
                        dataKey="date"
                        tick={{ ...AXIS_TICK, fontSize: 10 }}
                        axisLine={false}
                        tickLine={false}
                        interval="preserveStartEnd"
                        minTickGap={24}
                      />
                      <YAxis
                        domain={[anchorYMin, anchorYMax]}
                        tick={{ ...AXIS_TICK, fontSize: 10 }}
                        axisLine={false}
                        tickLine={false}
                        width={46}
                        tickCount={5}
                        tickFormatter={(value: number) => {
                          const h = Math.floor(value);
                          const m = Math.round((value - h) * 60);
                          return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
                        }}
                      />
                      <RechartsTooltip
                        contentStyle={TOOLTIP_STYLE}
                        labelStyle={TOOLTIP_LABEL_STYLE}
                        itemStyle={TOOLTIP_ITEM_STYLE}
                        formatter={(value?: TooltipValueType) => {
                          if (value === null || value === undefined) return '未记录';
                          const numValue = Number(value);
                          const h = Math.floor(numValue);
                          const m = Math.round((numValue - h) * 60);
                          return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
                        }}
                      />
                      <Line
                        type="monotone"
                        dataKey="start"
                        name="开始时间"
                        stroke="var(--color-chart-3)"
                        strokeWidth={3}
                        isAnimationActive={false}
                        dot={{ r: 3, strokeWidth: 0, fill: 'var(--color-chart-3)' }}
                        activeDot={{ r: 5 }}
                        connectNulls
                      />
                      <Line
                        type="monotone"
                        dataKey="end"
                        name="结束时间"
                        stroke="var(--color-chart-2)"
                        strokeWidth={3}
                        isAnimationActive={false}
                        dot={{ r: 3, strokeWidth: 0, fill: 'var(--color-chart-2)' }}
                        activeDot={{ r: 5 }}
                        connectNulls
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
                <div className="mt-2 flex items-center gap-4 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-1 w-4 rounded-full bg-sun" aria-hidden="true" />
                    开始时间
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-1 w-4 rounded-full bg-mint" aria-hidden="true" />
                    结束时间
                  </span>
                </div>
              </>
            ) : (
              <EmptyState
                icon={Activity}
                tone="sky"
                compact
                title="暂无起止时间数据"
                description="每天开始和结束专注时 Pace 会自动记录锚点，之后就能看到作息趋势。"
              />
            )}
          </CardContent>
        </Card>
      </div>

      {/* 标签深度洞察 */}
      {tagStats.length > 0 && (
        <Card>
          <CardHeading
            icon={Tags}
            iconClass="bg-sun-soft text-sun-strong"
            title="效率偏差聚类"
            description="各标签任务的专注耗时，通常比预估快还是慢？"
          />
          <CardContent className="p-0">
            {efficiencyStats.length === 0 ? (
              <div className="px-5 pb-5">
                <EmptyState
                  icon={Tags}
                  tone="sun"
                  compact
                  title="暂无效率偏差数据"
                  description="需要带预估时间且已完成的标签任务，才能计算出效率偏差。"
                />
              </div>
            ) : (
              <div className="divide-y divide-border/70">
                {efficiencyStats.map((stat) => {
                  const isUnderEstimated = stat.efficiency > 1; // Used more time
                  const deviationPercent = Math.abs(Math.round((stat.efficiency - 1) * 100));

                  return (
                    <div key={stat.tag} className="p-4 transition-colors hover:bg-muted/40 sm:p-5">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <span className="font-display text-base font-bold text-foreground">#{stat.tag}</span>
                        <Badge variant="sun" size="sm">
                          总投入 {formatDuration(stat.totalTime)}
                        </Badge>
                      </div>

                      <div
                        className={cn(
                          'flex gap-2 rounded-xl border p-3 text-sm leading-relaxed',
                          isUnderEstimated
                            ? 'border-sun/25 bg-sun-soft text-sun-strong'
                            : 'border-mint/20 bg-mint-soft text-mint-strong'
                        )}
                      >
                        {isUnderEstimated ? (
                          <Lightbulb className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                        ) : (
                          <Sparkles className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                        )}
                        <p>
                          {isUnderEstimated
                            ? `专注 ${stat.tag} 类任务时，你通常会比预估多花 ${deviationPercent}% 的时间。下次不妨把预估时间放宽一些！`
                            : `专注 ${stat.tag} 类任务时，你通常会比预估提早 ${deviationPercent}% 完成。节奏把握得很好！`}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* 自动过期任务列表 */}
      {expiredTasks.length > 0 && (
        <Card className="border-sun/20">
          <CardHeading
            icon={AlertCircle}
            iconClass="bg-sun-soft text-sun-strong"
            title={`逾期未清任务 (${expiredTasks.length})`}
            description="以下任务未能及时完成并自动过期。可以考虑拆解它们，或减轻单日负荷。"
          />
          <CardContent className="p-0">
            <div className="max-h-72 divide-y divide-border/70 overflow-y-auto">
              {expiredTasks.map(task => (
                <div key={task.id} className="p-4 transition-colors hover:bg-sun-soft/40 sm:p-5">
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <span className="min-w-0 truncate font-medium text-muted-foreground line-through">{task.title}</span>
                    <Badge variant="destructive" size="sm" className="shrink-0">已过期</Badge>
                  </div>
                  {task.tags.length > 0 && (
                    <div className="mb-2 flex flex-wrap gap-1.5">
                      {task.tags.map(tag => (
                        <Badge key={tag} variant="neutral" size="sm">#{tag}</Badge>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-muted-foreground">
                    <span className="tabular-nums">所属日期 {task.date}</span>
                    <span aria-hidden="true" className="text-border">·</span>
                    <span>预估 {formatDuration(task.est_time)}</span>
                    <span aria-hidden="true" className="text-border">·</span>
                    <span>已投入 {formatDuration(task.act_time)}</span>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* 任务流列表分析 */}
      <Card>
        <CardHeading
          icon={CheckCircle2}
          iconClass="bg-mint-soft text-mint-strong"
          title="已完成任务偏差详情"
          description="对比每个任务的预估时间与实际时间的差距。"
          action={
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`排序方式：${SORT_OPTIONS.find(option => option.value === sortBy)?.label ?? '默认排列'}`}
                    className="h-11 gap-1.5 px-3 sm:h-9"
                  />
                }
              >
                <ArrowDownWideNarrow className="size-4" aria-hidden="true" />
                <span className="hidden sm:inline">
                  {SORT_OPTIONS.find(option => option.value === sortBy)?.label ?? '默认排列'}
                </span>
                <ChevronDown className="size-3.5" aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuLabel>排序方式</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {SORT_OPTIONS.map(option => (
                  <DropdownMenuItem
                    key={option.value}
                    onClick={() => setSortBy(option.value)}
                    className={cn(sortBy === option.value && 'bg-primary-soft text-primary-strong')}
                  >
                    {sortBy === option.value ? (
                      <CheckCircle2 aria-hidden="true" />
                    ) : (
                      <span className="size-4" aria-hidden="true" />
                    )}
                    {option.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          }
        />
        <CardContent className="p-0">
          {validCompletedTasks.length === 0 ? (
            <div className="px-5 pb-5">
              <EmptyState
                icon={CheckCircle2}
                tone="mint"
                compact
                title="该时段还没有完成的任务"
                description="完成一个任务并记录专注时长后，这里会显示预估与实际的偏差对比。"
              />
            </div>
          ) : (
            <ul className="max-h-96 divide-y divide-border/70 overflow-y-auto" aria-label="已完成任务偏差详情">
              {sortedList.map(task => {
                const ratio = calculateDeviationRatio(task);
                const isNA = ratio === -1;
                const isGood = isNA ? true : ratio <= 1.0;
                const ratioPercent = isNA ? 0 : Math.round(ratio * 100);

                let maxTime = Math.max(task.act_time, task.est_time);
                if (maxTime === 0) maxTime = 1;

                const actPercent = isNA ? 100 : (task.act_time / maxTime) * 100;
                const estPercent = isNA ? 100 : (task.est_time / maxTime) * 100;
                const isOverEstimate = !isNA && task.act_time > task.est_time;

                return (
                  <li key={task.id} className="p-4 transition-colors hover:bg-muted/40 sm:p-5">
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <span className="min-w-0 truncate font-medium text-foreground">{task.title}</span>
                      {isNA ? (
                        <Badge variant="neutral" size="sm" className="shrink-0">校内完成</Badge>
                      ) : (
                        <Badge variant={isGood ? 'mint' : 'destructive'} size="sm" className="shrink-0">
                          {ratioPercent}% 用时
                        </Badge>
                      )}
                    </div>

                    <div
                      className="relative h-2.5 w-full overflow-hidden rounded-full bg-muted"
                      role="img"
                      aria-label={isNA ? '校内完成，无预估时间' : `实际用时为预估的 ${ratioPercent}%`}
                    >
                      <div
                        className={cn(
                          'h-full rounded-full transition-[width] duration-500',
                          isNA ? 'bg-muted-foreground/30' : isGood ? 'bg-mint' : 'bg-destructive'
                        )}
                        style={{ width: `${Math.max(0, Math.min(100, actPercent))}%` }}
                      />
                      {isOverEstimate && (
                        <div
                          className="absolute inset-y-0 hidden w-0 border-l-2 border-dashed border-destructive/60 md:block"
                          style={{ left: `${Math.min(100, estPercent)}%` }}
                          title={`预估完成线：${formatDuration(task.est_time)}`}
                        />
                      )}
                    </div>

                    <div className="mt-2 flex justify-between gap-3 text-xs font-medium text-muted-foreground">
                      <span>实际 {formatDuration(task.act_time)}</span>
                      {isNA ? <span aria-hidden="true">—</span> : <span>预估 {formatDuration(task.est_time)}</span>}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}