'use client';
import { PlanDateField } from './PlanDateField';
import {
  defaultFlex,
  moveStart,
  periodAt,
  resolveCycleChange,
  scheduleError,
  shiftDay,
  weekdays,
  type planDateLimits,
} from '@/lib/flex';
import { localDay } from '@/lib/day';
import type { FlexSchedule } from '@/lib/types';

export const field =
  'block w-full min-w-0 h-11 px-3 rounded-xl border border-border bg-card text-base text-foreground';
const rangeText = ({ from, to }: { from: string; to: string }) =>
  from.slice(5).replace('-', '/') + ' 至 ' + to.slice(5).replace('-', '/');
const monthDays = Array.from({ length: 31 }, (_, i) => i + 1 + ' 日');

export function FlexFields({
  value,
  onChange,
  allowToday = false,
  limits,
}: {
  value?: FlexSchedule;
  onChange: (rule: FlexSchedule | undefined) => void;
  allowToday?: boolean;
  limits?: ReturnType<typeof planDateLimits>;
}) {
  const day = localDay();
  const locked = !!limits?.cycleLocked;
  const minEnd = [day, value?.start ?? '', limits?.last ?? ''].sort().at(-1);
  const mode = !value ? 'today' : value.cycle === 'once' ? 'once' : 'repeat';
  const options = allowToday ? ['today', 'once', 'repeat'] : ['once', 'repeat'];
  const set = (patch: Partial<FlexSchedule>) => value && onChange({ ...value, ...patch });
  const error = value ? scheduleError(value) : '';
  const preview =
    value && !error && limits?.cycleLocked ? resolveCycleChange(limits.original, value, day) : value;
  const first = preview && !error ? periodAt(preview, day < preview.start ? preview.start : day) : undefined;
  const next = preview && first && mode === 'repeat' ? periodAt(preview, shiftDay(first.to, 1)) : undefined;
  const monthly = value?.cycle === 'month';
  const startOn = value?.cycleStart ?? 1;
  return (
    <div className="space-y-3">
      <div className="flex rounded-2xl bg-muted p-1" role="group" aria-label="时间安排">
        {options.map((key) => (
          <button
            key={key}
            type="button"
            disabled={locked && mode !== key}
            aria-pressed={mode === key}
            className={
              'min-h-11 flex-1 rounded-xl px-2 font-bold disabled:opacity-40 ' +
              (mode === key ? 'bg-card text-primary-strong shadow-sm' : 'text-muted-foreground')
            }
            onClick={() => {
              if (mode === key) return;
              if (key === 'today') return onChange(undefined);
              const defaults = defaultFlex(value?.start ?? day, key === 'once' ? 'once' : 'week');
              onChange(
                value
                  ? {
                      ...value,
                      cycle: defaults.cycle,
                      cycleStart: undefined,
                      cycleChanges: undefined,
                      end: key === 'once' ? value.end || defaults.end : undefined,
                    }
                  : defaults,
              );
            }}
          >
            {key === 'today' ? '今天' : key === 'once' ? '区间任务' : '弹性周期'}
          </button>
        ))}
      </div>
      {value && (
        <div className="grid grid-cols-2 gap-3 rounded-2xl bg-primary-soft/45 p-3">
          {mode === 'repeat' && (
            <>
              <label className="min-w-0 space-y-1 font-semibold">
                重复周期
                <select
                  aria-label="重复周期"
                  disabled={locked}
                  className={field}
                  value={value.cycle}
                  onChange={(e) => {
                    const cycle = e.target.value as FlexSchedule['cycle'];
                    set({ cycle, cycleStart: monthly || cycle === 'month' ? undefined : value.cycleStart });
                  }}
                >
                  <option value="week">每周</option>
                  <option value="fortnight">每两周</option>
                  <option value="month">每月</option>
                </select>
              </label>
              <label className="min-w-0 space-y-1 font-semibold">
                周期起始日
                <select
                  aria-label="周期起始日"
                  className={field}
                  value={startOn}
                  onChange={(e) => set({ cycleStart: Number(e.target.value) })}
                >
                  {(monthly ? monthDays : weekdays).map((name, i) => (
                    <option key={name} value={i + 1}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          <PlanDateField
            label="开始日期"
            value={value.start}
            max={limits?.first}
            allowed={limits?.canStart}
            hint={
              limits?.first &&
              '为保留已有' +
                (locked ? '学习记录' : '安排') +
                '，最晚可选 ' +
                limits.first.replaceAll('-', '/') +
                '。' +
                (limits.paired ? '仅可选择与原双周周期一致的周。' : '')
            }
            onSelect={(start) => onChange(moveStart(value, start))}
          />
          <PlanDateField
            label={mode === 'once' ? '截止日期' : '结束日期'}
            value={value.end}
            min={minEnd}
            onSelect={(end) => set({ end })}
            onClear={mode === 'repeat' ? () => set({ end: undefined }) : undefined}
          />
          {locked && (
            <p className="col-span-2 text-sm text-muted-foreground">
              {mode === 'repeat'
                ? '调整起始日会保留本期进度，往期记录不变。'
                : '修改日期时需包含已学习的日子。'}
            </p>
          )}
          {limits?.bookings.some((t) => t.date < value.start) && (
            <p className="col-span-2 text-sm text-primary-strong" role="status">
              保存后，尚未开始的任务会从今日清单放回计划。
            </p>
          )}
          <label className="space-y-1 font-semibold">
            {mode === 'once' ? '区间内完成' : '每期完成'}（次）
            <input
              aria-label="目标次数"
              type="number"
              inputMode="numeric"
              min={1}
              max={999}
              className={field}
              value={value.target || ''}
              onChange={(e) => set({ target: Number(e.target.value) })}
            />
          </label>
          <label className="space-y-1 font-semibold">
            每天最多（次）
            <input
              aria-label="每日上限"
              type="number"
              inputMode="numeric"
              min={1}
              max={99}
              className={field}
              value={value.dailyLimit || ''}
              onChange={(e) => set({ dailyLimit: Number(e.target.value) })}
            />
          </label>
          <p
            aria-live="polite"
            className={
              'col-span-2 text-sm leading-relaxed ' + (error ? 'text-destructive' : 'text-primary-strong')
            }
          >
            {error ||
              (!first ? (
                '该计划已结束。'
              ) : mode === 'once' ? (
                rangeText(first) + ' 内任选时间完成 ' + value.target + ' 次。'
              ) : (
                <>
                  <span className="flex flex-wrap gap-x-4 font-semibold tabular-nums">
                    <span>
                      {day <= value.start ? '首期' : '本期'} {rangeText(first)}
                    </span>
                    {next && <span>下期 {rangeText(next)}</span>}
                  </span>
                  {monthly && startOn > 28 && '当月没有这一天时，从月末当天开始。'}
                  {next &&
                    !monthly &&
                    (value.cycle === 'week' ? '每' : '每两周在') + weekdays[startOn - 1] + '重新计次。'}
                </>
              ))}
            {!error && first && '在「本周待安排」选一天做。'}
          </p>
        </div>
      )}
    </div>
  );
}
