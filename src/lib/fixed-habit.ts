import { localDay } from './day';
import { TaskStatus } from './types';

// Shared by Prisma (nullable fields) and the local Dexie store.
type HabitRule = {
  status: string;
  frequency_type: string;
  frequency_rule: number[];
  end_type?: string | null;
  end_date?: string | null;
  end_occurrences?: number | null;
  generated_count?: number | null;
};

export function fixedHabitState(habit: HabitRule, date: Date) {
  if (habit.status !== 'active' || !['Weekly', 'Monthly'].includes(habit.frequency_type)) return 'inactive';
  if (
    (habit.end_type === 'occurrences' && (habit.generated_count ?? 0) >= (habit.end_occurrences ?? 0)) ||
    (habit.end_type === 'date' && habit.end_date && localDay(date) > habit.end_date)
  )
    return 'ended';
  const index = habit.frequency_type === 'Weekly' ? date.getDay() || 7 : date.getDate();
  return habit.frequency_rule.includes(index) ? 'due' : 'rest';
}

export function fixedHabitTask(
  habit: {
    id: string;
    title: string;
    estimated_duration: number;
    tags: string[];
    description?: string | null;
    difficulty?: number | null;
    confidence?: boolean | null;
  },
  day: string,
) {
  return {
    title: habit.title,
    est_time: habit.estimated_duration,
    tags: habit.tags,
    status: TaskStatus.PENDING,
    date: day,
    template_id: habit.id,
    description: habit.description || `从习惯模板 \`${habit.title}\` 自动生成。`,
    difficulty: habit.difficulty ?? undefined,
    confidence: habit.confidence ?? undefined,
  };
}
