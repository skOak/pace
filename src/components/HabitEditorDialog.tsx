'use client';

import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { PenLine, Star, Repeat, Zap, Coffee, ShieldCheck, CircleHelp, Sparkles } from 'lucide-react';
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
import { HabitService } from '@/services/habit-service';
import type { HabitTemplate } from '@/lib/types';
import { cn } from '@/lib/utils';
import { TONE } from '@/lib/tones';

interface HabitEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  habit?: HabitTemplate | null;
  onSave: (habitId: string) => void;
}

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];
const MONTHDAYS = Array.from({ length: 31 }, (_, i) => i + 1);

export function HabitEditorDialog({ open, onOpenChange, habit, onSave }: HabitEditorDialogProps) {
  const [title, setTitle] = useState('');
  const [estTime, setEstTime] = useState<string>('25');
  const [tags, setTags] = useState('');

  const [frequencyType, setFrequencyType] = useState<'Weekly' | 'Monthly'>('Weekly');
  const [weeklyRule, setWeeklyRule] = useState<number[]>([1, 2, 3, 4, 5]);
  const [monthlyRule, setMonthlyRule] = useState<number[]>([1]);

  const [endType, setEndType] = useState<'never' | 'date' | 'occurrences'>('never');
  const [endDate, setEndDate] = useState<string>('');
  const [endOccurrences, setEndOccurrences] = useState<string>('10');

  const [status, setStatus] = useState<'active' | 'paused' | 'archived'>('active');
  const [description, setDescription] = useState('');
  const [showDescription, setShowDescription] = useState(false);
  const [difficulty, setDifficulty] = useState<number>(3);
  const [confidence, setConfidence] = useState<boolean>(true);

  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (open) {
      if (habit) {
        setTitle(habit.title);
        setEstTime(habit.estimated_duration.toString());
        setTags(habit.tags.join(', '));

        if (habit.frequency_type === 'Flexible') return;
        setFrequencyType(habit.frequency_type);
        if (habit.frequency_type === 'Weekly') {
          setWeeklyRule([...habit.frequency_rule]);
        } else {
          setMonthlyRule([...habit.frequency_rule]);
        }

        setEndType(habit.end_type || 'never');
        setEndDate(habit.end_date || '');
        setEndOccurrences(habit.end_occurrences ? habit.end_occurrences.toString() : '10');

        setStatus(habit.status || 'active');
        setDescription(habit.description || '');
        setShowDescription(!!habit.description);
        setDifficulty(habit.difficulty ?? 3);
        setConfidence(habit.confidence ?? true);
      } else {
        setTitle('');
        setEstTime('25');
        setTags('');
        setFrequencyType('Weekly');
        setWeeklyRule([1, 2, 3, 4, 5]);
        setMonthlyRule([1]);
        setEndType('never');
        setEndDate('');
        setEndOccurrences('10');
        setStatus('active');
        setDescription('');
        setShowDescription(false);
        setDifficulty(3);
        setConfidence(true);
      }
    }
  }, [open, habit]);

  const toggleRule = (val: number) => {
    if (frequencyType === 'Weekly') {
      setWeeklyRule(prev => prev.includes(val) ? prev.filter(v => v !== val) : [...prev, val].sort((a, b) => a - b));
    } else {
      setMonthlyRule(prev => prev.includes(val) ? prev.filter(v => v !== val) : [...prev, val].sort((a, b) => a - b));
    }
  };

  const setWeeklyPreset = (type: 'everyday' | 'schooldays' | 'weekends' | 'clear') => {
    if (type === 'everyday') setWeeklyRule([1, 2, 3, 4, 5, 6, 7]);
    if (type === 'schooldays') setWeeklyRule([1, 2, 3, 4, 5]);
    if (type === 'weekends') setWeeklyRule([6, 7]);
    if (type === 'clear') setWeeklyRule([]);
  };

  const getSummaryText = () => {
    const currentRule = frequencyType === 'Weekly' ? weeklyRule : monthlyRule;
    if (currentRule.length === 0) return '未选择任何日期，模板将不会自动生成任务';

    if (frequencyType === 'Weekly') {
      if (currentRule.length === 7) return '每天自动在“今天”生成任务';
      if (currentRule.join(',') === '1,2,3,4,5') return '每逢上学日 (周一至五) 自动生成';
      if (currentRule.join(',') === '6,7') return '每逢周末自动生成';

      const days = currentRule.map(d => WEEKDAYS[d - 1]).join(', ');
      return `每逢周 [${days}] 自动在“今天”生成任务`;
    } else {
      return `每月 [${currentRule.join(', ')}] 日自动在“今天”生成任务`;
    }
  };

  const handleSave = async () => {
    const currentRule = frequencyType === 'Weekly' ? weeklyRule : monthlyRule;
    if (!title.trim() || currentRule.length === 0) return;

    setLoading(true);
    try {
      const tagArray = tags.split(/[,，\s;；]+/).map(t => t.trim()).filter(Boolean);
      const estTimeNum = parseInt(estTime, 10) || 25;

      const habitData = {
        title: title.trim(),
        estimated_duration: estTimeNum,
        tags: tagArray,
        description: description.trim() || undefined,
        difficulty,
        confidence,
        frequency_type: frequencyType,
        frequency_rule: currentRule,
        end_type: endType,
        end_date: endType === 'date' ? endDate : undefined,
        end_occurrences: endType === 'occurrences' ? (parseInt(endOccurrences, 10) || 1) : undefined,
        status
      };

      if (habit) {
        await HabitService.update(habit.id, habitData);
        onSave(habit.id);
      } else {
        const newId = await HabitService.create(habitData);
        onSave(newId);
      }

      onOpenChange(false);
    } catch (e) {
      console.error('Failed to save habit', e);
    } finally {
      setLoading(false);
    }
  };

  const currentRule = frequencyType === 'Weekly' ? weeklyRule : monthlyRule;
  const pillBase = 'rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors';
  const segmentButton = 'flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5">
            <span className={cn('flex size-10 items-center justify-center rounded-2xl ring-1 ring-inset', TONE.mint.chip, TONE.mint.border)}>
              <Repeat className="size-5" aria-hidden="true" />
            </span>
            {habit ? '编辑习惯模板' : '创建习惯模板'}
          </DialogTitle>
          <DialogDescription>
            设定期望培养的习惯节奏，应用会在对应日期自动生成任务。
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="title">习惯名称</Label>
            <Input
              id="title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：背单词 50 个"
            />
          </div>

          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="flex flex-1 flex-col gap-2">
              <Label htmlFor="estTime">常规预估时长 (分钟)</Label>
              <Input
                id="estTime"
                type="number"
                value={estTime}
                onChange={(e) => setEstTime(e.target.value)}
                min="1"
                max="1440"
                className="tabular-nums"
              />
            </div>
            <div className="flex flex-1 flex-col gap-2">
              <Label htmlFor="tags">分类标签</Label>
              <Input
                id="tags"
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                placeholder="例如：英语, 课内"
              />
            </div>
          </div>

          <div className="flex flex-col gap-3 rounded-2xl bg-muted/50 p-3">
            <div className="flex items-center justify-between gap-3">
              <Label>重复规则</Label>
              <div className="flex rounded-xl bg-card p-1 ring-1 ring-border" role="group" aria-label="重复类型">
                <button
                  type="button"
                  aria-pressed={frequencyType === 'Weekly'}
                  className={cn(
                    segmentButton,
                    'focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none',
                    frequencyType === 'Weekly'
                      ? 'bg-primary text-primary-foreground shadow-[0_6px_14px_-8px_rgb(79_91_247/0.8)]'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                  onClick={() => setFrequencyType('Weekly')}
                >
                  按周
                </button>
                <button
                  type="button"
                  aria-pressed={frequencyType === 'Monthly'}
                  className={cn(
                    segmentButton,
                    'focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none',
                    frequencyType === 'Monthly'
                      ? 'bg-primary text-primary-foreground shadow-[0_6px_14px_-8px_rgb(79_91_247/0.8)]'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                  onClick={() => setFrequencyType('Monthly')}
                >
                  按月
                </button>
              </div>
            </div>

            {frequencyType === 'Weekly' ? (
              <div className="space-y-3">
                <div className="flex items-center gap-1">
                  {WEEKDAYS.map((day, idx) => {
                    const val = idx + 1;
                    const selected = weeklyRule.includes(val);
                    return (
                      <button
                        key={val}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => toggleRule(val)}
                        className={cn(
                          'h-11 min-w-0 flex-1 rounded-xl text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none',
                          selected
                            ? 'bg-primary text-primary-foreground shadow-[0_6px_14px_-8px_rgb(79_91_247/0.8)]'
                            : 'bg-card text-muted-foreground ring-1 ring-border ring-inset hover:bg-muted hover:text-foreground'
                        )}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button className={cn(pillBase, 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground')} onClick={() => setWeeklyPreset('everyday')}>每天</button>
                  <button className={cn(pillBase, 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground')} onClick={() => setWeeklyPreset('schooldays')}>上学日</button>
                  <button className={cn(pillBase, 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground')} onClick={() => setWeeklyPreset('weekends')}>周末</button>
                  <button className={cn(pillBase, 'ml-auto border-transparent text-muted-foreground/80 hover:bg-destructive-soft hover:text-destructive')} onClick={() => setWeeklyPreset('clear')}>清空</button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-7 gap-1.5">
                {MONTHDAYS.map(day => {
                  const selected = monthlyRule.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleRule(day)}
                      className={cn(
                        'flex h-9 items-center justify-center rounded-lg text-xs font-semibold tabular-nums transition-colors focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none',
                        selected
                          ? 'bg-primary text-primary-foreground shadow-[0_6px_14px_-8px_rgb(79_91_247/0.8)]'
                          : 'bg-card text-muted-foreground ring-1 ring-border ring-inset hover:bg-muted hover:text-foreground'
                      )}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            )}

            <p className={cn('flex items-start gap-2 rounded-xl px-3 py-2 text-xs font-medium', TONE.mint.soft, TONE.mint.softText)}>
              <Sparkles className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              {getSummaryText()}
            </p>
          </div>

          <div className="flex flex-col gap-2 border-t border-border/70 pt-4">
            <Label>结束重复</Label>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                aria-pressed={endType === 'never'}
                className={cn(
                  pillBase,
                  endType === 'never'
                    ? 'border-primary bg-primary-soft text-primary-strong'
                    : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
                )}
                onClick={() => setEndType('never')}
              >
                一直重复
              </button>
              <button
                type="button"
                aria-pressed={endType === 'date'}
                className={cn(
                  pillBase,
                  endType === 'date'
                    ? 'border-primary bg-primary-soft text-primary-strong'
                    : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
                )}
                onClick={() => setEndType('date')}
              >
                按日期结束
              </button>
              <button
                type="button"
                aria-pressed={endType === 'occurrences'}
                className={cn(
                  pillBase,
                  endType === 'occurrences'
                    ? 'border-primary bg-primary-soft text-primary-strong'
                    : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
                )}
                onClick={() => setEndType('occurrences')}
              >
                按次数结束
              </button>
            </div>
            {endType === 'date' && (
              <div className="mt-1 animate-in fade-in slide-in-from-top-1">
                <Input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full sm:w-1/2"
                />
              </div>
            )}
            {endType === 'occurrences' && (
              <div className="mt-1 flex items-center gap-2 animate-in fade-in slide-in-from-top-1">
                <span className="text-sm text-muted-foreground">共重复</span>
                <Input
                  type="number"
                  value={endOccurrences}
                  onChange={(e) => setEndOccurrences(e.target.value)}
                  className="w-20 tabular-nums"
                  min="1"
                />
                <span className="text-sm text-muted-foreground">次后结束</span>
              </div>
            )}
          </div>

          {/* 选项组：难度与信心 */}
          <div className="flex flex-wrap items-end justify-between gap-4 border-t border-border/70 pt-4">
            <div className="flex flex-col gap-2">
              <Label>任务难度指数</Label>
              <div className="flex gap-1.5">
                {[1, 2, 3, 4, 5].map((level) => (
                  <button
                    key={level}
                    type="button"
                    aria-label={`难度 ${level} 星`}
                    aria-pressed={difficulty === level}
                    onClick={() => setDifficulty(level)}
                    className={cn(
                      'flex size-8 items-center justify-center rounded-full border transition-colors focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none',
                      difficulty >= level
                        ? 'border-sun/40 bg-sun-soft text-sun-strong'
                        : 'border-border bg-muted text-muted-foreground/50 hover:text-muted-foreground'
                    )}
                  >
                    <Star className={cn('size-4', difficulty >= level && 'fill-current')} aria-hidden="true" />
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <Label>信心指标</Label>
              <button
                type="button"
                aria-pressed={confidence}
                onClick={() => setConfidence(!confidence)}
                className={cn(
                  'flex h-9 items-center justify-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none',
                  confidence
                    ? 'border-mint/30 bg-mint-soft text-mint-strong'
                    : 'border-sun/30 bg-sun-soft text-sun-strong hover:bg-sun/20'
                )}
              >
                {confidence ? <ShieldCheck className="size-4" aria-hidden="true" /> : <CircleHelp className="size-4" aria-hidden="true" />}
                {confidence ? '成竹在胸' : '需要反思'}
              </button>
            </div>
          </div>

          {/* 渐进式披露：详情（Markdown） */}
          {!showDescription ? (
            <button
              type="button"
              onClick={() => setShowDescription(true)}
              className="group flex w-fit items-center gap-2 rounded-xl text-sm font-semibold text-primary-strong transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
            >
              <span className="flex size-7 items-center justify-center rounded-lg bg-primary-soft text-primary-strong transition-colors group-hover:bg-primary/15">
                <PenLine className="size-3.5" aria-hidden="true" />
              </span>
              添加习惯详情指引或视频素材 (可选)
            </button>
          ) : (
            <div className="mt-1 flex flex-col gap-2 animate-in fade-in slide-in-from-top-2">
              <Label htmlFor="description" className="flex items-center justify-between text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <PenLine className="size-4 text-primary-strong" aria-hidden="true" /> 指南与素材 (Markdown)
                </span>
                <button
                  type="button"
                  onClick={() => { setShowDescription(false); setDescription(''); }}
                  className="text-xs font-medium text-muted-foreground hover:text-destructive"
                >
                  清空并收起
                </button>
              </Label>
              <MarkdownEditor
                id="description"
                className="rounded-xl border-border bg-muted/30 focus-within:ring-primary/25"
                placeholder="例如：每日打卡动作要点，支持贴入 B 站视频链接、随时可点击下方按钮上传附件..."
                value={description}
                onValueChange={setDescription}
              />
            </div>
          )}

          {habit && (
            <div className="flex flex-col gap-2 border-t border-border/70 pt-4">
              <Label>执行状态</Label>
              <div className="flex w-fit rounded-xl bg-muted p-1 ring-1 ring-border" role="group" aria-label="执行状态">
                <button
                  type="button"
                  aria-pressed={status === 'active'}
                  onClick={() => setStatus('active')}
                  className={cn(
                    'flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none',
                    status === 'active' ? 'bg-card text-mint-strong shadow-soft' : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  <Zap className="size-3.5" aria-hidden="true" />
                  激活中
                </button>
                <button
                  type="button"
                  aria-pressed={status === 'paused'}
                  onClick={() => setStatus('paused')}
                  className={cn(
                    'flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none',
                    status === 'paused' ? 'bg-card text-sun-strong shadow-soft' : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  <Coffee className="size-3.5" aria-hidden="true" />
                  临时放假
                </button>
              </div>
              <p className="text-xs text-muted-foreground">
                {status === 'active'
                  ? '系统将根据规则为你自动生成打卡任务。'
                  : '放假期间，该习惯将暂停自动生成任务，历史数据仍会保留。'}
              </p>
            </div>
          )}
        </div>

        <DialogFooter className="flex w-full items-center justify-end gap-2">
          <Button variant="outline" className="h-11 w-full sm:h-10 sm:w-auto" onClick={() => onOpenChange(false)}>取消</Button>
          <Button
            className="h-11 w-full bg-mint-strong text-white shadow-[0_10px_24px_-12px_rgb(16_201_167/0.7)] hover:brightness-95 sm:h-10 sm:w-auto"
            onClick={handleSave}
            disabled={loading || !title.trim() || currentRule.length === 0}
          >
            {loading ? '保存中...' : '保存习惯'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}