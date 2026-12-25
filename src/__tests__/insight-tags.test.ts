import { afterEach, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { TaskStatus, type Task } from '@/lib/types';
import {
  insightMinutes,
  insightTags,
  rankTags,
  shortTitle,
  tagColors,
  tagStatsFor,
  untagged,
  withRunningMinutes,
} from '@/lib/insight-tags';
import { StatsService } from '@/services/stats-service';

const task = (id: number, changes: Partial<Task> = {}): Task => ({
  id,
  title: '听说训练',
  date: '2026-12-25',
  tags: ['英语课内'],
  act_time: 12.542,
  est_time: 25,
  status: TaskStatus.COMPLETED,
  is_school_done: false,
  created_at: '2026-12-25T11:00:00Z',
  updated_at: '2026-12-25T11:00:00Z',
  ...changes,
});
afterEach(async () => {
  await db.tasks.clear();
});

it('两个校内记录各 25 分钟，打开开关才加入英语排行，不改变专注偏差', async () => {
  const school = { is_school_done: true, est_time: 0, act_time: 25 };
  await db.tasks.bulkPut([
    task(1),
    task(2, school),
    task(3, school),
    task(4, { tags: ['数学课内'], act_time: 37.146 }),
    task(5, { date: '2026-12-24', act_time: 99 }),
  ]);
  const stats = await StatsService.getTagStats('2026-12-25', '2026-12-25');
  expect(rankTags(stats).map((t) => t.tag)).toEqual(['数学课内', '英语课内']);
  expect(rankTags(stats)[1].minutes).toBeCloseTo(12.542);
  expect(rankTags(stats, true)[0].minutes).toBeCloseTo(62.542);
  expect(rankTags(stats, true)[0].efficiency).toBeCloseTo(12.542 / 25);
  expect(stats[1].totalTime).toBeCloseTo(12.542);
});

it('仅校内用时默认不显示，空白校内时间不补估时，等待签字时不计入在家用时', () => {
  const school = task(1, { is_school_done: true, status: TaskStatus.PENDING, act_time: 8 });
  const stats = tagStatsFor([school, task(2, { is_school_done: true, act_time: 0 })]);
  expect(rankTags(stats)).toHaveLength(0);
  expect(rankTags(stats, true)).toMatchObject([{ minutes: 8, totalTime: 0, efficiency: 0 }]);
});

it('时间轴和排行展示相同精度，进行中的片段只加一次，不改写已存的时间', () => {
  const tasks = [
    task(1, { status: TaskStatus.RUNNING, act_time: 5 }),
    task(2, { status: TaskStatus.PAUSED, act_time: 4 }),
  ];
  const startTime = '2026-12-25T11:00:00Z';
  const logs = [
    { taskId: 1, startTime: '2026-12-25T10:55:00Z', endTime: startTime },
    { taskId: 1, startTime },
    { taskId: 2, startTime },
  ];
  const now = Date.parse(startTime) + 452510;
  const display = withRunningMinutes(tasks, logs, now);
  expect(insightMinutes(display[0].act_time)).toBe('12.54 分钟');
  expect(insightMinutes(tagStatsFor(display)[0].totalTime)).toBe('16.54 分钟');
  expect(withRunningMinutes(tasks, logs, now)).toEqual(display);
  expect(tasks[0].act_time).toBe(5);
});

it('改期保留历史用时，跨日期续做时排行只算一次，校内重开的旧记录不重算', () => {
  const first = task(1, { date: '2026-12-24', act_time: 7, status: TaskStatus.DEFERRED });
  const second = task(2, {
    act_time: 5,
    est_time: 18,
    study: { continuation: { previousId: 1, priorMinutes: 7, originalEstimate: 25 } },
  });
  const stats = tagStatsFor([
    first,
    second,
    task(3, { is_school_done: true, status: TaskStatus.DEFERRED, act_time: 22 }),
  ]);
  expect(stats).toMatchObject([{ totalTime: 12, schoolTime: 0, efficiency: 12 / 25 }]);
  expect(tagStatsFor([first])[0].totalTime).toBe(7);
  expect(tagStatsFor([second])[0].totalTime).toBe(5);
});

it('空标签显示未分类，常见生活事项只在没有明确标签时归类', () => {
  const meal = task(1, { tags: [], title: '晚饭' });
  expect(insightTags(meal)).toEqual(['日常生活']);
  expect(insightTags({ ...meal, title: '晚上洗澡' })).toEqual(['日常生活']);
  expect(insightTags({ ...meal, title: '作文：晚饭' })).toEqual([untagged]);
  expect(insightTags({ ...meal, tags: ['家庭'] })).toEqual(['家庭']);
  expect(meal.tags).toEqual([]);
});

it('同名标签去重，多标签投入分别统计，草稿不混入', () => {
  const rows = tagStatsFor([
    task(1, { act_time: 12, tags: ['A', 'A', ' B ', '', '__proto__'] }),
    task(2, { status: TaskStatus.DRAFT }),
  ]);
  expect(rows.map((t) => t.tag)).toEqual(['A', 'B', '__proto__']);
  expect(rows.map((t) => t.totalTime)).toEqual([12, 12, 12]);
});

it('颜色不随排名、日期和校内开关变化，常用标签在两种主题下均有独立颜色', () => {
  const tags = [untagged, '英语', '英语课内', '英语课外', '数学课内', '语文课内', '日常生活', '自定义标签'];
  for (const mode of [0, 1]) {
    const colors = tags.map((tag) => tagColors(tag)[mode]);
    expect(new Set(colors).size).toBe(tags.length);
    expect([...tags].reverse().map((tag) => tagColors(tag)[mode])).toEqual([...colors].reverse());
  }
  expect(shortTitle('ETS 15分钟')).toBe('ETS');
  expect(shortTitle('晚上洗澡')).toBe('洗澡');
  expect(shortTitle('复习古诗词')).toBe('复习');
});
