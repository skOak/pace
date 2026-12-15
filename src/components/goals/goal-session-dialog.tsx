'use client';

import { useState } from 'react';
import { CalendarPlus, Clock, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { TaskService } from '@/services/task-service';
import { TaskStatus, type Goal } from '@/lib/types';

interface GoalSessionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSessionAdded?: () => void;
  goal: Goal;
}

export function GoalSessionDialog({ open, onOpenChange, onSessionAdded, goal }: GoalSessionDialogProps) {
  const [title, setTitle] = useState(goal.title + ' - 片段');
  const [estTime, setEstTime] = useState<string>('25');
  const [description, setDescription] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSave = async () => {
    if (!title.trim()) return;

    setLoading(true);
    try {
      const parsedTime = parseInt(estTime, 10) || 0;

      await TaskService.create({
        title: title.trim(),
        description: description.trim() || undefined,
        est_time: parsedTime,
        act_time: 0,
        status: TaskStatus.PENDING,
        goal_id: goal.id,
        is_session: true,
      });

      onOpenChange(false);
      onSessionAdded?.();

      // 重置以供下次提取
      setTitle(goal.title + ' - 片段');
      setEstTime('25');
      setDescription('');
    } catch (err) {
      console.error('Failed to save session task:', err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5 pr-6">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-grape-soft text-grape-strong ring-1 ring-inset ring-grape/15">
              <CalendarPlus className="size-[18px]" aria-hidden="true" />
            </span>
            <span className="min-w-0">提取片段至今日</span>
          </DialogTitle>
          <DialogDescription className="break-words">
            将「<span className="font-semibold text-foreground">{goal.title}</span>
            」拆解为一个独立的子任务，并加入今天的行动列表。
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="session_title">今日执行目标</Label>
            <Input
              id="session_title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：阅读第1-3章 / 观看视频 P1"
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="session_est_time" className="flex items-center gap-1.5">
              <Clock className="size-3.5 text-grape-strong" aria-hidden="true" />
              本次预估投入时长 (分钟)
            </Label>
            <Input
              id="session_est_time"
              type="number"
              inputMode="numeric"
              value={estTime}
              onChange={(e) => setEstTime(e.target.value)}
              min="1"
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="session_desc">独立补充说明 (可选)</Label>
            <Textarea
              id="session_desc"
              className="min-h-[90px]"
              placeholder="仅对这个子片段特别要补充的内容..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
            <p className="flex items-start gap-2 rounded-xl bg-muted/60 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
              <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              注：大目标的视频资料依然保留在原页面。在任务卡片中会提供一键跳转回大目标的快捷入口，无需重复粘贴。
            </p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} className="h-11 sm:h-10">
            取消
          </Button>
          <Button
            onClick={handleSave}
            disabled={loading || !title.trim()}
            className="h-11 bg-grape shadow-glow hover:bg-grape-strong sm:h-10"
          >
            {loading ? '生成中...' : '生成今日任务'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}