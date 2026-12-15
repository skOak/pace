'use client';

import React, { useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { ImagePlus, Send, X, AlertCircle, Clock, CheckCircle2, MessageSquarePlus } from 'lucide-react';

interface FeedbackRecord {
  id: string | number;
  content: string;
  status: string;
  images?: string[];
  reply?: string;
  created_at: string;
}

export function FeedbackDialog({ open, onOpenChange }: { open: boolean, onOpenChange: (o: boolean) => void }) {
  const [content, setContent] = useState('');
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [previewUrls, setPreviewUrls] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [isQuotaExceeded, setIsQuotaExceeded] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [history, setHistory] = useState<FeedbackRecord[]>([]);
  const [activeTab, setActiveTab] = useState('new');
  const [zoomedImage, setZoomedImage] = useState<string | null>(null);
  
  const fileInputRef = useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (open) {
      setContent('');
      setSelectedFiles([]);
      setPreviewUrls([]);
      setErrorMsg('');
      setSuccessMsg('');
      setIsQuotaExceeded(false);
      setUploadProgress(0);
      setActiveTab('new');
      checkQuota();
      fetchHistory();
    }
  }, [open]);

  const fetchHistory = async () => {
    try {
      const res = await fetch('/api/feedbacks');
      if (res.ok) {
        const data = await res.json();
        setHistory(data.data || []);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const checkQuota = async () => {
    try {
      const res = await fetch('/api/feedbacks?action=check_quota');
      if (res.ok) {
        const data = await res.json();
        if (!data.canSubmit) {
          setIsQuotaExceeded(true);
          setErrorMsg(`您今日提交的反馈已达到上限 (${data.maxQuota}次)，请明日再试`);
        }
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const file = e.target.files[0];
      if (file.size > 2 * 1024 * 1024) {
        setErrorMsg('单张图片不能超过 2MB');
        return;
      }
      if (selectedFiles.length >= 3) {
        setErrorMsg('最多只能上传 3 张截图');
        return;
      }
      
      setSelectedFiles([...selectedFiles, file]);
      setPreviewUrls([...previewUrls, URL.createObjectURL(file)]);
    }
  };

  const removeImage = (index: number) => {
    setSelectedFiles(selectedFiles.filter((_, i) => i !== index));
    setPreviewUrls(previewUrls.filter((_, i) => i !== index));
  };

  const handleSubmit = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    if (!content.trim()) return setErrorMsg('请输入反馈内容');
    
    setLoading(true);
    setUploadProgress(0);
    try {
      // 1. Upload files to OSS first
      const uploadedImageUrls: string[] = [];
      for (let i = 0; i < selectedFiles.length; i++) {
        setUploadProgress(Math.floor((i / selectedFiles.length) * 50));
        const file = selectedFiles[i];
        
        // Get Pre-signed URL
        const presignRes = await fetch('/api/oss/upload-url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            filename: file.name,
            contentType: file.type,
            size: file.size,
            folder: 'feedbacks'
          })
        });
        
        const presignData = await presignRes.json();
        if (!presignRes.ok) {
           throw new Error(presignData.error || '上传凭证获取失败');
        }

        // Upload directly to OSS
        const uploadRes = await fetch(presignData.uploadUrl, {
          method: 'PUT',
          headers: {
            'Content-Type': file.type,
          },
          body: file
        });

        if (!uploadRes.ok) {
          throw new Error('上传云端失败');
        }

        uploadedImageUrls.push(presignData.fileUrl);
      }
      
      setUploadProgress(80);

      // 2. Submit Feedback ticket
      const res = await fetch('/api/feedbacks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content, images: uploadedImageUrls })
      });
      
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || '提交失败');
      } else {
        setUploadProgress(100);
        setSuccessMsg('反馈提交成功！感谢您的宝贵建议。');
        setTimeout(() => {
          onOpenChange(false);
        }, 1500);
      }
    } catch (e) {
      console.error(e);
      setErrorMsg(e instanceof Error ? e.message : '网络请求异常，请稍后重试');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="flex size-9 items-center justify-center rounded-xl bg-primary-soft text-primary-strong">
              <MessageSquarePlus className="size-[18px]" aria-hidden="true" />
            </span>
            意见与问题反馈
          </DialogTitle>
        </DialogHeader>
        
        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
            <TabsList className="grid w-full grid-cols-2 mb-4">
              <TabsTrigger value="new">提交反馈</TabsTrigger>
              <TabsTrigger value="history">历史记录</TabsTrigger>
            </TabsList>
            
            <TabsContent value="new" className="space-y-4 outline-none">
              {isQuotaExceeded && (
                <div className="flex items-start gap-2 rounded-xl border border-sun/20 bg-sun-soft p-3 text-sm text-sun-strong">
                  <AlertCircle className="size-5 shrink-0" aria-hidden="true" />
                  <span>{errorMsg}</span>
                </div>
              )}
              
              <div className="space-y-1">
                <Textarea 
                  placeholder="请输入您遇到的问题或功能建议，超管会在看到后第一时间处理..."
                  className="min-h-[150px] resize-none"
                  value={content}
                  onChange={e => setContent(e.target.value)}
                  disabled={loading || !!successMsg || isQuotaExceeded}
                />
              </div>

              <div className="flex justify-between items-end">
                <div className="flex flex-col gap-3">
                  <div className="flex gap-2 items-center flex-wrap">
                    {previewUrls.map((img, idx) => (
                      <div key={idx} className="relative size-20 overflow-hidden rounded-xl border border-border">
                        <img src={img} alt="upload preview" className="w-full h-full object-cover" />
                        <button 
                          onClick={() => removeImage(idx)}
                          className="absolute right-1 top-1 rounded-full bg-black/60 p-1 text-white opacity-0 transition-opacity group-hover:opacity-100 disabled:opacity-0"
                          disabled={loading || !!successMsg}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                    
                    {previewUrls.length < 3 && (
                      <button 
                        onClick={() => fileInputRef.current?.click()}
                        disabled={loading || !!successMsg || isQuotaExceeded}
                        className="flex size-20 flex-col items-center justify-center rounded-xl border-2 border-dashed border-border text-muted-foreground transition-all hover:border-primary/30 hover:bg-primary-soft/40 hover:text-primary-strong disabled:pointer-events-none disabled:opacity-50"
                      >
                        <ImagePlus className="w-6 h-6 mb-1" />
                        <span className="text-[10px]">添加截图</span>
                      </button>
                    )}
                    
                    <input 
                      type="file" 
                      accept="image/png, image/jpeg, image/gif, image/webp" 
                      ref={fileInputRef}
                      className="hidden" 
                      onChange={handleImagePick}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">最多可上传 3 张截图，单张限制 2MB 以内。</p>
                </div>
              </div>

              {!isQuotaExceeded && errorMsg && <p className="text-sm font-medium text-destructive">{errorMsg}</p>}
              {successMsg && <p className="flex items-center gap-1.5 text-sm font-medium text-mint-strong"><CheckCircle2 className="size-4" aria-hidden="true" />{successMsg}</p>}

              <div className="pt-2 flex justify-end gap-2">
                <Button variant="outline" onClick={() => onOpenChange(false)}>取消</Button>
                <Button 
                  onClick={handleSubmit} 
                  disabled={loading || !content.trim() || !!successMsg || isQuotaExceeded}
                  className="gap-2 min-w-[120px]"
                >
                  <Send className="w-4 h-4" /> 
                  {loading && uploadProgress < 80 ? `上传中 ${uploadProgress}%` : 
                   loading ? '正在提交...' : '提交工单'}
                </Button>
              </div>
            </TabsContent>

            <TabsContent value="history" className="outline-none h-[350px] overflow-y-auto pr-2 space-y-4">
              {history.length === 0 ? (
                 <div className="mt-12 flex h-full flex-col items-center justify-center gap-2 text-muted-foreground">
                   <AlertCircle className="w-8 h-8 opacity-20" />
                   <p className="text-sm font-medium">暂无历史提交的工单</p>
                 </div>
              ) : (
                history.map((fb) => (
                  <div key={fb.id} className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-muted/40 p-4 text-left">
                    <div className="flex justify-between items-start gap-2">
                      <div className="whitespace-pre-wrap text-sm text-foreground">{fb.content}</div>
                      <div className="shrink-0">
                        {fb.status === 'OPEN' ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-sun/25 bg-sun-soft px-2 py-0.5 text-xs font-semibold text-sun-strong">
                            <Clock className="w-3 h-3" /> 待处理
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full border border-mint/20 bg-mint-soft px-2 py-0.5 text-xs font-semibold text-mint-strong">
                            <CheckCircle2 className="w-3 h-3" /> 已解决
                          </span>
                        )}
                      </div>
                    </div>
                    {fb.images && fb.images.length > 0 && (
                      <div className="flex gap-2 flex-wrap">
                        {fb.images.map((img: string, i: number) => (
                           <img 
                             key={i} 
                             src={img} 
                             alt="附件" 
                             className="size-16 cursor-pointer rounded-xl border border-border object-cover transition-all hover:border-primary/40 hover:ring-2 hover:ring-primary/10"
                             onClick={() => setZoomedImage(img)}
                           />
                        ))}
                      </div>
                    )}
                    <span className="text-[10px] text-muted-foreground">
                      {new Date(fb.created_at).toLocaleString()}
                    </span>
                    {fb.reply && (
                      <div className="relative mt-2 rounded-xl border border-primary/15 bg-primary-soft p-3 text-sm">
                        <div className="absolute -top-1.5 left-4 size-3 rotate-45 border-l border-t border-primary/15 bg-primary-soft"></div>
                        <span className="mb-1 block text-xs font-bold text-primary-strong">官方回复</span>
                        <div className="whitespace-pre-wrap text-foreground">{fb.reply}</div>
                      </div>
                    )}
                  </div>
                ))
              )}
            </TabsContent>
          </Tabs>
          
          {/* Zoomed Image Overlay */}
          {zoomedImage && typeof document !== 'undefined' && createPortal(
            <div 
              className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-200 cursor-zoom-out"
              onClick={() => setZoomedImage(null)}
            >
               <button 
                 className="absolute top-4 right-4 text-white hover:text-gray-300 transition-colors p-2 bg-black/50 rounded-full cursor-pointer z-50"
                 onClick={(e) => { e.stopPropagation(); setZoomedImage(null); }}
               >
                 <X className="w-8 h-8" />
               </button>
               <img 
                 src={zoomedImage} 
                 alt="Enlarged feedback attachment" 
                 className="max-w-[95vw] max-h-[95vh] object-contain rounded-md shadow-2xl animate-in zoom-in-95 duration-200 cursor-default" 
                 onClick={(e) => e.stopPropagation()}
               />
            </div>,
            document.body
          )}
          
      </DialogContent>
    </Dialog>
  );
}
