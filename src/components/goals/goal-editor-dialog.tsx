'use client';

import { useState } from 'react';
import { Mountain, PenLine, Smile, Star, Target } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { MarkdownEditor } from '@/components/ui/markdown-editor';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { GoalService } from '@/services/goal-service';
import type { Goal } from '@/lib/types';
import { cn } from '@/lib/utils';

interface GoalEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onGoalSaved?: () => void;
  goal?: Goal; // 如果传入则是编辑状态，否则是新建
}

export function GoalEditorDialog({ open, onOpenChange, onGoalSaved, goal }: GoalEditorDialogProps) {
  const [title, setTitle] = useState(goal?.title || '');
  const [totalTime, setTotalTime] = useState(goal?.total_estimated_duration?.toString() || '300');
  const [deadline, setDeadline] = useState(goal?.deadline || '');
  const [difficulty, setDifficulty] = useState(goal?.difficulty || 1);
  const [confidence, setConfidence] = useState(goal?.confidence ?? true);
  const [description, setDescription] = useState(goal?.description || '');
  const [loading, setLoading] = useState(false);

  // 当为每次打开时重置状态（如有必要可移到 useEffect 监听 open）

  const handleSave = async () => {
    if (!title.trim()) return;

    setLoading(true);
    try {
      const parsedTime = parseInt(totalTime, 10) || 0;

      if (goal) {
        // Edit mode
        await GoalService.update(goal.id, {
          title: title.trim(),
          description: description.trim() || undefined,
          total_estimated_duration: parsedTime,
          deadline: deadline || undefined,
          difficulty,
          confidence,
        });
      } else {
        // Create mode
        await GoalService.create({
          title: title.trim(),
          description: description.trim() || undefined,
          total_estimated_duration: parsedTime,
          deadline: deadline || undefined,
          difficulty,
          confidence,
        });

        // Clear form after create
        setTitle('');
        setTotalTime('300');
        setDeadline('');
        setDifficulty(1);
        setConfidence(true);
        setDescription('');
      }

      onOpenChange(false);
      onGoalSaved?.();
    } catch (err) {
      console.error('Failed to save goal:', err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[540px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5 pr-6">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-grape-soft text-grape-strong ring-1 ring-inset ring-grape/15">
              <Target className="size-[18px]" aria-hidden="true" />
            </span>
            <span className="min-w-0">{goal ? '编辑目标' : '设定长线目标'}</span>
          </DialogTitle>
          <DialogDescription>
            将庞大的挑战拆解成明确的里程碑，Pace 会帮你追踪进度与反馈。
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          {/* Title */}
          <div className="flex flex-col gap-2">
            <Label htmlFor="goal_title">目标名称</Label>
            <Input
              id="goal_title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：准备期中考试 / 完成阅读挑战"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            {/* Total Estimated Time */}
            <div className="flex flex-col gap-2">
              <Label htmlFor="total_time">总预算时长 (分钟)</Label>
              <Input
                id="total_time"
                type="number"
                inputMode="numeric"
                value={totalTime}
                onChange={(e) => setTotalTime(e.target.value)}
                placeholder="例如 300"
                min="0"
              />
            </div>
            {/* Deadline */}
            <div className="flex flex-col gap-2">
              <Label htmlFor="deadline">截止日期</Label>
              <Input
                id="deadline"
                type="date"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {/* Difficulty */}
            <div className="flex flex-col gap-2">
              <span id="goal-difficulty-label" className="text-sm font-medium text-foreground">
                主观难度
              </span>
              <div
                role="group"
                aria-labelledby="goal-difficulty-label"
                className="flex items-center gap-1.5"
              >
                {[1, 2, 3].map(level => (
                  <button
                    key={level}
                    type="button"
                    aria-pressed={difficulty === level}
                    aria-label={`难度 ${level} 星`}
                    onClick={() => setDifficulty(level)}
                    className={cn(
                      'flex h-11 flex-1 items-center justify-center gap-0.5 rounded-xl border text-sm font-semibold transition-colors duration-200 outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
                      difficulty === level
                        ? 'border-sun/30 bg-sun-soft text-sun-strong'
                        : 'border-border bg-card text-muted-foreground hover:bg-muted'
                    )}
                  >
                    {Array.from({ length: level }).map((_, index) => (
                      <Star
                        key={index}
                        aria-hidden="true"
                        className={cn(
                          'size-3',
                          difficulty === level ? 'fill-current' : 'fill-transparent'
                        )}
                      />
                    ))}
                  </button>
                ))}
              </div>
            </div>

            {/* Confidence */}
            <div className="flex flex-col gap-2">
              <span id="goal-confidence-label" className="text-sm font-medium text-foreground">
                起步信心度
              </span>
              <div
                role="group"
                aria-labelledby="goal-confidence-label"
                className="flex items-center gap-1.5"
              >
                <button
                  type="button"
                  aria-pressed={confidence}
                  onClick={() => setConfidence(true)}
                  className={cn(
                    'flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border text-sm font-semibold transition-colors duration-200 outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
                    confidence
                      ? 'border-mint/25 bg-mint-soft text-mint-strong'
                      : 'border-border bg-card text-muted-foreground hover:bg-muted'
                  )}
                >
                  <Smile className="size-4 shrink-0" aria-hidden="true" />
                  有把握
                </button>
                <button
                  type="button"
                  aria-pressed={!confidence}
                  onClick={() => setConfidence(false)}
                  className={cn(
                    'flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border text-sm font-semibold transition-colors duration-200 outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
                    !confidence
                      ? 'border-grape/20 bg-grape-soft text-grape-strong'
                      : 'border-border bg-card text-muted-foreground hover:bg-muted'
                  )}
                >
                  <Mountain className="size-4 shrink-0" aria-hidden="true" />
                  挑战大
                </button>
              </div>
            </div>
          </div>

          {/* Markdown Description */}
          <div className="flex flex-col gap-2">
            <Label htmlFor="goal_description" className="flex items-center gap-1.5">
              <PenLine className="size-4 text-grape-strong" aria-hidden="true" />
              项目说明与素材 (支持 Markdown)
            </Label>
            <MarkdownEditor
              id="goal_description"
              className="rounded-xl border-border bg-muted/30 focus-within:ring-grape/25"
              placeholder="详细的行动指南、参考资料链接、视频嵌入代码等，随时可点击下方按钮上传附件..."
              value={description}
              onValueChange={setDescription}
            />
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
            {loading ? '保存中...' : '保存目标'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}