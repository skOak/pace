import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/lib/db';
import { useAuth } from '@/components/providers/AuthProvider';
import { localDay } from '@/lib/day';
import { familyRequest, type FamilyData } from '@/lib/family';
import { shareDesk } from '@/services/family-service';
import { TaskService } from '@/services/task-service';
import { HabitService } from '@/services/habit-service';
import { TaskExecutionService as execution } from '@/services/task-execution-service';
import { preferences, readClock, reconcileClock } from '@/services/study-service';
import { TaskStatus } from '@/lib/types';

export function useDesk() {
  const [now, setNow] = useState<number>();
  const day = now ? localDay(new Date(now)) : '';
  const late = !!now && new Date(now).getHours() >= 22;
  const [error, setError] = useState('');
  const [family, setFamily] = useState('');
  const { user, status, homeOrigin } = useAuth();
  const uid = user?.uid;

  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const timer = setInterval(refresh, 500);
    const initial = setTimeout(refresh, 0);
    window.addEventListener('pageshow', refresh);
    return () => {
      clearTimeout(initial);
      clearInterval(timer);
      window.removeEventListener('pageshow', refresh);
    };
  }, []);
  useEffect(() => {
    if (!day) return;
    async function prepare() {
      await reconcileClock();
      await execution.suspendGhostTimers();
      await TaskService.expireOverdueTasks();
      await HabitService.bootstrapSync(day);
      if (late) await execution.expireTodayUnfinishedTasks();
    }
    prepare().catch((reason) => {
      console.error('书桌初始化失败', String(reason), reason?.stack);
      setError('读取今天的作业失败，请刷新重试。');
    });
  }, [day, late]);

  const data = useLiveQuery(async () => {
    if (!day) return;
    const prefs = await preferences();
    const { tasks, previousMinutes } = await TaskService.dayPlan(day);
    const clock = await readClock();
    const running = tasks.find((t) => t.status === TaskStatus.RUNNING);
    const log =
      running &&
      (await db.execution_logs
        .where('taskId')
        .equals(running.id!)
        .filter((l) => !l.endTime)
        .first());
    return { tasks, previousMinutes, prefs, clock: clock?.date === day ? clock : undefined, log };
  }, [day]);

  useEffect(() => {
    if (!uid || !day) return;
    let active = true,
      locked = false;
    async function sync() {
      if (document.hidden || locked || !active) return;
      locked = true;
      try {
        const { own } = await familyRequest<FamilyData>();
        if (!active) return;
        if (own && own.childId === uid) {
          await shareDesk(own, !!homeOrigin);
          if (active) setFamily('已关联');
        } else setFamily('');
      } catch {
        if (active) setFamily('未同步');
      } finally {
        locked = false;
      }
    }
    void sync();
    const interval = setInterval(sync, 10000);
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('online', sync);
    return () => {
      active = false;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('online', sync);
    };
  }, [uid, day, homeOrigin]);
  return { data, now, late, error, setError, family: status === 'loading' ? '连接中' : uid ? family : '' };
}
