import { Plus, Trash2 } from 'lucide-react';
import { Button } from './ui/button';
import { toggleSchool, type Homework } from '@/lib/homework';

interface Props {
  rows: Homework[];
  onChange: (rows: Homework[]) => void;
  photo?: string;
}

export function HomeworkReview({ rows, onChange, photo }: Props) {
  const edit = (i: number, patch: Partial<Homework>) =>
    onChange(rows.map((r, j) => (i === j ? { ...r, ...patch } : r)));
  const pending = rows.filter((row) => !row.school);
  const field = 'min-h-11 rounded-xl border border-border bg-card px-3 text-base min-w-0 w-full';
  return (
    <div className="grid gap-3">
      <div
        className="flex flex-wrap items-center justify-between gap-2 font-semibold text-primary-strong"
        aria-live="polite"
      >
        <span>
          {rows.length} 项 · 校内完成 {rows.length - pending.length} 项
        </span>
        <span>还需约 {pending.reduce((n, r) => n + (r.minutes || 0), 0)} 分钟</span>
      </div>
      {photo && (
        <details>
          <summary className="min-h-11 py-3">对照原图</summary>
          {/* eslint-disable-next-line @next/next/no-img-element -- Local preview only */}
          <img src={photo} alt="本次识别的作业照片" className="w-full rounded-xl" />
        </details>
      )}
      {rows.map((row, i) => (
        <fieldset key={i} className="grid min-w-0 items-center gap-2 rounded-2xl bg-muted/60 p-3 md:grid-cols-[minmax(0,1fr)_220px_176px]">
          <legend className="sr-only">第 {i + 1} 项</legend>
          <div className="flex min-w-0 items-center gap-2">
            <input
              aria-label={'作业 ' + (i + 1)}
              className={field + ' font-semibold'}
              value={row.title}
              onChange={(e) => edit(i, { title: e.target.value })}
            />
            <button
              className="grid size-11 shrink-0 place-items-center text-muted-foreground"
              aria-label={'移除第 ' + (i + 1) + ' 项'}
              onClick={() => onChange(rows.filter((_, j) => i !== j))}
            >
              <Trash2 size={18} />
            </button>
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <input
              aria-label="科目和标签"
              placeholder="科目、标签"
              className={field}
              value={row.tags.join('，')}
              onChange={(e) => edit(i, { tags: e.target.value.split(/[,，、\s]/) })}
            />
            <label className="flex shrink-0 items-center gap-1 whitespace-nowrap">
              <input
                className={field + ' max-w-20'}
                aria-label={row.school ? '校内用时' : '预计用时'}
                placeholder={row.school ? '选填' : undefined}
                type="number"
                inputMode="numeric"
                min={1}
                max={720}
                value={row.minutes || ''}
                onChange={(e) => edit(i, { minutes: Number(e.target.value), suggested: false })}
              />{' '}
              分钟
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-evenly gap-x-2">
            <label className="flex min-h-11 items-center gap-1">
              <input
                className="size-5 accent-primary"
                type="checkbox"
                checked={row.school}
                onChange={() => edit(i, toggleSchool(row))}
              />
              校内完成
            </label>
            <label className="flex min-h-11 items-center gap-1">
              <input
                className="size-5 accent-primary"
                type="checkbox"
                checked={row.sign}
                onChange={(e) => edit(i, { sign: e.target.checked })}
              />
              需签字
            </label>
            {row.school ? <small className="text-muted-foreground">校内用时可留空</small> :
              row.suggested && <small className="text-mint-strong">参考最近同类作业</small>}
          </div>
        </fieldset>
      ))}
      <Button
        variant="outline"
        className="min-h-11"
        onClick={() => onChange([...rows, { title: '', tags: [], minutes: 15, school: false, sign: false }])}
      >
        <Plus />
        补一项
      </Button>
    </div>
  );
}
