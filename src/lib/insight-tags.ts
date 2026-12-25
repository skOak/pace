import { TaskStatus, type ExecutionLog, type Task } from './types';
import { completedInRange } from './flex';

export const untagged = '未分类';

export function insightMinutes(n: number) {
  return (n > 0 && n < 0.005 ? '不足 0.01' : Number(n.toFixed(2))) + ' 分钟';
}

// act_time already includes closed logs. Add only the current open interval
// to a display copy so refreshing the report cannot accumulate it twice.
export function withRunningMinutes(tasks: Task[], logs: ExecutionLog[], nowMs: number) {
  const open = logs.filter((log) => !log.endTime);
  if (!open.length) return tasks;
  return tasks.map((task) => {
    if (task.status !== TaskStatus.RUNNING || task.is_school_done) return task;
    const log = open.find((l) => l.taskId === task.id);
    if (!log) return task;
    const elapsed = nowMs - Date.parse(log.startTime);
    return elapsed > 0 ? { ...task, act_time: task.act_time + elapsed / 60000 } : task;
  });
}

// Classification is display-only. Never replace an explicit tag or rewrite history.
export function insightTags(task: Pick<Task, 'title' | 'tags'>) {
  const tags = [...new Set(task.tags.map((t) => t.trim()).filter(Boolean))];
  if (tags.length) return tags;
  return [
    /^(?:吃)?(?:早饭|早餐|午饭|午餐|晚餐|晚饭)$|^(?:早上|晚上|睡前)?(?:洗澡|洗漱|洗刷)$/.test(
      task.title.trim(),
    )
      ? '日常生活'
      : untagged,
  ];
}

export interface TagStat {
  tag: string;
  efficiency: number;
  totalTime: number; // Home time, independent of the school's display switch.
  schoolTime: number;
}

export function tagStatsFor(tasks: Task[]): TagStat[] {
  // Only efficiency uses folded completions. Time stays on its actual day,
  // including paused and deferred work that has not been completed yet.
  const completed = new Map(completedInRange(tasks).map((t) => [t.id, t]));
  const stats = new Map<
    string,
    { totalTime: number; schoolTime: number; estimated: number; actual: number }
  >();
  for (const task of tasks) {
    if (task.status === TaskStatus.DRAFT || (task.is_school_done && task.status === TaskStatus.DEFERRED))
      continue;
    for (const tag of insightTags(task)) {
      const stat = stats.get(tag) ?? { totalTime: 0, schoolTime: 0, estimated: 0, actual: 0 };
      stats.set(tag, stat);
      if (task.is_school_done) {
        stat.schoolTime += task.act_time;
        continue;
      }
      stat.totalTime += task.act_time;
      const done = completed.get(task.id);
      if (done && done.est_time > 0) {
        stat.estimated += done.est_time;
        stat.actual += done.act_time;
      }
    }
  }
  return Array.from(stats, ([tag, s]) => ({
    tag,
    totalTime: s.totalTime,
    schoolTime: s.schoolTime,
    efficiency: s.estimated ? s.actual / s.estimated : 0,
  })).sort((a, b) => b.totalTime - a.totalTime);
}

export function rankTags(stats: TagStat[], includeSchool = false) {
  return stats
    .map((s) => ({ ...s, minutes: s.totalTime + (includeSchool ? s.schoolTime : 0) }))
    .filter((s) => s.minutes > 0)
    .sort((a, b) => b.minutes - a.minutes || a.tag.localeCompare(b.tag, 'zh-CN'));
}

// Keep subject identity independent of ranking, visible range and insertion order.
const colors = new Map<string, [string, string]>([
  [untagged, ['#647184', '#b9c2d2']],
  ['数学课内', ['#087e6b', '#53d7b6']],
  ['英语课内', ['#4656da', '#95a6ff']],
  ['语文课内', ['#8d45b5', '#d9a0ff']],
  ['英语课外', ['#ab6005', '#ffc15c']],
  ['数学课外', ['#557424', '#b2d975']],
  ['语文课外', ['#ab3674', '#f798ce']],
  ['英语', ['#bd4656', '#ff9696']],
  ['语文', ['#934d71', '#efacd1']],
  ['数学', ['#317242', '#92d49b']],
  ['日常生活', ['#95603c', '#e6b282']],
]);
export function tagColors(tag: string) {
  const known = colors.get(tag);
  if (known) return known;
  // Hash the full name, including a common subject prefix, for custom tags.
  let hash = 0;
  for (const char of tag) hash = (Math.imul(hash, 31) + char.codePointAt(0)!) | 0;
  const hue = Math.abs(Math.imul(hash, 137)) % 360;
  return ['hsl(' + hue + ' 56% 35%)', 'hsl(' + hue + ' 68% 75%)'];
}

export function shortTitle(title: string) {
  const name = title.trim();
  if (/^(早上|晚上|睡前)?洗澡$/.test(name)) return '洗澡';
  return name.match(/^[A-Za-z]{2,4}/)?.[0] ?? Array.from(name).slice(0, 2).join('');
}
