import { db, managedChild } from './db';
import { localDay } from './day';
import { CLOCK_KEY, RETURNED_CLOCK_KEY, type StudyClock } from './study-clock';
import { TaskStatus } from './types';

// Called inside the same transaction as a local booking or a family snapshot.
// A remote booking can bring back a paused clock on the child's own device,
// but cannot start one or replace the clock of another task.
export async function restoreReturnedClocks() {
  if (managedChild) return;
  const stored: { day: string; clocks: Record<number, StudyClock> } | undefined = (
    await db.settings.get(RETURNED_CLOCK_KEY)
  )?.value;
  const day = localDay();
  const current: StudyClock | undefined = (await db.settings.get(CLOCK_KEY))?.value;
  if (current && !current.logStart && !current.deadline && current.phase === 'work' && current.date === day) {
    const task = await db.tasks.get(current.taskId);
    if (task?.status === TaskStatus.DEFERRED) {
      if (task.study?.period) {
        const clocks = stored?.day === day ? stored.clocks : {};
        clocks[current.taskId] = current;
        await db.settings.put({ key: RETURNED_CLOCK_KEY, value: { day, clocks } });
      }
      await db.settings.delete(CLOCK_KEY);
    }
  }
  if (!stored?.clocks || stored.day !== day) return;
  let changed = false;
  for (const [key, clock] of Object.entries(stored.clocks)) {
    const id = Number(key);
    const task = await db.tasks.get(id);
    if (task?.status === TaskStatus.DEFERRED) continue;
    if (
      task?.study?.period &&
      task.date === stored.day &&
      (task.status === TaskStatus.PAUSED || task.status === TaskStatus.PENDING) &&
      clock.taskId === id &&
      clock.date === stored.day &&
      !clock.deadline &&
      !clock.logStart &&
      !(await db.settings.get(CLOCK_KEY)) &&
      !(await db.tasks.where('status').equals(TaskStatus.RUNNING).first())
    )
      await db.settings.put({ key: CLOCK_KEY, value: clock });
    delete stored.clocks[id];
    changed = true;
  }
  if (changed) await db.settings.put({ key: RETURNED_CLOCK_KEY, value: stored });
}
