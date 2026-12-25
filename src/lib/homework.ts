import { TaskStatus, type CreateTaskInput, type Task } from './types';

export interface Homework {
  title: string;
  tags: string[];
  minutes: number;
  school: boolean;
  sign: boolean;
  suggested?: boolean;
  // Only used while reviewing. Keep the estimate separate from time spent at school.
  alternateMinutes?: number;
}

const subjects: Record<string, string> = { 语: '语文', 英: '英语', 外: '英语', 数: '数学' };
const subject =
  /^(语文?|数学?|英语?|外语?|物理|化学|历史|地理|生物|道法|科学|体育|政治)(?:作业)?(?:[：:]\s*(.*))?$/;
const mark = /(?:\[?[✓√✅☑✔]\uFE0F?\]?|\[?校内完成\]?|\[x\]|(?:^|\s)\[?v\]?(?=\s|$))/gi;
const bullet = /^(?:[-*+•●◦☐□]|\[ \]|\d+[.、．)）])\s*/;
const normalized = (s: string) => s.replace(/\s/g, '').replace(/[0-9０-９]+/g, '#');

export function estimate(title: string, history: Task[]) {
  const matches = history
    .filter(
      (t) =>
        t.status === TaskStatus.COMPLETED &&
        !t.is_school_done &&
        t.act_time > 0 &&
        !t.is_adjusted &&
        normalized(t.title) === normalized(title),
    )
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 5);
  if (matches.length >= 2) {
    return {
      minutes: Math.max(
        1,
        Math.min(480, Math.ceil(matches.reduce((n, t) => n + t.act_time, 0) / matches.length)),
      ),
      suggested: true,
    };
  }
  return {
    minutes: /整理|收拾|签字/.test(title)
      ? 5
      : /朗读|跟读|口算|预习/.test(title)
        ? 10
        : /作文/.test(title)
          ? 40
          : 25,
  };
}

// Both pasted notes and OCR results go through this parser before anyone saves them.
export function parseHomework(raw: string, history: Task[] = [], tags: string[] = []): Homework[] {
  const rows: Homework[] = [];
  let group = '';
  let checked = false;
  let inlineSubject = false;
  const lines = raw
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const [i, original] of lines.entries()) {
    let line = original
      .replace(mark, () => {
        checked = true;
        return '';
      })
      .trim();
    if (inlineSubject && !bullet.test(line)) group = '';
    inlineSubject = false;
    const head = line.match(subject);
    if (head) {
      group = subjects[head[1]] || head[1];
      if (!head[2]) continue;
      line = head[2];
      inlineSubject = !bullet.test(line);
    } else if (
      !bullet.test(line) &&
      line.length <= 12 &&
      !/[#✓]/.test(original) &&
      (line.endsWith('：') ||
        line.endsWith(':') ||
        (bullet.test(lines[i + 1] || '') && /^[a-zA-Z\u4e00-\u9fa5]{1,5}$/.test(line) && !group))
    ) {
      group = line.replace(/[:：]$/, '');
      continue;
    }

    line = line.replace(bullet, '').trim();
    if (!line) continue;
    if (/^[（(].+[）)]$/.test(line) && rows.length && !head) {
      rows[rows.length - 1].title += line;
      continue;
    }
    // Vision sometimes omits the space before a duration, e.g. 朗读课文10分钟.
    const time = line.match(/\[(\d+)\s*m?\]|(?:^|\s)(\d+)\s*(?:m|分钟)(?=\s|$)/i)
      ?? line.match(/(\d+)\s*分钟$/);
    const own = new Set(group ? [group] : []);
    const title = line
      .replace(time?.[0] || '', ' ')
      .replace(/\[#(.*?)\]|#([^\s#\]]+)/g, (_, list, single) => {
        (list || single || '')
          .split(/[,，\s;；]+/)
          .filter(Boolean)
          .forEach((t: string) => own.add(t));
        return '';
      })
      .replace(/\s+/g, ' ')
      .trim();
    if (!title) continue;
    for (const t of tags) own.add(t);
    const estimateForHome = estimate(title, history);
    rows.push({
      title,
      tags: [...own],
      school: checked,
      sign: /签字|签名|家长检查/.test(title),
      ...(time ? { minutes: Number(time[1] || time[2]) } : checked ? { minutes: 0 } : estimateForHome),
      ...(checked ? { alternateMinutes: estimateForHome.minutes } : {}),
    });
    checked = false;
  }
  return rows;
}

export function toggleSchool(row: Homework): Homework {
  return {
    ...row,
    school: !row.school,
    minutes: row.alternateMinutes ?? (row.school ? estimate(row.title, []).minutes : 0),
    alternateMinutes: row.minutes,
  };
}

export function toTask(row: Homework, status = TaskStatus.PENDING, goal?: string): CreateTaskInput {
  return {
    title: row.title.trim(),
    tags: [...new Set(row.tags)],
    is_school_done: row.school,
    est_time: row.school ? 0 : row.minutes,
    act_time: row.school ? row.minutes : 0,
    status: row.school ? TaskStatus.COMPLETED : status,
    goal_id: goal || undefined,
    is_session: !!goal,
    study: row.sign ? { sign: true } : undefined,
  };
}
export function validHomework(row: Homework) {
  return (
    row &&
    typeof row.title === 'string' &&
    row.title.trim().length > 0 &&
    row.title.length <= 300 &&
    Array.isArray(row.tags) &&
    row.tags.length <= 30 &&
    row.tags.every((t) => typeof t === 'string' && t.length <= 80) &&
    Number.isInteger(row.minutes) &&
    row.minutes >= (row.school === true ? 0 : 1) &&
    row.minutes <= 720 &&
    typeof row.school === 'boolean' &&
    typeof row.sign === 'boolean'
  );
}
