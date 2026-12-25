import { db } from '@/lib/db';
import { localId } from '@/lib/local-id';
import type { HabitTemplate } from '@/lib/types';
import { localDay } from '@/lib/day';
import { fixedHabitState, fixedHabitTask } from '@/lib/fixed-habit';
import { TaskService } from './task-service';

export class HabitService {
  /** 创建习惯模板 */
  static async create(template: Omit<HabitTemplate, 'id' | 'created_at'>): Promise<string> {
    const id = localId();
    const now = new Date().toISOString();

    const newTemplate: HabitTemplate = {
      ...template,
      id,
      created_at: now,
    };

    await db.habit_templates.add(newTemplate);
    return id;
  }

  /** 获取所有习惯模板 */
  static async getAll(): Promise<HabitTemplate[]> {
    return db.habit_templates.toArray();
  }

  /** 按 ID 获取 */
  static async getById(id: string): Promise<HabitTemplate | undefined> {
    return db.habit_templates.get(id);
  }

  /** 获取激活的习惯模板 */
  static async getActive(): Promise<HabitTemplate[]> {
    const all = await db.habit_templates.toArray();
    return all.filter((h) => h.status === 'active');
  }

  /** 更新习惯模板 */
  static async update(id: string, changes: Partial<HabitTemplate>): Promise<void> {
    await db.habit_templates.update(id, changes);
  }

  /** 删除习惯模板 (支持带有历史记录的软删除/归档) */
  static async delete(id: string): Promise<void> {
    const template = await this.getById(id);
    if (!template) return;

    if ((template.generated_count || 0) > 0) {
      // 若已有历史数据，自动转为 'archived'
      await this.update(id, { status: 'archived' });
    } else {
      // 仅限从未生成过任务的习惯可被硬删除
      await db.habit_templates.delete(id);
    }
  }

  static shouldGenerateToday(template: HabitTemplate, checkDate: Date): boolean {
    return fixedHabitState(template, checkDate) === 'due';
  }

  /** Manual additions and new templates may race another tab. */
  static async generateTaskForDay(template: HabitTemplate, targetDate: string): Promise<number> {
    return db.transaction('rw', [db.habit_templates, db.tasks, db.sync_queue], async () => {
      const current = await this.getById(template.id);
      if (!current || current.status !== 'active') throw Error('习惯已暂停或归档');
      if (current.frequency_type === 'Flexible') throw Error('请从本周待安排中选择这项练习');
      const existing = await db.tasks
        .where('template_id')
        .equals(current.id)
        .filter((t) => t.date === targetDate)
        .first();
      if (existing) return existing.id!;
      const taskId = await TaskService.create(fixedHabitTask(current, targetDate));
      await this.update(current.id, { generated_count: (current.generated_count ?? 0) + 1 });
      return taskId;
    });
  }

  static async bootstrapSync(targetDateStr?: string): Promise<boolean> {
    // Home accounts receive the server's daily tasks in the same snapshot as the templates.
    if (db.name.startsWith('PaceHome-')) return false;
    const todayStr = targetDateStr ?? localDay();
    const date = new Date(todayStr + 'T00:00:00');
    const key = 'last_habit_sync_date';
    if (localStorage.getItem(key) === todayStr) return false;
    for (const template of await this.getActive()) {
      const state = fixedHabitState(template, date);
      if (state === 'ended') await this.update(template.id, { status: 'archived' });
      if (state === 'due') await this.generateTaskForDay(template, todayStr);
    }
    localStorage.setItem(key, todayStr);
    return true;
  }
}
