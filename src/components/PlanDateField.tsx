'use client';

import { useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { localDay } from '@/lib/day';
import { shiftDay, weekday } from '@/lib/flex';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from './ui/dialog';

type Props = {
  label: string;
  value?: string;
  min?: string;
  max?: string;
  allowed?: (day: string) => boolean;
  hint?: string;
  onSelect: (day: string) => void;
  onClear?: () => void;
};

const monthStart = (day: string) => day.slice(0, 7) + '-01';
const weekdays = ['一', '二', '三', '四', '五', '六', '日'];

export function PlanDateField({ label, value, min, max, allowed, hint, onSelect, onClear }: Props) {
  const today = localDay();
  const initial = monthStart(value || min || today);
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(initial);
  const next = monthStart(shiftDay(month, 32));
  const last = shiftDay(next, -1);
  const enabled = (day: string) =>
    (!min || day >= min) && (!max || day <= max) && (!allowed || allowed(day));
  const select = (day: string) => {
    onSelect(day);
    setOpen(false);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(show) => {
        if (show) setMonth(initial);
        setOpen(show);
      }}
    >
      <DialogTrigger
        type="button"
        aria-label={label === '截止日期' ? '结束日期' : label}
        aria-description={value || '长期有效'}
        className="flex w-full min-w-0 flex-col justify-end gap-1 text-left font-semibold"
      >
        <span>
          {label}
          {onClear && '（可选）'}
        </span>
        <span className="flex min-h-11 w-full min-w-0 items-center justify-between gap-1 rounded-xl border border-border bg-card px-2 text-sm tabular-nums active:bg-primary-soft sm:px-3 sm:text-base">
          <span>{value ? value.replaceAll('-', '/') : '长期有效'}</span>
          <CalendarDays
            className="size-4 shrink-0 text-primary-strong max-[370px]:hidden sm:size-5"
            aria-hidden
          />
        </span>
      </DialogTrigger>
      <DialogContent
        forceOverlay
        overlayClassName="bg-[#0b1030]/25 supports-backdrop-filter:backdrop-blur-[3px]"
        className="max-h-[92dvh] gap-3 overflow-y-auto p-4 sm:max-w-[25rem] sm:p-5"
      >
        <DialogTitle>选择{label}</DialogTitle>
        <DialogDescription className="text-sm">
          {hint ||
            (min ? '可选 ' + min.replaceAll('-', '/') + ' 及以后的日期' : '点选日期，从这天开始安排练习。')}
        </DialogDescription>
        <div className="flex items-center justify-between rounded-xl bg-muted">
          <button
            type="button"
            aria-label="上个月"
            disabled={!!min && monthStart(min) >= month}
            className="grid size-11 place-items-center rounded-xl active:bg-primary-soft disabled:opacity-30"
            onClick={() => setMonth(monthStart(shiftDay(month, -1)))}
          >
            <ChevronLeft />
          </button>
          <strong aria-live="polite" className="text-base">
            {month.slice(0, 4)} 年 {Number(month.slice(5, 7))} 月
          </strong>
          <button
            type="button"
            aria-label="下个月"
            disabled={!!max && next > max}
            className="grid size-11 place-items-center rounded-xl active:bg-primary-soft disabled:opacity-30"
            onClick={() => setMonth(next)}
          >
            <ChevronRight />
          </button>
        </div>
        <div className="grid grid-cols-7 gap-y-1 text-center">
          {weekdays.map((w) => (
            <span className="pb-1 text-sm text-muted-foreground" key={w}>
              {w}
            </span>
          ))}
          {Array.from({ length: Number(last.slice(-2)) }, (_, i) => {
            const day = shiftDay(month, i);
            return (
              <button
                key={day}
                type="button"
                aria-label={day}
                aria-pressed={value === day}
                aria-current={day === today ? 'date' : undefined}
                style={i === 0 ? { gridColumnStart: weekday(month) + 1 } : undefined}
                disabled={!enabled(day)}
                className={
                  'min-h-11 rounded-xl text-base font-semibold tabular-nums disabled:opacity-30 ' +
                  (value === day
                    ? 'bg-primary text-primary-foreground'
                    : day === today
                      ? 'bg-primary-soft text-primary-strong ring-1 ring-inset ring-primary'
                      : 'hover:bg-muted active:bg-primary-soft')
                }
                onClick={() => select(day)}
              >
                {i + 1}
              </button>
            );
          })}
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
          <button
            type="button"
            className="min-h-11 rounded-xl px-3 font-bold text-primary-strong disabled:opacity-40"
            disabled={!enabled(today)}
            onClick={() => select(today)}
          >
            今天
          </button>
          {onClear && value && (
            <button
              type="button"
              className="min-h-11 rounded-xl px-3 font-bold text-primary-strong"
              onClick={() => {
                onClear();
                setOpen(false);
              }}
            >
              清除结束日期
            </button>
          )}
          <button
            type="button"
            className="min-h-11 rounded-xl bg-muted px-4 font-bold"
            onClick={() => setOpen(false)}
          >
            取消
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
