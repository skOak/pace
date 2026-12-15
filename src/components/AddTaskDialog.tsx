'use client';

import { useState, useEffect, useRef } from 'react';
import { Plus, Camera, Image as ImageIcon, PenLine, ListPlus, Lightbulb, Sparkles } from 'lucide-react';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { TaskStatus, type Goal } from '@/lib/types';
import { TaskService } from '@/services/task-service';
import { StatsService } from '@/services/stats-service';
import { OcrService } from '@/services/ocr-service';
import { GoalService } from '@/services/goal-service';
import { ImageCropper } from '@/components/ImageCropper';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { MarkdownEditor } from '@/components/ui/markdown-editor';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useAuth } from '@/components/providers/AuthProvider';
import { QuotaExceededError } from '@/services/ocr-service';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface AddTaskDialogProps {
  onTaskAdded?: () => void;
  defaultStatus?: TaskStatus;
  defaultGoalId?: string;
}

export function AddTaskDialog({ onTaskAdded, defaultStatus = TaskStatus.PENDING, defaultGoalId }: AddTaskDialogProps) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [quotaDialogOpen, setQuotaDialogOpen] = useState(false);
  const [quotaDialogMessage, setQuotaDialogMessage] = useState('');
  const [title, setTitle] = useState('');
  const [estTime, setEstTime] = useState<string>('25');
  const [actTime, setActTime] = useState<string>('15');
  const [isSchoolDone, setIsSchoolDone] = useState(false);
  const [tags, setTags] = useState<string>('');
  const [frequentTags, setFrequentTags] = useState<string[]>([]);
  const [description, setDescription] = useState('');
  const [showDescription, setShowDescription] = useState(false);
  const [loading, setLoading] = useState(false);
  const [smartBufferSuggestion, setSmartBufferSuggestion] = useState<string | null>(null);
  
  // 批量添加状态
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

  const handleCropSave = async (base64Img: string) => {
    setIsProcessingOcr(true);
    try {
      const resultText = await OcrService.recognizeImage(base64Img, !!user);
      if (resultText && resultText.trim()) {
        setBatchText(prev => prev ? prev + '\n' + resultText : resultText);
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
      // 可选：在这里清理 url，但保持弹窗可能需要重新裁剪（此处假设成功或失败后重置）
      if (!cropperOpen && selectedImageUrl) {
        URL.revokeObjectURL(selectedImageUrl);
        setSelectedImageUrl('');
      }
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
    if (!batchText.trim()) return;

    setLoading(true);
    try {
      const initialLines = batchText.split('\n').map(l => l.trim()).filter(Boolean);
      const rawLines: string[] = [];
      
      // 预处理：将类似 "英:1.订卷..." 的合并写法拆分成 "英:" 和 "1.订卷..." 两行
      for (const l of initialLines) {
        const mixMatch = l.match(/^([a-zA-Z\u4e00-\u9fa5]{1,5}[:：])\s*([-*+]|\d+[.、]\s*.*)/);
        if (mixMatch) {
          rawLines.push(mixMatch[1]);
          rawLines.push(mixMatch[2]);
        } else {
          rawLines.push(l);
        }
      }

      const lines: string[] = [];
      const bulletRegex = /^(?:\[?(?:✓|v|√|✅|☑️|✔️|✔|校内完成)\]?)?\s*(?:[-*+]|\d+[.、])\s*(?:(?:✓|v|√|✅|☑️|✔️|✔)\s*)?$/i;
      const bulletPrefixRegex = /^(?:\[?(?:✓|v|√|✅|☑️|✔️|✔|校内完成)\]?)?\s*(?:[-*+]|\d+[.、])/i;

      for (let i = 0; i < rawLines.length; i++) {
        let line = rawLines[i];
        
        // 如果这行仅仅是个标号（如 "2." 或 "√ 2."），尝试合并下一行
        if (bulletRegex.test(line) && i + 1 < rawLines.length) {
          const nextLine = rawLines[i + 1];
          // 如果下一行不是一个新标号（也不是明确的组头），就合并，解决 OCR 换行断裂问题
          if (!bulletPrefixRegex.test(nextLine)) {
             line = line + ' ' + nextLine;
             i++;
          }
        }
        lines.push(line);
      }

      let currentGroupTag = '';

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const trimmed = line.trim();
        
        let rawTitle = trimmed;
        let groupTagToAdd = '';

        // 判断当前行是否为子任务 (支持 - 或 * 或 + 或数字如 1. 1、 开头，允许包含前的 √)
        const subTaskMatch = line.match(/^(\s*(?:\[?(?:✓|v|√|✅|☑️|✔️|✔|校内完成)\]?\s*)?)(?:[-*+]|\d+[.、])\s*(.*)/i);
        if (subTaskMatch) {
          rawTitle = subTaskMatch[1] + subTaskMatch[2];
          groupTagToAdd = currentGroupTag; // 继承上方科目
        } else {
          // 当前不是子任务，判定它是普通的独立任务(Format 1)，还是科目组Header(Format 2)
          let isGroupHeader = false;
          if (i + 1 < lines.length) {
            const nextLine = lines[i + 1];
            if (bulletPrefixRegex.test(nextLine)) {
              isGroupHeader = true;
            }
          }
          if (isGroupHeader) {
            // 解析Header可能自带的部分特殊符号（为了干净），一般就是纯文本，比如“语文”
            let headerName = trimmed.replace(/[:：\s]+$/, '');
            // 自动补全简略科目
            if (headerName === '语') headerName = '语文';
            if (headerName === '数') headerName = '数学';
            if (headerName === '英' || headerName === '外') headerName = '英语';
            
            currentGroupTag = headerName;
            continue; // 跳过，不创建任务
          } else {
            // 普通的第一种格式，清理掉先前的分组状态以防串连
            currentGroupTag = '';
          }
        }

        let isSchoolDone = false;
        let estTime = 25; // 默认时长
        let taskTags: string[] = [];
        let title = rawTitle;

        // 解析 [✓...] 或 ✓、√ 或 校内完成 (支持紧贴文本如 签字√)
        const schoolDoneRegex = /\[?(?:✓|v|√|✅|☑|☑️|✔️|✔|校内完成)\]?/i;
        const schoolDoneMatch = title.match(schoolDoneRegex) || title.match(/(?:^|\s)v(?:\s|$)/i);
        if (schoolDoneMatch) {
          isSchoolDone = true;
          // 全局移除所有相关符号，并特别处理可能残留的不可见 variation selector (\uFE0F)
          title = title.replace(/\[?(?:✓|√|✅|☑|☑️|✔️|✔|校内完成)\]?/gi, '').replace(/\uFE0F/g, '');
          title = title.replace(/(?:^|\s)v(?:\s|$)/gi, ' ');
        }

        // 解析 [xxm] 或 xxm 或 xx分钟
        const timeMatch = title.match(/\[(\d+)\s*m?\]/i) || title.match(/(?:^|\s)(\d+)(m|分钟)(?:\s|$)/i);
        if (timeMatch) {
          estTime = parseInt(timeMatch[1] || timeMatch[2], 10);
          title = title.replace(timeMatch[0], '');
        }

        // 解析 [#标签1,标签2] 或 #标签1,标签2 (支持紧贴任务名，支持逗号后跟空格如 #课内, 数学)
        const tagMatch = title.match(/\[#(.*?)\]/) || title.match(/#([^\s,，]+(?:[,，]\s*[^\s,，]+)*)/);
        if (tagMatch) {
          const tagStr = tagMatch[1] || tagMatch[2];
          taskTags = tagStr.split(/[,，\s;；]+/).map(t => t.trim()).filter(Boolean);
          title = title.replace(tagMatch[0], '');
        }

        // 追加分组大标签并去重
        if (groupTagToAdd && !taskTags.includes(groupTagToAdd)) {
          taskTags.push(groupTagToAdd);
        }

        // 追加弹窗顶部统一选择的额外全局标签并去重
        batchSelectedTags.forEach(btag => {
          if (!taskTags.includes(btag)) {
            taskTags.push(btag);
          }
        });

        title = title.replace(/\s+/g, ' ').trim();
        if (!title) continue;

        await TaskService.create({
          title,
          est_time: isSchoolDone ? 0 : estTime,
          act_time: isSchoolDone ? estTime : 0, // 校内完成将其解析的时长作为实际时长
          tags: taskTags,
          is_school_done: isSchoolDone,
          status: isSchoolDone ? TaskStatus.COMPLETED : defaultStatus,
          goal_id: selectedGoalId || undefined,
          is_session: !!selectedGoalId,
        });
      }

      setBatchText('');
      setBatchOpen(false);
      if (onTaskAdded) onTaskAdded();
    } catch (error) {
      console.error('Failed to parse batch tasks:', error);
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

      await TaskService.create({
        title: title.trim(),
        description: description.trim() || undefined,
        est_time: isSchoolDone ? 0 : (parseInt(estTime, 10) || 0),
        act_time: isSchoolDone ? (parseInt(actTime, 10) || 0) : 0,
        tags: tagArray,
        is_school_done: isSchoolDone,
        status: isSchoolDone ? TaskStatus.COMPLETED : defaultStatus,
        goal_id: selectedGoalId || undefined,
        is_session: !!selectedGoalId,
      });

      // 重置表单
      setTitle('');
      setEstTime('25');
      setActTime('15');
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
      console.error('Failed to create task:', error);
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
      <div className="fixed bottom-24 right-5 z-40 md:bottom-8 md:right-8">
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                className="size-14 rounded-full bg-gradient-to-br from-primary via-[#5b5bf0] to-grape text-white shadow-glow transition-transform duration-200 hover:scale-105 hover:shadow-[0_20px_46px_-14px_rgb(79_91_247/0.75)]"
                size="icon"
                aria-label="添加任务"
              />
            }
          >
            <Plus className="size-6" aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="end" sideOffset={14} className="w-56 p-2">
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
                <p className="text-sm font-semibold leading-tight">批量添加</p>
                <p className="text-[10px] font-medium text-muted-foreground">一次整理一整天</p>
              </div>
            </DropdownMenuItem>
            
            <DropdownMenuItem 
              className="min-h-12 gap-3 rounded-xl px-2.5"
              onClick={() => setOpen(true)}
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
      </div>

      {/* 批量添加弹窗 */}
      <Dialog open={batchOpen} onOpenChange={setBatchOpen}>
        <DialogContent className="sm:max-w-[560px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="flex size-9 items-center justify-center rounded-xl bg-grape-soft text-grape-strong">
                <ListPlus className="size-[18px]" aria-hidden="true" />
              </span>
              批量添加任务
            </DialogTitle>
            <DialogDescription className="pt-1">
              支持单行解析（空格分隔）或树状层级解析，自动识别时长 <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">45m</code>、标签 <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">#课内</code> 与完成符号 <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">✓</code>。
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            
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

            <div className="rounded-xl bg-primary-soft/60 p-2.5 text-[11px] leading-relaxed text-primary-strong">
              <p className="flex items-center gap-1.5 font-semibold">
                <Sparkles className="size-3.5" aria-hidden="true" /> 示例
              </p>
              <pre className="mt-1 whitespace-pre-wrap font-mono text-[11px] text-primary-strong/80">{"数学\n  - 练习册复习 45m ✓\n语文\n  - 阅读报纸 #阅读 30m\n  - 背诵 15m"}</pre>
            </div>

            <textarea
              className="flex min-h-[200px] w-full rounded-2xl border border-input bg-card px-3.5 py-3 text-[13px] leading-relaxed outline-none transition-all placeholder:text-muted-foreground/70 hover:border-primary/25 focus-visible:border-primary/60 focus-visible:ring-[3px] focus-visible:ring-primary/15 font-mono"
              placeholder={"数学\n  - 练习册复习 45m ✓\n语文\n  - 阅读报纸 #阅读 30m\n  - 背诵 15m"}
              value={batchText}
              onChange={(e) => setBatchText(e.target.value)}
              aria-label="批量任务文本"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBatchOpen(false)}>取消</Button>
            <Button onClick={handleBatchSave} disabled={loading || !batchText.trim()}>
              {loading ? '解析中…' : '确认批量生成'}
            </Button>
          </DialogFooter>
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
            录入一项新任务，它会自动排入你今天的节奏中。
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
          <div className="flex items-start gap-3 rounded-xl border border-border bg-muted/40 p-3">
            <input 
              type="checkbox" 
              id="is_school_done" 
              checked={isSchoolDone}
              onChange={(e) => setIsSchoolDone(e.target.checked)}
              className="mt-0.5 size-4 rounded border-input text-primary accent-[var(--primary)]"
            />
            <Label htmlFor="is_school_done" className="cursor-pointer font-medium leading-snug text-foreground">
              在校已完成
              <span className="mt-0.5 block text-[11px] font-normal text-muted-foreground">直接记为完成，不计入专注时长</span>
            </Label>
          </div>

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
              <Label htmlFor="act_time">实际用时（分钟）</Label>
              <Input
                id="act_time"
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
          <Button variant="outline" onClick={() => setOpen(false)}>取消</Button>
          <Button onClick={handleSave} disabled={loading || !title.trim()}>
            {loading ? '保存中…' : '保存任务'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <ImageCropper 
      open={cropperOpen} 
      onOpenChange={(open) => {
        if (!isProcessingOcr) setCropperOpen(open);
      }} 
      imageUrl={selectedImageUrl} 
      onCropSave={handleCropSave}
      isProcessing={isProcessingOcr}
    />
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
