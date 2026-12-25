import { CLOCK_KEY, RETURNED_CLOCK_KEY, openTask } from '@/lib/study-clock';
import { ExecutionLogService } from './execution-log-service';
import { localId } from '@/lib/local-id';
import { localDay } from '@/lib/day';
import { periodAt } from '@/lib/flex';
import { db, managedChild } from '@/lib/db';
import {
  TaskStatus,
  VALID_STATUS_TRANSITIONS,
  type Task,
  type CreateTaskInput,
  type UpdateTaskInput,
} from '@/lib/types';

let lastPlanTime = 0;

/**
 * TaskService — 任务增删改查与状态流转
 *
 * 所有数据操作通过 Dexie.js 持久化到 IndexedDB，
 * 业务逻辑独立于 React 组件，确保后期迁移时无需修改 UI。
 */
export class TaskService {
  /**
   * 创建新任务
   * 默认状态为 DRAFT，默认日期为今天
   */
  static async create(input: CreateTaskInput): Promise<number> {
    // Preserve the order of rows pasted together, even with random parent IDs.
    if (managedChild) lastPlanTime = Math.max(Date.now(), lastPlanTime + 1);
    const now = new Date(managedChild ? lastPlanTime : Date.now()).toISOString();
    const home = db.name.startsWith('PaceHome-');
    const today = localDay(); // YYYY-MM-DD

    const task: Task = {
      study: home ? { ...input.study, createdBy: managedChild ? 'parent' : 'child' } : input.study,
      title: input.title,
      est_time: input.est_time ?? 0,
      act_time: input.act_time ?? 0,
      status: input.status ?? TaskStatus.DRAFT,
      tags: input.tags ?? [],
      is_school_done: input.is_school_done ?? false,
      date: input.date ?? today,
      created_at: now,
      updated_at: now,
      description: input.description,
      difficulty: input.difficulty,
      confidence: input.confidence,
      initial_estimated_duration: input.initial_estimated_duration,
      comments: input.comments,
      template_id: input.template_id,
      goal_id: input.goal_id,
      is_session: input.is_session,
      is_adjusted: input.is_adjusted ?? (home ? false : undefined),
      adjustment_reason: input.adjustment_reason,
    };

    if (task.is_school_done && task.study?.sign) {
      task.status = TaskStatus.PENDING;
      const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
        b.toString(16).padStart(2, '0'),
      ).join('');
      task.study = { ...task.study, request: { id, kind: 'sign' } };
    }
    if (managedChild) {
      // Reserve negative keys for independent parent edits. The child's
      // IndexedDB auto-increment sequence remains positive and unchanged.
      task.id = -1 - (crypto.getRandomValues(new Uint32Array(1))[0] % 2147483647);
    }
    const id = await db.tasks.add(task);
    return id as number;
  }

  /** 按 ID 查询单个任务 */
  static async getById(id: number): Promise<Task | undefined> {
    return db.tasks.get(id);
  }

  /** 获取指定日期的所有任务 */
  static async getByDate(date: string): Promise<Task[]> {
    return db.tasks
      .where('date')
      .equals(date)
      .filter((t) => t.status !== TaskStatus.DEFERRED)
      .toArray();
  }

  /** Show past effort even after moving an unfinished task out of the day. */
  static async dayPlan(day: string) {
    const all = await db.tasks.where('date').equals(day).toArray();
    const tasks = all.filter((t) => openTask(t) || t.status === TaskStatus.COMPLETED);
    const previousMinutes = all
      .filter(
        (t) => !t.is_school_done && (t.status === TaskStatus.DEFERRED || (t.study?.period && t.status === TaskStatus.EXPIRED)),
      )
      .reduce((sum, t) => sum + t.act_time, 0);
    return { tasks, previousMinutes };
  }

  /** 按状态筛选任务 */
  static async getByStatus(status: TaskStatus): Promise<Task[]> {
    return db.tasks.where('status').equals(status).toArray();
  }

  /** 获取所有任务 */
  static async getAll(): Promise<Task[]> {
    return db.tasks.toArray();
  }

  /** 更新任务字段（自动刷新 updated_at） */
  static async update(id: number, changes: UpdateTaskInput): Promise<void> {
    const task = await db.tasks.get(id);
    if (!task) {
      throw new Error(`任务不存在: id=${id}`);
    }

    // 认知快照逻辑：如果修改了 est_time，并且之前没有备份过
    if (changes.est_time !== undefined && changes.est_time !== task.est_time) {
      if (task.initial_estimated_duration === undefined) {
        changes.initial_estimated_duration = task.est_time;
      }
    }

    await db.tasks.update(id, {
      ...changes,
      updated_at: new Date().toISOString(),
    });
  }

  /** 删除任务 */
  static async delete(id: number): Promise<void> {
    const task = await db.tasks.get(id);
    if (!task) {
      throw new Error(`任务不存在: id=${id}`);
    }
    await db.tasks.delete(id);
  }

  /**
   * 状态流转（含合法性校验）
   *
   * 合法转换规则：
   * - DRAFT → PENDING
   * - PENDING → RUNNING, EXPIRED
   * - RUNNING → PAUSED, COMPLETED
   * - PAUSED → RUNNING, COMPLETED, EXPIRED
   * - COMPLETED / EXPIRED 为终态，不可再转换
   */
  static async updateStatus(id: number, newStatus: TaskStatus): Promise<void> {
    const task = await db.tasks.get(id);
    if (!task) {
      throw new Error(`任务不存在: id=${id}`);
    }

    const allowedTargets = VALID_STATUS_TRANSITIONS[task.status];
    if (!allowedTargets.includes(newStatus)) {
      throw new Error(
        `非法状态转换: ${task.status} → ${newStatus}。` + `允许的目标状态: [${allowedTargets.join(', ')}]`,
      );
    }

    await db.tasks.update(id, {
      status: newStatus,
      ...(newStatus === TaskStatus.COMPLETED && task.study
        ? {
            study: {
              ...task.study,
              request:
                task.study.sign && !task.study.signed
                  ? task.study.request?.kind === 'sign'
                    ? task.study.request
                    : { kind: 'sign' as const, id: localId() }
                  : undefined,
            },
          }
        : {}),
      updated_at: new Date().toISOString(),
    });
  }

  // Closing a day only releases its booking while the period is still open.
  // Keep the day's time segments on their actual date for daily statistics.
  static async releasePlan(id: number, reason: 'manual' | 'night' | 'overdue' = 'manual') {
    return db.transaction(
      'rw',
      [db.tasks, db.habit_templates, db.execution_logs, db.settings, db.sync_queue],
      async () => {
        const task = await db.tasks.get(id);
        const period = task?.study?.period;
        if (!task || !period || !openTask(task)) return;
        const today = localDay();
        if (reason === 'overdue' && task.date >= today) return;
        if (reason === 'night' && task.date !== today) return;
        if (managedChild) throw Error('请由孩子在书桌上放回');
        const clock = (await db.settings.get(CLOCK_KEY))?.value;
        let act_time = task.act_time;
        if (task.status === TaskStatus.RUNNING) {
          if (reason === 'manual') throw Error('请先暂停计时，再放回');
          const log = (await ExecutionLogService.getByTaskId(id)).find((l) => !l.endTime);
          if (log?.id) {
            const cutoff = Math.min(
              Date.now(),
              new Date(task.date + 'T22:00:00').getTime(),
              clock?.taskId === id ? (clock.deadline ?? Infinity) : Infinity,
            );
            await ExecutionLogService.endLog(log.id, new Date(Math.max(Date.parse(log.startTime), cutoff)));
            act_time = await ExecutionLogService.calculateTotalTime(id);
          }
        }
        if (clock?.taskId === id) {
          if (reason === 'manual' && !clock.deadline && !clock.logStart && clock.phase === 'work') {
            const stored = (await db.settings.get(RETURNED_CLOCK_KEY))?.value;
            const clocks = stored?.day === today ? stored.clocks : {};
            await db.settings.put({
              key: RETURNED_CLOCK_KEY,
              value: { day: today, clocks: { ...clocks, [id]: clock } },
            });
          }
          await db.settings.delete(CLOCK_KEY);
        }
        // The family may have changed the end date while the child was working.
        const rule = task.template_id && (await db.habit_templates.get(task.template_id))?.schedule;
        const deadline = (rule && periodAt(rule, task.date)?.to) || period.to;
        const expired = deadline < today || (reason === 'night' && deadline === today);
        await this.update(id, {
          act_time,
          status: expired ? TaskStatus.EXPIRED : TaskStatus.DEFERRED,
          study: { ...task.study, order: undefined, request: undefined },
        });
      },
    );
  }

  /**
   * 自动过期非当日的未完成任务
   * 扫描所有非 COMPLETED 且非 EXPIRED 的旧任务，强制将其变更为 EXPIRED
   */
  static async expireOverdueTasks(): Promise<number> {
    const today = localDay();
    const overdueTasks = await db.tasks
      .where('status')
      .anyOf([TaskStatus.PENDING, TaskStatus.RUNNING, TaskStatus.PAUSED])
      .filter((task) => task.date < today)
      .toArray();

    if (overdueTasks.length === 0) return 0;

    const now = new Date().toISOString();
    await Promise.all(
      overdueTasks.map((task) =>
        task.study?.period
          ? this.releasePlan(task.id!, 'overdue')
          : db.tasks.update(task.id!, {
              status: TaskStatus.EXPIRED,
              updated_at: now,
            }),
      ),
    );

    return overdueTasks.length;
  }
}
