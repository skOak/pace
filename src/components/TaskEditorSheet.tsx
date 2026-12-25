'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { MarkdownEditor } from '@/components/ui/markdown-editor';
import { useAuth } from '@/components/providers/AuthProvider';
import { TaskService } from '@/services/task-service';
import { GoalService } from '@/services/goal-service';
import { Task, TaskStatus, type Goal } from '@/lib/types';
import { Target, Star, ThumbsUp, Brain, Sparkles, Clock, CheckCircle2 } from 'lucide-react';
import { cn } from '@/lib/utils';

interface TaskEditorSheetProps {
  task: Task | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}

export function TaskEditorSheet({ task, open, onOpenChange, onSaved }: TaskEditorSheetProps) {
  const {space}=useAuth();
  const [title, setTitle] = useState('');
  const [estTime, setEstTime] = useState('');
  const [isSchoolDone, setIsSchoolDone] = useState(false);
  const [sign,setSign]=useState(false);
  const [tags, setTags] = useState('');
  const [difficulty, setDifficulty] = useState<number>(0);
  const [confidence, setConfidence] = useState<boolean | undefined>(undefined);
  const [description, setDescription] = useState('');
  const [loading, setLoading] = useState(false);
  const [goal, setGoal] = useState<Goal | null>(null);

  useEffect(() => {
    if (task && open) {
      setTitle(task.title || '');
      setEstTime(String(task.est_time || 0));
      setIsSchoolDone(task.is_school_done || false);
      setSign(!!task.study?.sign);
      setTags(task.tags ? task.tags.join(', ') : '');
      setDifficulty(task.difficulty || 0);
      setConfidence(task.confidence);
      setDescription(task.description || '');

      if (task.goal_id) {
        GoalService.getById(task.goal_id).then(g => setGoal(g || null));
      } else {
        setGoal(null);
      }
    }
  }, [task, open]);

  const handleSave = async () => {
    if (!task || !task.id) return;
    setLoading(true);
    try {
      await TaskService.update(task.id, {
        title: title.trim(),
        study:{...task.study,sign},
        est_time: isSchoolDone ? 0 : (parseInt(estTime, 10) || 0),
        is_school_done: isSchoolDone,
        tags: tags.split(/[,，\s;；]+/).map(t => t.trim()).filter(Boolean),
        difficulty: difficulty || undefined,
        confidence: confidence,
        description: description.trim(),
        status: isSchoolDone && task.status !== TaskStatus.COMPLETED ? TaskStatus.COMPLETED : task.status,
      });
      onSaved();
      onOpenChange(false);
    } catch (error) {
      console.error('保存任务失败:', error);
    } finally {
      setLoading(false);
    }
  };

  if (!task) return null;

  const statusLocked = !!space || task.status !== TaskStatus.PENDING;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="!max-w-none w-full sm:!w-[540px] z-[100] overflow-y-auto !px-0">
        <SheetHeader className="border-b border-border/70 px-6 pb-4 pt-5">
          <SheetTitle className="flex items-center gap-2">
            <span className="flex size-9 items-center justify-center rounded-xl bg-primary-soft text-primary-strong">
              <Sparkles className="size-[18px]" aria-hidden="true" />
            </span>
            编辑任务属性
          </SheetTitle>
          <SheetDescription>
            更新预估时间、难度与指引。首次修改耗时会留下认知快照，方便之后复盘偏差。
          </SheetDescription>
        </SheetHeader>

        <div className="grid gap-5 px-6 py-5">
          {goal && (
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-grape-soft/70 p-3.5 ring-1 ring-grape/15">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-grape text-white">
                  <Target className="size-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-grape-strong">所属长线目标</span>
                  <p className="truncate text-sm font-semibold text-foreground">{goal.title}</p>
                </div>
              </div>
              <Link
                href={`/goals/${goal.id}`}
                onClick={() => onOpenChange(false)}
                className="shrink-0 rounded-lg bg-card px-3 py-1.5 text-xs font-bold text-grape-strong ring-1 ring-grape/15 hover:bg-grape-soft"
              >
                查看目标
              </Link>
            </div>
          )}

          <div className="flex flex-col gap-2">
            <Label htmlFor="editor-title">任务名称</Label>
            <Input id="editor-title" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>

          <label className="flex min-h-11 items-center gap-3 font-semibold"><input className="size-5 accent-primary" type="checkbox" checked={sign} onChange={e=>setSign(e.target.checked)}/>完成后请家长签字</label>
          <div
            className={cn(
              'flex items-start gap-3 rounded-xl border p-3',
              statusLocked ? 'border-border bg-muted/40 opacity-80' : 'border-primary/15 bg-primary-soft/50'
            )}
          >
            <input
              type="checkbox"
              id="editor-school-done"
              checked={isSchoolDone}
              onChange={(e) => setIsSchoolDone(e.target.checked)}
              disabled={statusLocked}
              className="mt-0.5 size-4 rounded border-input text-primary accent-[var(--primary)]"
            />
            <div className="flex flex-col">
              <Label htmlFor="editor-school-done" className={cn('cursor-pointer font-medium', statusLocked && 'cursor-not-allowed')}>
                在校已完成（直接结项，不计时）
              </Label>
              {statusLocked && (
                <span className="mt-1 text-[11px] text-muted-foreground">任务已开始或归档，无法更改此项属性。</span>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="editor-est">预估时长（分钟）</Label>
            <div className="relative">
              <Clock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                id="editor-est"
                type="number"
                inputMode="numeric"
                value={estTime}
                onChange={(e) => setEstTime(e.target.value)}
                disabled={isSchoolDone || task.status === TaskStatus.COMPLETED}
                className="pl-9"
              />
            </div>
            <div className="rounded-xl bg-sun-soft/60 p-2.5 text-[11px] font-medium leading-relaxed text-sun-strong">
              {task.initial_estimated_duration !== undefined
                ? `初始快照时长：${task.initial_estimated_duration} 分钟。本次修改不会覆盖它。`
                : '这是你第一次预估，后续修改会以此为初始定锚并保留快照。'}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="editor-tags">标签（逗号 / 空格 / 分号分隔）</Label>
            <Input id="editor-tags" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="数学, 作业" />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-2 rounded-xl border border-border/70 bg-muted/30 p-3">
              <Label className="text-muted-foreground">难度评估</Label>
              <div className="flex h-10 items-center justify-center gap-1.5 rounded-lg bg-card ring-1 ring-border/70">
                {[1, 2, 3].map(level => (
                  <button
                    key={level}
                    type="button"
                    onClick={() => setDifficulty(difficulty === level ? 0 : level)}
                    aria-label={`难度 ${level} 星`}
                    aria-pressed={difficulty >= level}
                    className="flex size-9 items-center justify-center rounded-lg transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                  >
                    <Star
                      className={cn('size-5', difficulty >= level ? 'fill-sun text-sun' : 'text-border')}
                      aria-hidden="true"
                    />
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2 rounded-xl border border-border/70 bg-muted/30 p-3">
              <Label className="text-muted-foreground">信心指数</Label>
              <div className="flex h-10 items-center justify-center gap-2 rounded-lg bg-card ring-1 ring-border/70">
                <button
                  type="button"
                  onClick={() => setConfidence(confidence === true ? undefined : true)}
                  aria-label="成竹在胸"
                  aria-pressed={confidence === true}
                  className={cn(
                    'flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-semibold transition-colors',
                    confidence === true ? 'bg-mint-soft text-mint-strong' : 'text-muted-foreground hover:bg-muted'
                  )}
                >
                  <ThumbsUp className="size-3.5" aria-hidden="true" /> 有把握
                </button>
                <button
                  type="button"
                  onClick={() => setConfidence(confidence === false ? undefined : false)}
                  aria-label="需要思考"
                  aria-pressed={confidence === false}
                  className={cn(
                    'flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-semibold transition-colors',
                    confidence === false ? 'bg-sun-soft text-sun-strong' : 'text-muted-foreground hover:bg-muted'
                  )}
                >
                  <Brain className="size-3.5" aria-hidden="true" /> 要想想
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <Label className="flex items-center justify-between">
              <span>任务指引或富文本</span>
              <Badge variant="primary" size="sm" className="rounded-full">Markdown</Badge>
            </Label>
            <MarkdownEditor
              value={description}
              onValueChange={setDescription}
              className="font-mono text-sm leading-relaxed bg-card"
              placeholder="# 步骤 1&#10;&#10;可以粘贴 Markdown，或 B 站、YouTube 等外链，随时点击下方按钮上传附件。&#10;"
            />
          </div>
        </div>

        <div className="sticky bottom-0 flex justify-end gap-2 border-t border-border/70 bg-card/95 px-6 py-4 backdrop-blur">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>取消</Button>
          <Button onClick={handleSave} disabled={loading || !title.trim()}>
            {loading ? '保存中…' : (<><CheckCircle2 className="size-4" aria-hidden="true" /> 保存变更</>)}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}