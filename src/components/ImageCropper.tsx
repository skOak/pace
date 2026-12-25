import React, { useEffect, useState, useRef } from 'react';
import ReactCrop, { type PercentCrop, convertToPixelCrop } from 'react-image-crop';
import 'react-image-crop/dist/ReactCrop.css';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from '@/components/ui/dialog';
import { OcrService } from '@/services/ocr-service';
import type { OcrPolicy, OcrProvider } from '@/lib/ocr-server';

interface ImageCropperProps {
  loggedIn: boolean;
  onOpenChange: (open: boolean) => void;
  imageUrl: string;
  onCropSave: (base64Image: string, provider: OcrProvider) => void;
  isProcessing: boolean;
}

export function ImageCropper({
  loggedIn,
  onOpenChange,
  imageUrl,
  onCropSave,
  isProcessing,
}: ImageCropperProps) {
  const [crop, setCrop] = useState<PercentCrop>();
  const imgRef = useRef<HTMLImageElement>(null);
  const [policy, setPolicy] = useState<OcrPolicy>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    OcrService.policy().then(setPolicy, () => setFailed(true));
  }, []);

  const needsLogin = !loggedIn && policy && !policy.allowGuests;
  const hint = failed
    ? '无法确认识别方式，请检查网络或服务配置后重新打开图片。'
    : !policy
      ? '正在确认识别方式…'
      : needsLogin
        ? '请先登录，才能用 Mac 识别作业。'
        : policy.provider === 'vision'
          ? '选中区域将发送到 Mac 上的 Apple Vision，识别失败也不会转发到腾讯云。'
          : '选中区域将上传到腾讯云识别。请先裁掉姓名等无关信息。';

  function generateCroppedImage() {
    const image = imgRef.current;
    if (!crop || !image || !policy || isProcessing || needsLogin) return;
    // Convert from percentages at confirmation time so a resize cannot change the selected area.
    const rect = convertToPixelCrop(crop, image.naturalWidth, image.naturalHeight);
    if (rect.width < 1 || rect.height < 1) return;
    const canvas = document.createElement('canvas');
    const ratio = Math.min(1, 1500 / Math.max(rect.width, rect.height));
    canvas.width = Math.max(1, Math.round(rect.width * ratio));
    canvas.height = Math.max(1, Math.round(rect.height * ratio));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, rect.x, rect.y, rect.width, rect.height, 0, 0, canvas.width, canvas.height);
    onCropSave(canvas.toDataURL('image/jpeg', 0.85), policy.provider);
  }

  return (
    <Dialog open onOpenChange={isProcessing ? undefined : onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[95dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>裁剪作业内容</DialogTitle>
          <DialogDescription aria-live="polite">{hint}</DialogDescription>
        </DialogHeader>
        <div className="flex items-center justify-center overflow-hidden bg-gray-50 rounded-lg p-2">
          <ReactCrop crop={crop} onChange={(_, percent) => setCrop(percent)} disabled={isProcessing}>
            {/* eslint-disable-next-line @next/next/no-img-element -- Crop the local blob without an image server. */}
            <img
              ref={imgRef}
              alt="待裁切图片"
              src={imageUrl}
              className="max-h-[min(55vh,calc(95dvh-220px))] max-w-full object-contain"
              onLoad={() => setCrop({ unit: '%', width: 100, height: 100, x: 0, y: 0 })}
            />
          </ReactCrop>
        </div>
        <DialogFooter>
          <Button
            className="min-h-11"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isProcessing}
          >
            取消
          </Button>
          <Button
            className="min-h-11"
            onClick={generateCroppedImage}
            disabled={isProcessing || !policy || needsLogin || !crop?.width || !crop?.height}
          >
            {isProcessing
              ? '识别中…'
              : !policy
                ? '确认识别'
                : policy.provider === 'vision'
                  ? '用 Mac 识别'
                  : '上传到腾讯云识别'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
