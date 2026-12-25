'use client';
import { ChevronDown, GraduationCap } from 'lucide-react';
import { useAuth } from './providers/AuthProvider';

export function LearnerPicker({ compact = false }: { compact?: boolean }) {
  const { space } = useAuth();
  if (!space?.selected) return null;
  const { learners, selected, select } = space;
  return (
    <label
      className={
        'relative flex min-h-11 items-center rounded-2xl bg-primary-soft text-primary-strong ' +
        (compact ? 'min-w-0 max-w-44 px-3' : 'mx-4 my-2 px-4 py-2')
      }
    >
      <GraduationCap className="size-5 shrink-0" aria-hidden />
      <span className="mx-2 flex min-w-0 flex-1 flex-col">
        {!compact && <span className="text-xs font-medium">当前管理</span>}
        <strong className="truncate text-sm">{selected.name}</strong>
      </span>
      {learners.length > 1 && (
        <>
          <ChevronDown className="size-4 shrink-0" aria-hidden />
          <select
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            aria-label="切换孩子"
            value={selected.childId}
            onChange={(e) => void select(e.target.value)}
          >
            {learners.map((c) => (
              <option key={c.childId} value={c.childId}>
                {c.name}
                {c.username && c.username !== c.name ? ' · ' + c.username : ''}
              </option>
            ))}
          </select>
        </>
      )}
    </label>
  );
}
