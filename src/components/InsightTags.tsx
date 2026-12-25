'use client';

import type { CSSProperties } from 'react';
import { Check, BarChart3, ChevronDown } from 'lucide-react';
import { insightMinutes, insightTags, rankTags, tagColors, untagged, type TagStat } from '@/lib/insight-tags';
import { type Task, TaskStatus } from '@/lib/types';
import { cn } from '@/lib/utils';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from './ui/card';
import './insight-tags.css';

export type TagSelection = { tag: string; logId?: number | string } | null;
export type TagControl = { selection: TagSelection; select: (value: TagSelection) => void };

export function tagStyle(tag: string): CSSProperties {
  const [light, dark] = tagColors(tag);
  return { '--tag-day': light, '--tag-night': dark } as CSSProperties;
}

export function tagClass(tag: string) {
  return tag === untagged ? 'insight-color insight-untagged' : 'insight-color';
}

export function TagDot({ tag }: { tag: string }) {
  return (
    <span
      aria-hidden
      className={cn('inline-block size-3 shrink-0 rounded', tagClass(tag))}
      style={tagStyle(tag)}
    />
  );
}

export function TagRanking({
  stats,
  tasks,
  selection,
  select,
  includeSchool,
  setIncludeSchool,
}: TagControl & {
  stats: TagStat[];
  tasks: Task[];
  includeSchool: boolean;
  setIncludeSchool: (value: boolean) => void;
}) {
  const school = tasks.filter(
    (t) => t.is_school_done && t.status !== TaskStatus.DEFERRED && t.status !== TaskStatus.DRAFT,
  );
  const known = school.reduce((sum, t) => sum + t.act_time, 0);
  const unknown = school.filter((t) => !t.act_time).length;
  const ranked = rankTags(stats, includeSchool);
  const largest = ranked[0]?.minutes || 1;
  const multi = tasks.some((t) => insightTags(t).length > 1);
  const current = ranked.find((s) => s.tag === selection?.tag);
  const related =
    current &&
    tasks.filter(
      (t) =>
        t.status !== TaskStatus.DRAFT &&
        t.act_time > 0 &&
        (!t.is_school_done || (includeSchool && t.status !== TaskStatus.DEFERRED)) &&
        insightTags(t).includes(current.tag),
    );
  return (
    <Card className="min-w-0">
      <CardHeader className="pb-3">
        <div className="flex items-start gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-grape-soft text-grape-strong">
            <BarChart3 className="size-4" aria-hidden />
          </span>
          <div>
            <CardTitle className="text-base">标签投入时长排行</CardTitle>
            <CardDescription className="mt-1">
              {includeSchool && known > 0 ? '在家用时与校内记录合计' : '仅统计在家实际用时'}
              ，点击标签查看明细。{multi ? '多标签任务分别计入各标签。' : ''}
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="min-w-0 space-y-3 pb-4">
        {school.length > 0 && (
          <div className="rounded-2xl bg-muted/60 px-3 py-1.5 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-x-3">
              <details className="min-w-0 flex-auto">
                <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-1.5 font-semibold">
                  <ChevronDown className="size-4" aria-hidden />
                  校内完成 {school.length} 项
                  {known > 0 && (
                    <span className="inline-flex items-center gap-1">
                      <span aria-hidden className="insight-school size-3 rounded" />
                      {insightMinutes(known)}
                    </span>
                  )}
                  {unknown > 0 && <span className="text-xs text-muted-foreground">{unknown} 项用时未填</span>}
                </summary>
                <ul className="max-h-52 space-y-2 overflow-auto pb-2 text-xs">
                  {school.map((t) => (
                    <li key={t.id} className="flex items-center gap-1.5">
                      <TagDot tag={insightTags(t)[0]} />
                      <span className="min-w-0 flex-1 break-words">
                        {t.date.slice(5)} · {t.title} · {insightTags(t).join('、')}
                      </span>
                      <span className="shrink-0">{t.act_time ? insightMinutes(t.act_time) : '用时未填'}</span>
                    </li>
                  ))}
                </ul>
                <p className="pb-2 text-xs text-muted-foreground">
                  旧记录可能包含默认估时。未填用时不计入排行。
                </p>
              </details>
              {known > 0 && (
                <label className="ml-auto flex min-h-11 cursor-pointer items-center gap-2 text-xs font-semibold">
                  <input
                    type="checkbox"
                    role="switch"
                    className="size-5 cursor-pointer accent-primary"
                    checked={includeSchool}
                    onChange={(e) => {
                      setIncludeSchool(e.target.checked);
                      if (!e.target.checked && current?.totalTime === 0) select(null);
                    }}
                  />
                  计入校内用时
                </label>
              )}
            </div>
          </div>
        )}
        <div role="group" aria-label="标签用时" className="space-y-0.5">
          {ranked.map((s) => {
            const selected = selection?.tag === s.tag;
            return (
              <button
                key={s.tag}
                type="button"
                aria-pressed={selected}
                aria-label={s.tag + '，' + insightMinutes(s.minutes)}
                onClick={() => select(selected ? null : { tag: s.tag })}
                className={cn(
                  'grid min-h-11 w-full grid-cols-[minmax(4.5rem,25%)_minmax(0,1fr)_auto] items-center gap-2 rounded-xl px-2 py-1 text-left text-xs transition-colors sm:text-sm',
                  selected ? 'bg-primary-soft font-bold' : 'hover:bg-muted',
                )}
              >
                <span className="flex items-center gap-1.5 break-all">
                  {selected ? <Check className="size-3 shrink-0" aria-hidden /> : <TagDot tag={s.tag} />}
                  {s.tag}
                </span>
                <span aria-hidden className="flex h-3.5 min-w-0 overflow-hidden rounded bg-muted">
                  <span
                    className={tagClass(s.tag)}
                    style={{ ...tagStyle(s.tag), width: (s.totalTime / largest) * 100 + '%' }}
                  />
                  {includeSchool && s.schoolTime > 0 && (
                    <span
                      className="insight-school"
                      style={{ width: (s.schoolTime / largest) * 100 + '%' }}
                    />
                  )}
                </span>
                <span className="min-w-[5.6em] text-right tabular-nums">{insightMinutes(s.minutes)}</span>
              </button>
            );
          })}
          {!ranked.length && (
            <p className="py-6 text-center text-sm text-muted-foreground">还没有在家计时记录</p>
          )}
        </div>
        {current && related && (
          <div className="rounded-xl bg-muted/60 p-3 text-xs" aria-live="polite">
            <div className="mb-2 flex flex-wrap items-center gap-1.5 font-semibold">
              <TagDot tag={current.tag} />
              {current.tag} · 在家 {insightMinutes(current.totalTime)}
              {includeSchool && current.schoolTime > 0 && ' · 校内 ' + insightMinutes(current.schoolTime)}
            </div>
            <ul className="max-h-48 space-y-1.5 overflow-auto">
              {related.map((t) => (
                <li key={t.id} className="flex gap-2">
                  <span className="min-w-0 flex-1 break-words">
                    {t.date.slice(5)} · {t.title}
                    {t.is_school_done ? '（校内）' : ''}
                  </span>
                  <span className="shrink-0 tabular-nums">{insightMinutes(t.act_time)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
