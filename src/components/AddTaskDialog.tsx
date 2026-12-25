'use client';
import { FlexFields } from './FlexFields';
import { savePlan } from '@/services/flex-service';
import type { FlexSchedule } from '@/lib/types';
import { localDay } from '@/lib/day';

import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Camera, Image as ImageIcon, PenLine, ListPlus, Lightbulb } from 'lucide-react';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { TaskStatus, type Goal } from '@/lib/types';
import { TaskService } from '@/services/task-service';
import { StatsService } from '@/services/stats-service';
import { OcrService, QuotaExceededError } from '@/services/ocr-service';
import type { OcrProvider } from '@/lib/ocr-server';
import { GoalService } from '@/services/goal-service';
import { ImageCropper } from '@/components/ImageCropper';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { MarkdownEditor } from '@/components/ui/markdown-editor';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useAuth } from '@/components/providers/AuthProvider';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

import { db } from '@/lib/db';
import { parseHomework, validHomework, toTask, type Homework } from '@/lib/homework';
import { HomeworkReview } from './HomeworkReview';

interface AddTaskDialogProps {
  inline?: boolean;
  welcome?: HTMLElement|null;
  assign?: (rows: Homework[]) => Promise<void>;
  onTaskAdded?: () => void;
  defaultStatus?: TaskStatus;
  defaultGoalId?: string;
}

export function AddTaskDialog({ welcome, inline, assign, onTaskAdded, defaultStatus = TaskStatus.PENDING, defaultGoalId }: AddTaskDialogProps) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [quotaDialogOpen, setQuotaDialogOpen] = useState(false);
  const [quotaDialogMessage, setQuotaDialogMessage] = useState('');
  const [title, setTitle] = useState('');
  const [estTime, setEstTime] = useState<string>('25');
  const [actTime, setActTime] = useState<string>('');
  const [schedule,setSchedule]=useState<FlexSchedule>();
  const [saveError,setSaveError]=useState('');
  const [sign,setSign]=useState(false);
  const [isSchoolDone, setIsSchoolDone] = useState(false);
  const [tags, setTags] = useState<string>('');
  const [frequentTags, setFrequentTags] = useState<string[]>([]);
  const [description, setDescription] = useState('');
  const [showDescription, setShowDescription] = useState(false);
  const [loading, setLoading] = useState(false);
  const [smartBufferSuggestion, setSmartBufferSuggestion] = useState<string | null>(null);
  
  // 批量添加状态
  const [review, setReview] = useState<Homework[] | null>(null);
  const [batchError, setBatchError] = useState('');
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchText, setBatchText] = useState('');
  const [batchSelectedTags, setBatchSelectedTags] = useState<string[]>([]);
  const [tagInputText, setTagInputText] = useState('');

  // 关联目标状态
  const [activeGoals, setActiveGoals] = useState<Goal[]>([]);
  const [selectedGoalId, setSelectedGoalId] = useState<string>(defaultGoalId || '');

  // OCR 状态
  const [cropperOpen, setCropperOpen] = useState(false);
  const [selectedImageUrl, setSelectedImageUrl] = useState('');
  const [isProcessingOcr, setIsProcessingOcr] = useState(false);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 允许页面（如「今天」空状态）通过自定义事件唤起手填弹窗
  useEffect(() => {
    const openManual = () => setOpen(true);
    document.addEventListener('pace:add-task', openManual);
    return () => document.removeEventListener('pace:add-task', openManual);
  }, []);

  const handleImageSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const url = URL.createObjectURL(file);
      setSelectedImageUrl(url);
      setCropperOpen(true);
    }
    e.target.value = '';
  };

  const handleCropSave = async (base64Img: string, provider: OcrProvider) => {
    setIsProcessingOcr(true);
    try {
      const resultText = await OcrService.recognizeImage(base64Img, !!user, provider);
      if (resultText && resultText.trim()) {
        setBatchText(resultText);
        setReview(parseHomework(resultText, assign ? [] : await TaskService.getAll()));
        setBatchOpen(true);
        setCropperOpen(false);
      } else {
        alert('未识别到有效文本，请重试或检查图片是否清晰。');
      }
    } catch (e) {
      const err = e instanceof Error ? e : new Error(String(e));
      if (e instanceof QuotaExceededError || err.name === 'QuotaExceededError') {
        setQuotaDialogMessage(err.message);
        setQuotaDialogOpen(true);
      } else {
        alert(err.message || 'OCR 识别出错');
      }
    } finally {
      setIsProcessingOcr(false);

    }
  };
  const handleBatchTagClick = (tag: string) => {
    setBatchSelectedTags(prev => 
      prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]
    );
  };

  const handleTagInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // 忽略拼音输入法过程中的回车
    if (e.nativeEvent.isComposing) return;

    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      const val = tagInputText.trim().replace(/^#/, '');
      if (val) {
        const newTags = val.split(/[,，\s;；]+/).map(t => t.trim().replace(/^#/, '')).filter(Boolean);
        setBatchSelectedTags(prev => Array.from(new Set([...prev, ...newTags])));
      }
      setTagInputText('');
    } else if (e.key === 'Backspace' && tagInputText === '' && batchSelectedTags.length > 0) {
      setBatchSelectedTags(prev => prev.slice(0, -1));
    }
  };

  useEffect(() => {
    if (!batchOpen) {
      setReview(null);
      setSelectedImageUrl('');
      setBatchError('');
      setBatchSelectedTags([]);
      setTagInputText('');
      setBatchText('');
      setSelectedGoalId(defaultGoalId || '');
    }
  }, [batchOpen, defaultGoalId]);

  useEffect(() => {
    if (open || batchOpen) {
      TaskService.getAll().then(allTasks => {
        const counts: Record<string, number> = {};
        allTasks.forEach(task => {
          task.tags.forEach(t => {
            counts[t] = (counts[t] || 0) + 1;
          });
        });
        const sorted = Object.entries(counts)
          .sort((a, b) => b[1] - a[1])
          .map(([tag]) => tag)
          .slice(0, 8); // 取前8个最常用的
        setFrequentTags(sorted);
      });
      GoalService.getActiveGoals().then(goals => setActiveGoals(goals));
    }
  }, [open, batchOpen]);

  useEffect(() => () => { if (selectedImageUrl) URL.revokeObjectURL(selectedImageUrl); }, [selectedImageUrl]);

  // 当标签发生变化时，防抖检查 Smart Buffer
  useEffect(() => {
    if (!open || !tags) {
       setSmartBufferSuggestion(null);
       return;
    }
    const currentTags = tags.split(/[,，\s;；]+/).map(t => t.trim()).filter(Boolean);
    if (currentTags.length === 0) {
       setSmartBufferSuggestion(null);
       return;
    }
    
    const checkBuffer = async () => {
      for (const t of currentTags) {
        const result = await StatsService.checkSmartBuffer(t);
        if (result.active) {
           setSmartBufferSuggestion(`根据最近的记录，做 #${t} 通常比预估多花 ${result.extraMinutes} 分钟。要不要把这次的预估调长一点？`);
           return;
        }
      }
      setSmartBufferSuggestion(null);
    };

    const timer = setTimeout(() => {
       checkBuffer();
    }, 500);
    
    return () => clearTimeout(timer);
  }, [tags, open]);

  const handleTagClick = (t: string) => {
    const currentTags = tags.split(/[,，\s;；]+/).map(s => s.trim()).filter(Boolean);
    if (!currentTags.includes(t)) {
       setTags(currentTags.length > 0 ? `${tags}, ${t}` : t);
    }
  };

  const handleBatchSave = async () => {
    if (loading) return;
    setLoading(true);
    setBatchError('');
    try {
      if (!review) {
        const rows = parseHomework(batchText, assign ? [] : await TaskService.getAll(), batchSelectedTags);
        if (!rows.length) setBatchError('没有找到作业，请每行写一项。');
        else setReview(rows);
        return;
      }
      if (!review.length || !review.every(validHomework)) {
        setBatchError('请核对标题、标签和用时。分钟数需为 1 到 720 之间的整数，校内用时可留空。');
        return;
      }
      const clean = review.map(row=>({...row,tags:[...new Set(row.tags.filter(Boolean))]}));
      if (assign) await assign(clean);
      else await db.transaction('rw', [db.tasks, db.sync_queue], async () => {
        for (const row of clean) await TaskService.create(toTask(row, defaultStatus, selectedGoalId));
      });
      setBatchOpen(false);
      onTaskAdded?.();
    } catch (error) {
      setBatchError(error instanceof Error ? error.message : '保存失败，请重试。');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    if (!title.trim()) return;

    setLoading(true);
    try {
      const tagArray = tags
        .split(/[,，\s;；]+/)
        .map((t) => t.trim())
        .filter(Boolean);

      setSaveError('');
      if (isSchoolDone && actTime && (!Number.isInteger(Number(actTime)) || Number(actTime) < 1 || Number(actTime) > 1440))
        throw Error('校内用时可留空，填写时请输入 1 到 1440 之间的整数。');
      if(schedule) {
        if(schedule.end && schedule.end<localDay()) throw Error('请选择今天或之后的结束日期');
        await savePlan({title,minutes:Number(estTime),tags:tagArray,description:description.trim(),
          schedule:{...schedule,sign,goalId:selectedGoalId||undefined}});
      } else await TaskService.create({
        title: title.trim(),
        study:sign?{sign:true}:undefined,
        description: description.trim() || undefined,
        est_time: isSchoolDone ? 0 : (parseInt(estTime, 10) || 0),
        act_time: isSchoolDone ? Number(actTime) : 0,
        tags: tagArray,
        is_school_done: isSchoolDone,
        status: isSchoolDone ? TaskStatus.COMPLETED : defaultStatus,
        goal_id: selectedGoalId || undefined,
        is_session: !!selectedGoalId,
      });

      // 重置表单
      setSchedule(undefined);
      setSign(false);
      setTitle('');
      setEstTime('25');
      setActTime('');
      setIsSchoolDone(false);
      setTags('');
      setDescription('');
      setShowDescription(false);
      setSelectedGoalId(defaultGoalId || '');
      setOpen(false);

      // 通知父组件刷新
      if (onTaskAdded) {
        onTaskAdded();
      }
    } catch (error) {
      setSaveError(error instanceof Error?error.message:'保存失败，请重试');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      {/* 隐藏的文件上传与拍照输入框 */}
      <input 
        type="file" 
        accept="image/*" 
        capture="environment" 
        className="hidden" 
        ref={cameraInputRef} 
        onChange={handleImageSelected} 
      />
      <input 
        type="file" 
        accept="image/*" 
        className="hidden" 
        ref={fileInputRef} 
        onChange={handleImageSelected} 
      />

      {/* 悬浮操作枢纽 */}
      {welcome ? createPortal(<div className="desk-capture">
        <button onClick={()=>cameraInputRef.current?.click()}><Camera/>拍作业</button>
        <button onClick={()=>fileInputRef.current?.click()}><ImageIcon/>相册截图</button>
        <button onClick={()=>setBatchOpen(true)}><ListPlus/>粘贴备忘录</button>
        <button onClick={()=>setOpen(true)}><PenLine/>手动填写</button>
      </div>, welcome) : <div className={inline ? 'flex items-center gap-2' : 'fixed bottom-24 right-5 z-40 md:bottom-8 md:right-8'}>
        {inline && <Button variant="outline" className="min-h-11 rounded-2xl px-3" onClick={() => cameraInputRef.current?.click()}><Camera/>拍作业</Button>}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                className={inline ? "min-h-11 rounded-2xl px-3" : "size-14 rounded-full bg-gradient-to-br from-primary via-[#5b5bf0] to-grape text-white shadow-glow transition-transform duration-200 hover:scale-105 hover:shadow-[0_20px_46px_-14px_rgb(79_91_247/0.75)]"}
                size={inline ? "default" : "icon"}
                aria-label={inline ? "录入作业" : "添加任务"}
              />
            }
          >
            <Plus className="size-6" aria-hidden="true" />{inline && "录入"}
          </DropdownMenuTrigger>
          <DropdownMenuContent side={inline ? "bottom" : "top"} align="end" sideOffset={14} className="w-56 p-2">
            <DropdownMenuItem 
              className="min-h-12 gap-3 rounded-xl px-2.5"
              onClick={() => cameraInputRef.current?.click()}
            >
              <div className="flex size-9 items-center justify-center rounded-xl bg-primary-soft text-primary-strong">
                <Camera className="size-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold leading-tight">拍照录入</p>
                <p className="text-[10px] font-medium text-muted-foreground">识别作业清单</p>
              </div>
            </DropdownMenuItem>
            
            <DropdownMenuItem 
              className="min-h-12 gap-3 rounded-xl px-2.5"
              onClick={() => fileInputRef.current?.click()}
            >
              <div className="flex size-9 items-center justify-center rounded-xl bg-mint-soft text-mint-strong">
                <ImageIcon className="size-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold leading-tight">相册上传</p>
                <p className="text-[10px] font-medium text-muted-foreground">从截图里提取</p>
              </div>
            </DropdownMenuItem>
            
            <DropdownMenuItem 
              className="min-h-12 gap-3 rounded-xl px-2.5"
              onClick={() => setBatchOpen(true)}
            >
              <div className="flex size-9 items-center justify-center rounded-xl bg-grape-soft text-grape-strong">
                <ListPlus className="size-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold leading-tight">粘贴备忘录</p>
                <p className="text-[10px] font-medium text-muted-foreground">多行文字批量录入</p>
              </div>
            </DropdownMenuItem>
            
            <DropdownMenuItem 
              className="min-h-12 gap-3 rounded-xl px-2.5"
              onClick={() => assign ? setBatchOpen(true) : setOpen(true)}
            >
              <div className="flex size-9 items-center justify-center rounded-xl bg-coral-soft text-accent-strong">
                <PenLine className="size-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold leading-tight">手动填写</p>
                <p className="text-[10px] font-medium text-muted-foreground">写下一件具体的事</p>
              </div>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>}

      {/* 批量添加弹窗 */}
      <Dialog open={batchOpen} onOpenChange={v=>{if (!loading) setBatchOpen(v)}}>
        <DialogContent className="max-h-[90dvh] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-[610px] md:max-w-[min(94vw,912px)]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="flex size-9 items-center justify-center rounded-xl bg-grape-soft text-grape-strong">
                <ListPlus className="size-[18px]" aria-hidden="true" />
              </span>
              {review ? "核对作业" : "从备忘录录入"}
            </DialogTitle>
            <DialogDescription className="pt-1">
              {review ? '点选校内已完成的作业，核对页码和预计用时。' : '从备忘录粘贴或直接输入，每行一项。也可以写科目、分钟数和 ✓。'}
            </DialogDescription>
          </DialogHeader>
          <div className="overflow-y-auto overscroll-contain pr-1">
          {review ? <HomeworkReview rows={review} onChange={setReview} photo={selectedImageUrl} /> :
          <div className="grid gap-3 py-2">
            <textarea
              className="min-h-[180px] w-full rounded-2xl border border-input bg-card p-4 text-base"
              placeholder={"语文：\n1. 预习第14课 10分钟\n2. 背诵课文 ✓\n数学：练习册 P39"}
              value={batchText} onChange={e=>setBatchText(e.target.value)}
              aria-label="批量任务文本"
            />
            {!assign && <details><summary className="min-h-11 py-3 font-semibold">附加标签与关联目标</summary>
            {/* 批量应用全局标签输入框 */}
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-muted-foreground">该批次附加的全局标签（可选）</span>
              <div className="flex flex-wrap items-center gap-2 p-2 min-h-[44px] rounded-xl border border-input bg-card focus-within:border-primary/60 focus-within:ring-[3px] focus-within:ring-primary/15 transition-all">
                {batchSelectedTags.map((tag) => (
                  <span key={tag} className="flex items-center gap-1 px-2.5 py-1 text-xs bg-primary-soft text-primary-strong rounded-full font-semibold">
                    #{tag}
                    <button 
                      type="button" 
                      onClick={() => handleBatchTagClick(tag)} 
                      className="text-primary-strong/60 hover:text-primary-strong focus-visible:outline-none"
                      aria-label={`移除标签 ${tag}`}
                    >
                      ×
                    </button>
                  </span>
                ))}
                <input
                  type="text"
                  value={tagInputText}
                  onChange={e => setTagInputText(e.target.value)}
                  onKeyDown={handleTagInputKeyDown}
                  placeholder={batchSelectedTags.length === 0 ? "输入全局标签名后按回车…" : ""}
                  className="flex-1 min-w-[120px] bg-transparent outline-none text-sm placeholder:text-muted-foreground/70"
                />
              </div>

              {/* 常用标签补全推荐 */}
              {frequentTags.filter(t => !batchSelectedTags.includes(t)).length > 0 && (
                <div className="flex flex-wrap items-center gap-2 px-1 mt-0.5">
                  <span className="text-[10px] font-semibold text-muted-foreground">常用推荐</span>
                  {frequentTags.filter(t => !batchSelectedTags.includes(t)).slice(0, 5).map((tag) => (
                    <button
                      key={tag}
                      onClick={() => handleBatchTagClick(tag)}
                      className="px-2.5 py-1 text-[11px] font-medium rounded-full border border-dashed border-border bg-card text-muted-foreground hover:border-primary/30 hover:text-primary-strong transition-colors"
                    >
                      + {tag}
                    </button>
                  ))}
                </div>
              )}

              {/* 批量关联目标 */}
              {activeGoals.length > 0 && (
                <div className="flex flex-col gap-1.5 mt-1">
                  <span className="text-xs font-semibold text-muted-foreground">关联长线目标（可选）</span>
                  <select
                    value={selectedGoalId}
                    onChange={(e) => setSelectedGoalId(e.target.value)}
                    className="h-10 w-full rounded-xl border border-input bg-card px-3 text-sm outline-none focus-visible:border-primary/60 focus-visible:ring-[3px] focus-visible:ring-primary/15"
                  >
                    <option value="">-- 不关联 --</option>
                    {activeGoals.map(g => (
                      <option key={g.id} value={g.id}>{g.title}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            </details>}
          </div>}
          </div>
          <div>
          {batchError && <p role="alert" className="mb-4 text-destructive">{batchError}</p>}
          <DialogFooter>
            <Button className="min-h-11" variant="outline" disabled={loading} onClick={() => review ? setReview(null) : setBatchOpen(false)}>{review ? '返回原文' : '取消'}</Button>
            <Button className="min-h-11" onClick={handleBatchSave} disabled={loading || (review ? !review.length : !batchText.trim())}>
              {loading ? '处理中…' : !review ? '核对清单' : (assign ? '发给孩子' : '确认录入')+' · '+review.length+' 项'}
            </Button>
          </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      {/* 单个添加弹窗 */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[88dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="flex size-9 items-center justify-center rounded-xl bg-coral-soft text-accent-strong">
              <PenLine className="size-[18px]" aria-hidden="true" />
            </span>
            添加新任务
          </DialogTitle>
          <DialogDescription className="pt-1">
            {defaultStatus===TaskStatus.PENDING?'今天就做，或留在计划里自己选时间。':'存入收集箱，准备好时再安排。'}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor="title">任务名称</Label>
            <Input
              id="title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：完成数学试卷"
              className="col-span-3"
              autoFocus
            />
          </div>
          {defaultStatus===TaskStatus.PENDING && !isSchoolDone && <FlexFields allowToday value={schedule} onChange={setSchedule}/>}
          <label className="flex min-h-11 items-center gap-3 font-semibold"><input className="size-5 accent-primary" type="checkbox" checked={sign} onChange={e=>setSign(e.target.checked)}/>完成后请家长签字</label>
          {!schedule && <div className="flex items-start gap-3 rounded-xl border border-border bg-muted/40 p-3">
            <input 
              type="checkbox" 
              id="is_school_done" 
              checked={isSchoolDone}
              onChange={(e) => {
                setIsSchoolDone(e.target.checked);
                if (!e.target.checked) setActTime('');
              }}
              className="mt-0.5 size-4 rounded border-input text-primary accent-[var(--primary)]"
            />
            <Label htmlFor="is_school_done" className="cursor-pointer font-medium leading-snug text-foreground">
              在校已完成
              <span className="mt-0.5 block text-[11px] font-normal text-muted-foreground">直接记为完成，不计入专注时长</span>
            </Label>
          </div>}

          {!isSchoolDone ? (
            <div className="flex flex-col gap-2">
              <Label htmlFor="est_time">预估时长（分钟）</Label>
              <Input
                id="est_time"
                type="number"
                value={estTime}
                onChange={(e) => setEstTime(e.target.value)}
                className="col-span-3"
                min="1"
                max="1440"
                maxLength={4}
              />
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <Label htmlFor="act_time">校内用时（分钟，选填）</Label>
              <Input
                id="act_time"
                placeholder="不清楚可留空"
                type="number"
                value={actTime}
                onChange={(e) => setActTime(e.target.value)}
                className="col-span-3"
                min="1"
                max="1440"
                maxLength={4}
              />
            </div>
          )}
          <div className="flex flex-col gap-2">
            <Label htmlFor="tags">标签（逗号/空格/分号分隔）</Label>
            <Input
              id="tags"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="例如：数学,作业"
              className="col-span-3"
            />
            {frequentTags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-1">
                {frequentTags.map(tag => (
                  <button 
                    key={tag} 
                    type="button"
                    onClick={() => handleTagClick(tag)}
                    className="text-xs px-2.5 py-1 rounded-full bg-muted text-muted-foreground hover:bg-primary-soft hover:text-primary-strong border border-transparent transition-colors"
                  >
                    #{tag}
                  </button>
                ))}
              </div>
            )}
            {smartBufferSuggestion && (
              <div className="flex gap-2 text-sm text-sun-strong bg-sun-soft/80 border border-sun/20 p-3 rounded-xl mt-2 font-medium animate-in fade-in slide-in-from-top-1">
                <Lightbulb className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{smartBufferSuggestion}</span>
              </div>
            )}
          </div>

          {/* 关联长线目标 */}
          {activeGoals.length > 0 && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="goal_select">关联长线目标 (可选)</Label>
              <select
                id="goal_select"
                value={selectedGoalId}
                onChange={(e) => setSelectedGoalId(e.target.value)}
                className="h-10 w-full rounded-xl border border-input bg-card px-3 text-sm outline-none focus-visible:border-primary/60 focus-visible:ring-[3px] focus-visible:ring-primary/15"
              >
                <option value="">-- 不关联 --</option>
                {activeGoals.map(g => (
                  <option key={g.id} value={g.id}>{g.title}</option>
                ))}
              </select>
            </div>
          )}

          {/* 渐进式披露：详情（Markdown） */}
          {!showDescription ? (
            <button 
              type="button" 
              onClick={() => setShowDescription(true)}
              className="flex items-center gap-2 text-sm text-primary-strong hover:text-primary font-semibold w-fit mt-1 group transition-all"
            >
              <div className="w-7 h-7 rounded-full bg-primary-soft flex items-center justify-center group-hover:bg-primary/15 transition-colors">
                 <PenLine className="w-3.5 h-3.5" aria-hidden="true" />
              </div>
              添加任务指引或视频素材（可选）
            </button>
          ) : (
            <div className="flex flex-col gap-2 animate-in fade-in slide-in-from-top-2 mt-1">
              <Label htmlFor="description" className="flex items-center justify-between text-foreground">
                <span className="flex items-center gap-1.5"><PenLine className="w-4 h-4 text-primary" aria-hidden="true" /> 指南与素材（支持 Markdown）</span>
                <button type="button" onClick={() => { setShowDescription(false); setDescription(''); }} className="text-xs text-muted-foreground hover:text-destructive font-medium">
                  清空并收起
                </button>
              </Label>
              <MarkdownEditor
                id="description"
                className="bg-primary-soft/30"
                placeholder="例如：课本第15页阅读，或者粘贴学习视频链接... 随时点击下方上传附件。"
                value={description}
                onValueChange={setDescription}
              />
            </div>
          )}
        </div>
        <DialogFooter>
          {saveError&&<p role="alert" className="text-destructive">{saveError}</p>}
          <Button variant="outline" onClick={() => setOpen(false)}>取消</Button>
          <Button onClick={handleSave} disabled={loading || !title.trim()}>
            {loading ? '保存中…' : schedule?'保存计划':'保存任务'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    {cropperOpen && <ImageCropper
      loggedIn={!!user}
      onOpenChange={(open) => {
        if (!isProcessingOcr && !open) {
          setCropperOpen(false);
          setSelectedImageUrl('');
        }
      }}
      imageUrl={selectedImageUrl}
      onCropSave={handleCropSave}
      isProcessing={isProcessingOcr}
    />}
    <ConfirmDialog
      open={quotaDialogOpen}
      onOpenChange={setQuotaDialogOpen}
      title="识别额度不足"
      description={quotaDialogMessage || "普通用户的免费识别次数今日已经用尽。是否前往了解升级专业版？"}
      confirmText="了解专业版"
      cancelText="暂不需要"
      onConfirm={() => {
        // Here you can navigate to upgrade page.
        // For now, since no router is passed, and user asked to leave blank or navigate to /pro:
        window.location.href = '/settings';
      }}
    />
    </>
  );
}
