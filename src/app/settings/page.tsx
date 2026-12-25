'use client';

import { useState, useRef, useEffect } from 'react';
import { DataService } from '@/services/data-service';
import { SettingsService } from '@/services/settings-service';
import { OcrService } from '@/services/ocr-service';
import type { OcrPolicy } from '@/lib/ocr-server';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { PageHeader } from '@/components/app/page-header';
import {
  AlertTriangle,
  CheckCircle2,
  DatabaseBackup,
  Download,
  Image as ImageIcon,
  KeyRound,
  Settings,
  ShieldAlert,
  Upload,
  UserRound,
} from 'lucide-react';
import { AvatarCropper } from '@/components/AvatarCropper';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useAuth } from '@/components/providers/AuthProvider';

export default function SettingsPage() {
  const { user,homeOrigin } = useAuth();
  const [importing, setImporting] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [noticeMsg, setNoticeMsg] = useState('');

  // 个人资料状态
  const [profileName, setProfileName] = useState('');
  const [profileAvatar, setProfileAvatar] = useState('');
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [saveProfileSuccess, setSaveProfileSuccess] = useState(false);

  // Cropper 状态
  const [cropperOpen, setCropperOpen] = useState(false);
  const [cropperImageUrl, setCropperImageUrl] = useState('');

  // OCR 设置状态
  const [ocrPolicy, setOcrPolicy] = useState<OcrPolicy | null>();
  const [ocrSecretId, setOcrSecretId] = useState('');
  const [ocrSecretKey, setOcrSecretKey] = useState('');
  const [savingOcr, setSavingOcr] = useState(false);
  const [saveOcrSuccess, setSaveOcrSuccess] = useState(false);

  useEffect(() => {
    OcrService.policy().then(setOcrPolicy, () => setOcrPolicy(null));
    const loadSettings = async () => {
      try {
        const sid = await SettingsService.getSecure('ocr_secret_id');
        const skey = await SettingsService.getSecure('ocr_secret_key');
        if (sid) setOcrSecretId(sid);
        if (skey) setOcrSecretKey(skey);

        const profile = await SettingsService.getProfile();
        if (profile) {
          setProfileName(profile.name || '');
          setProfileAvatar(profile.avatar || '');
        }
      } finally {
        // 加载完成后再渲染输入框，避免先闪一下占位文字
        setProfileLoaded(true);
      }
    };
    loadSettings();
  }, []);

  const handleSaveProfile = async () => {
    setSavingProfile(true);
    setSaveProfileSuccess(false);
    try {
      let finalAvatarUrl = profileAvatar;

      // 如果属于内嵌的 Base64 产物且处于登录态，发起安全的直传拦截
      if (user && !homeOrigin && profileAvatar.startsWith('data:')) {
        try {
          const res = await fetch(profileAvatar);
          const blob = await res.blob();
          const file = new File([blob], 'avatar.webp', { type: 'image/webp' });

          const presignRes = await fetch('/api/oss/upload-url', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              filename: file.name,
              contentType: file.type,
              size: file.size,
              folder: 'avatars'
            })
          });

          if (presignRes.ok) {
            const { uploadUrl, fileUrl } = await presignRes.json();
            const uploadRes = await fetch(uploadUrl, {
              method: 'PUT',
              body: file,
              headers: { 'Content-Type': file.type }
            });
            if (uploadRes.ok) {
              finalAvatarUrl = fileUrl;
              setProfileAvatar(fileUrl);
            }
          }
        } catch (ossError) {
          console.warn('OSS 直传头像失败，降级保存本地 Base64:', ossError);
        }
      }

      await SettingsService.setProfile(profileName, finalAvatarUrl);
      // 派发自定义全局事件，使得 Sidebar 能够立刻监听到最新的资料并刷新
      window.dispatchEvent(new Event('pace_profile_updated'));

      // 如果当前是登录状态，执行上行链路同步：将最新资料推送到云端数据库
      if (user) {
        const result = await fetch('/api/auth/me', {
          method: 'PATCH',
          body: JSON.stringify({ account:user.uid, nickname: profileName, avatar: finalAvatarUrl }),
          headers: { 'Content-Type': 'application/json' }
        });
        if(!result.ok) throw Error('账号资料同步失败');
      }

      setSaveProfileSuccess(true);
      setTimeout(() => setSaveProfileSuccess(false), 3000);
    } catch (e) {
      console.error('保存资料报错', e);
      setNoticeMsg('保存失败，请检查或重试');
    } finally {
      setSavingProfile(false);
    }
  };

  const onAvatarFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const file = e.target.files[0];
      const imageUrl = URL.createObjectURL(file);
      setCropperImageUrl(imageUrl);
      setCropperOpen(true);
    }
    e.target.value = '';
  };

  const handleCropSave = (base64Image: string) => {
    setProfileAvatar(base64Image);
    setCropperOpen(false);
  };

  const handleSaveOcrSettings = async () => {
    setSavingOcr(true);
    setSaveOcrSuccess(false);
    try {
      await SettingsService.setSecure('ocr_secret_id', ocrSecretId);
      await SettingsService.setSecure('ocr_secret_key', ocrSecretKey);
      setSaveOcrSuccess(true);
      setTimeout(() => setSaveOcrSuccess(false), 3000);
    } catch (e) {
      console.error('保存 OCR 设置报错', e);
      setNoticeMsg('保存失败，请验证环境或重试');
    } finally {
      setSavingOcr(false);
    }
  };

  const handleExport = async () => {
    try {
      await DataService.downloadExportFile();
    } catch (error) {
      console.error('导出失败:', error);
      setNoticeMsg('导出备份失败');
    }
  };

  const [confirmImportOpen, setConfirmImportOpen] = useState(false);
  const [pendingImportFile, setPendingImportFile] = useState<File | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setPendingImportFile(file);
    setConfirmImportOpen(true);
    e.target.value = '';
  };

  const handleConfirmImport = async () => {
    if (!pendingImportFile) return;
    setImporting(true);
    try {
      const text = await pendingImportFile.text();
      await DataService.importData(text);
      window.location.href = '/'; // 恢复后刷新到首页
    } catch (error) {
      console.error('导入失败:', error);
      setNoticeMsg('恢复备份失败，请检查文件格式是否正确。');
    } finally {
      setImporting(false);
      setPendingImportFile(null);
    }
  };

  return (
    <div className="space-y-6 pb-24 md:space-y-8">
      <PageHeader
        icon={Settings}
        tone="sky"
        eyebrow="Settings"
        title="设置"
        subtitle="管理个人资料、数据备份与本地偏好。所有数据默认只保存在你的浏览器中。"
      />

      <div className="grid gap-4 md:gap-6">
        {/* 个人资料 */}
        <Card>
          <CardHeader>
            <div className="flex items-start gap-2.5">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sky-soft text-sky-strong">
                <UserRound className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <CardTitle>个人资料</CardTitle>
                <CardDescription>
                  设置你在 Pace 中被称呼的名字，并上传一个圆形头像，增加应用互动沉浸感。
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {!profileLoaded ? (
              <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:gap-6" aria-busy="true" aria-label="正在加载个人资料">
                <Skeleton className="size-24 shrink-0 rounded-full" />
                <div className="w-full max-w-md space-y-3">
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-11 w-full rounded-xl" />
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:gap-6">
                {/* 头像 */}
                <div className="flex shrink-0 flex-col items-center gap-2">
                  <button
                    type="button"
                    onClick={() => avatarInputRef.current?.click()}
                    aria-label="更换头像"
                    className="group relative size-24 shrink-0 overflow-hidden rounded-full border-2 border-dashed border-border bg-muted shadow-soft transition-colors hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                  >
                    {profileAvatar ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={profileAvatar} alt="当前头像" className="size-full object-cover" />
                    ) : profileName.trim() ? (
                      <span className="flex size-full items-center justify-center font-display text-2xl font-extrabold text-muted-foreground">
                        {profileName.trim().charAt(0)}
                      </span>
                    ) : (
                      <ImageIcon className="mx-auto size-8 text-muted-foreground" aria-hidden="true" />
                    )}
                    <span className="absolute inset-0 flex items-center justify-center bg-foreground/45 text-xs font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                      更换
                    </span>
                  </button>
                  <span className="text-[11px] text-muted-foreground">点击更换头像</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="absolute size-0 opacity-0"
                    ref={avatarInputRef}
                    onChange={onAvatarFileChange}
                    tabIndex={-1}
                    aria-hidden="true"
                  />
                </div>

                {/* 昵称 */}
                <div className="w-full max-w-md min-w-0 space-y-2">
                  <Label htmlFor="profileName">怎么称呼您？</Label>
                  <Input
                    id="profileName"
                    placeholder="例如：小步（最多 10 个字符）"
                    maxLength={10}
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                    className="h-11"
                  />
                  {user?.email && (
                    <p className="text-xs text-muted-foreground">
                      {homeOrigin?'家庭账号':'当前云端账号'} · {user.email}
                    </p>
                  )}
                </div>
              </div>
            )}
          </CardContent>
          <CardFooter className="flex-wrap gap-3 px-5 py-4">
            <Button onClick={handleSaveProfile} disabled={savingProfile || !profileLoaded} className="h-11 px-5">
              {savingProfile ? '保存中...' : '保存个性化资料'}
            </Button>
            <span aria-live="polite" className="text-sm font-medium">
              {saveProfileSuccess && (
                <span className="inline-flex animate-in fade-in items-center gap-1.5 text-mint-strong">
                  <CheckCircle2 className="size-4" aria-hidden="true" />
                  资料已更新生效
                </span>
              )}
            </span>
          </CardFooter>
        </Card>

        {/* 数据备份与恢复 */}
        <Card>
          <CardHeader>
            <div className="flex items-start gap-2.5">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-mint-soft text-mint-strong">
                <DatabaseBackup className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <CardTitle>数据备份与恢复</CardTitle>
                <CardDescription>
                  将你的所有任务和历史记录导出为本地文件，或从备份文件中恢复。Pace 的数据默认仅保存在你的浏览器中。
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-col gap-3 rounded-xl border border-border/70 bg-muted/40 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h4 className="text-sm font-semibold text-foreground">导出数据备份</h4>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  生成一份包含全部任务、专注历史与配置的 JSON 文件，便于跨设备迁移或存档。
                </p>
              </div>
              <Button onClick={handleExport} variant="secondary" className="h-11 w-full shrink-0 px-4 sm:w-auto">
                <Download className="size-4" aria-hidden="true" />
                导出数据备份
              </Button>
            </div>

            <div className="flex flex-col gap-3 rounded-xl border border-border/70 bg-muted/40 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h4 className="text-sm font-semibold text-foreground">导入数据恢复</h4>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  选择一份之前导出的 JSON 备份，用它覆盖当前浏览器里的全部数据。
                </p>
              </div>
              <div className="shrink-0 sm:w-auto">
                <input
                  type="file"
                  accept=".json"
                  className="hidden"
                  ref={fileInputRef}
                  onChange={handleFileChange}
                />
                <Button
                  variant="destructive-soft"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-11 w-full px-4 sm:w-auto"
                  disabled={importing || !!(homeOrigin && user)}
                >
                  <Upload className="size-4" aria-hidden="true" />
                  {homeOrigin && user ? '请到家庭页导入作业' : importing ? '恢复中...' : '导入数据恢复'}
                </Button>
              </div>
            </div>

            <div className="flex gap-2.5 rounded-xl border border-sun/25 bg-sun-soft p-3.5 text-xs leading-relaxed text-sun-strong">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <div className="space-y-1">
                <p>
                  导入备份会<b className="font-bold">永久覆盖</b>当前浏览器中的所有 Pace 数据，请谨慎操作。
                </p>
                <p>
                  为保证跨设备迁移，导出的 JSON 以<b className="font-bold">明文</b>包含你配置的 OCR 密钥等敏感信息，请妥善保管，切勿公开分享。
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {ocrPolicy?.provider === 'vision' && (
          <Card>
            <CardHeader>
              <CardTitle>作业识别 · Apple Vision</CardTitle>
              <CardDescription>
                确认裁剪后，选中区域会发送到 Mac 上识别。无需腾讯云密钥，也不会自动转发到云端。
                {!user && !ocrPolicy.allowGuests && '请先登录再使用拍照识别。'}
              </CardDescription>
            </CardHeader>
          </Card>
        )}
        {ocrPolicy === null && <p role="status">暂时无法确认作业识别方式。可以手动录入或粘贴作业。</p>}
        {user && ocrPolicy?.provider === 'tencent' && (
          <Card>
            <CardHeader>
              <CardTitle>作业识别 · 腾讯云</CardTitle>
              <CardDescription>确认裁剪后，选中区域会经 Pace 发送到腾讯云。粘贴文字无需上传图片。</CardDescription>
            </CardHeader>
          </Card>
        )}
        {!user && ocrPolicy?.provider === 'tencent' && (
          <Card>
            <CardHeader>
              <div className="flex items-start gap-2.5">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sun-soft text-sun-strong">
                  <KeyRound className="size-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <CardTitle>腾讯云 OCR 视觉识别配置</CardTitle>
                  <CardDescription>
                    访客使用自己的腾讯云密钥。密钥加密保存在当前浏览器中。确认识别时，选中区域和签名会经 Pace 发送到腾讯云。
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="w-full max-w-md space-y-2">
                <Label htmlFor="secretId">SecretId</Label>
                <Input
                  id="secretId"
                  type="password"
                  placeholder="请输入腾讯云 API 的 SecretId"
                  value={ocrSecretId}
                  onChange={(e) => setOcrSecretId(e.target.value)}
                  className="h-11 font-mono text-sm"
                  autoComplete="off"
                />
              </div>
              <div className="w-full max-w-md space-y-2">
                <Label htmlFor="secretKey">SecretKey</Label>
                <Input
                  id="secretKey"
                  type="password"
                  placeholder="请输入腾讯云 API 的 SecretKey"
                  value={ocrSecretKey}
                  onChange={(e) => setOcrSecretKey(e.target.value)}
                  className="h-11 font-mono text-sm"
                  autoComplete="off"
                />
              </div>
            </CardContent>
            <CardFooter className="flex-wrap gap-3 px-5 py-4">
              <Button onClick={handleSaveOcrSettings} disabled={savingOcr} className="h-11 px-5">
                {savingOcr ? '保存中...' : '保存 OCR 配置'}
              </Button>
              <span aria-live="polite" className="text-sm font-medium">
                {saveOcrSuccess && (
                  <span className="inline-flex animate-in fade-in items-center gap-1.5 text-mint-strong">
                    <CheckCircle2 className="size-4" aria-hidden="true" />
                    已安全加密并保存
                  </span>
                )}
              </span>
            </CardFooter>
          </Card>
        )}

        {!(homeOrigin && user) && (
        <Card className="mt-2 border-destructive/25">
          <CardHeader className="bg-destructive-soft/50">
            <div className="flex items-start gap-2.5">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-destructive-soft text-destructive">
                <ShieldAlert className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <CardTitle className="text-destructive">危险区域</CardTitle>
                <CardDescription>
                  这些操作不可逆，请谨慎使用。
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h4 className="text-sm font-semibold text-foreground">清空所有记录</h4>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  永久删除所有任务、专注历史和统计洞察数据，恢复为初始空状态。
                </p>
              </div>
              <Button
                variant="destructive"
                onClick={() => setConfirmClearOpen(true)}
                className="h-11 shrink-0 px-4"
              >
                清空数据
              </Button>
            </div>
          </CardContent>
        </Card>)}
      </div>

      <AvatarCropper
        open={cropperOpen}
        onOpenChange={setCropperOpen}
        imageUrl={cropperImageUrl}
        onCropSave={handleCropSave}
      />

      <ConfirmDialog
        open={confirmClearOpen}
        onOpenChange={setConfirmClearOpen}
        title="清空所有记录"
        description={user 
          ? "警告：此操作将永久抹除您【云端和本地】的所有记录（包含任务、小记、习惯、目标与设置），将账号恢复为初生空状态。此操作绝对不可逆，请三思而后行。"
          : "警告：此操作将永久抹除您所有的本地数据，恢复为出厂空状态。此操作绝对不可逆，请三思而后行。"
        }
        confirmText="永久清空"
        cancelText="取消"
        isDestructive={true}
        onConfirm={async () => {
          if (user) {
            // 洗白云端数据库
            await fetch('/api/sync/import-local', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                tasks: [], execution_logs: [], daily_anchors: [],
                habit_templates: [], goals: [], goal_comments: []
              })
            });
            // 洗白云端用户画像
            await fetch('/api/auth/me', {
              method: 'PATCH',
              body: JSON.stringify({ nickname: '', avatar: '' }),
              headers: { 'Content-Type': 'application/json' }
            });
          }
          await DataService.clearAllData();
          window.location.href = '/';
        }}
      />

      <ConfirmDialog
        open={confirmImportOpen}
        onOpenChange={(isOpen) => {
          setConfirmImportOpen(isOpen);
          if (!isOpen && !importing) setPendingImportFile(null);
        }}
        title="导入数据恢复"
        description="警告：导入备份将覆盖所有现有数据，且不可恢复。是否确认继续？"
        confirmText={importing ? "恢复中..." : "确认覆盖"}
        cancelText="取消"
        isDestructive={true}
        onConfirm={handleConfirmImport}
      />

      <ConfirmDialog
        open={!!noticeMsg}
        onOpenChange={() => setNoticeMsg('')}
        title="提示"
        description={noticeMsg}
        cancelText="我知道了"
        hideCancel={true}
        onConfirm={() => setNoticeMsg('')}
      />
    </div>
  );
}
