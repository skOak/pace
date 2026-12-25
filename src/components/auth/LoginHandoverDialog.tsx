'use client'

import { HomeLoginDialog } from './HomeAccount'
import React, { useState, useRef } from 'react'
import { Turnstile, type TurnstileInstance } from '@marsidev/react-turnstile'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAuth } from '@/components/providers/AuthProvider'
import { db, hardResetDatabase } from '@/lib/db'
import { DataService } from '@/services/data-service'
import { SettingsService } from '@/services/settings-service'
import { ALLOWED_EMAIL_DOMAINS } from '@/lib/constants'
import { Cloud, AlertTriangle, CheckCircle2, Lightbulb, ShieldAlert, ArrowRight } from 'lucide-react'

export function LoginHandoverDialog({ open, onOpenChange }: { open: boolean, onOpenChange: (o: boolean) => void }) {
  const {homeOrigin}=useAuth()
  return homeOrigin ? <HomeLoginDialog open={open} onOpenChange={onOpenChange}/> : <PublicLogin open={open} onOpenChange={onOpenChange}/>
}

function PublicLogin({ open, onOpenChange }: { open: boolean, onOpenChange: (o: boolean) => void }) {
  const { refreshAuth } = useAuth()
  const [emailPrefix, setEmailPrefix] = useState('')
  const [emailDomain, setEmailDomain] = useState(ALLOWED_EMAIL_DOMAINS[0])
  const [code, setCode] = useState('')
  const [turnstileToken, setTurnstileToken] = useState('')
  const [step, setStep] = useState<'login' | 'handover'>('login')
  const [loading, setLoading] = useState(false)
  const [handoverToken, setHandoverToken] = useState('')
  const [errorMsg, setErrorMsg] = useState('')
  const [successMsg, setSuccessMsg] = useState('')
  const [agreed, setAgreed] = useState(false)
  const turnstileRef = useRef<TurnstileInstance>(null)

  React.useEffect(() => {
    if (!open) {
      setEmailPrefix('')
      setCode('')
      setTurnstileToken('')
      setStep('login')
      setLoading(false)
      setErrorMsg('')
      setSuccessMsg('')
      setAgreed(false)
    }
  }, [open])

  const handleSendCode = async () => {
    setErrorMsg('')
    setSuccessMsg('')
    const email = `${emailPrefix}${emailDomain}`
    if (!/^[a-zA-Z0-9_.-]+$/.test(emailPrefix)) return setErrorMsg('邮箱前缀格式不正确，只能包含字母、数字、点或下划线')
    if (!emailPrefix || !turnstileToken) return setErrorMsg('请填写完整的邮箱并通过人机验证')
    setLoading(true)
    try {
      const res = await fetch('/api/auth/send-code', {
        method: 'POST', body: JSON.stringify({ email, turnstileToken })
      })
      if (!res.ok) {
        try {
          const errData = await res.json()
          setErrorMsg(errData.error || '发送验证码失败')
        } catch (e) {
          setErrorMsg('发送验证码失败')
        }
      } else {
        setSuccessMsg(process.env.NODE_ENV !== 'production' ? '验证码已发送 (开发环境可用: 888888)' : '验证码已发送，请前往您的邮箱查收')
      }
    } catch (err) {
      setErrorMsg('网络连接异常，请重试')
    } finally {
      setLoading(false)
    }
  }

  const handleLogin = async () => {
    setErrorMsg('')
    setSuccessMsg('')
    const email = `${emailPrefix}${emailDomain}`
    if (!/^[a-zA-Z0-9_.-]+$/.test(emailPrefix)) return setErrorMsg('请输入有效的邮箱前缀')
    setLoading(true)

    try {
      const localProfile = await SettingsService.getProfile();
      const localTaskCount = await db.tasks.count()
      const localGoalCount = await db.goals.count()
      const hasLocalData = localTaskCount > 0 || localGoalCount > 0

      const payload = {
        email, code,
        nickname: localProfile?.name || undefined,
        avatar: localProfile?.avatar || undefined,
        checkOnly: true
      };
      const res = await fetch('/api/auth/login', {
        method: 'POST', body: JSON.stringify(payload)
      })

      if (res.ok) {
        const data = await res.json()
        setHandoverToken(data.handoverToken)

        if (hasLocalData) {
          if (data.hasCloudData) {
            setLoading(false)
            setStep('handover')
          } else {
            await executeMerge(data.handoverToken)
          }
        } else {
          await executeWipeAndLogin(data.handoverToken)
        }
      } else {
        setLoading(false)
        try {
          const errData = await res.json()
          setErrorMsg(errData.error || '登录失败: 验证码错误或过期')
        } catch (e) {
          setErrorMsg('登录失败: 内部跨源错误')
        }
      }
    } catch (err) {
      setLoading(false)
      setErrorMsg('网络请求异常，请检查您的网络设置并重试')
    }
  }

  const confirmSession = async (token: string) => {
    const res = await fetch('/api/auth/confirm-login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token })
    });
    if (!res.ok) throw new Error('Session Confirm Failed');
  };

  const executeMerge = async (token: string) => {
    try {
      await confirmSession(token);

      // --- Avatar upload & Profile Sync logic ---
      try {
        const meRes = await fetch('/api/auth/me');
        if (meRes.ok) {
          const { user } = await meRes.json();
          const cloudName = user?.nickname;
          const cloudAvatar = user?.avatar;
          
          if (!cloudName && !cloudAvatar) {
            // Cloud is empty. We are safe to promote the local offline profile to the cloud.
            const profile = await SettingsService.getProfile();
            if (profile) {
              if (profile.avatar && profile.avatar.startsWith('data:')) {
                const res = await fetch(profile.avatar);
                const blob = await res.blob();
                const file = new File([blob], 'avatar.webp', { type: 'image/webp' });

                const presignRes = await fetch('/api/oss/upload-url', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ filename: file.name, contentType: file.type, size: file.size, folder: 'avatars' })
                });

                if (presignRes.ok) {
                  const { uploadUrl, fileUrl } = await presignRes.json();
                  const uploadRes = await fetch(uploadUrl, { method: 'PUT', body: file, headers: {'Content-Type': file.type} });
                  if (uploadRes.ok) {
                    profile.avatar = fileUrl;
                    await SettingsService.setProfile(profile.name, profile.avatar);
                  }
                }
              }
              
              await fetch('/api/auth/me', {
                method: 'PATCH',
                body: JSON.stringify({ nickname: profile.name, avatar: profile.avatar }),
                headers: { 'Content-Type': 'application/json' }
              });
            }
          } else {
            // Cloud profile already exists! Adopt cloud profile locally instead of overwriting.
            await SettingsService.setProfile(cloudName || '', cloudAvatar || '');
          }
        }
      } catch (profileErr) {
        console.warn('Avatar/profile sync during handover failed, skipping...', profileErr);
      }
      // --- END Avatar upload logic ---

      const [tasks, execution_logs, daily_anchors, habit_templates, goals, goal_comments] = await Promise.all([
        db.tasks.toArray(),
        db.execution_logs.toArray(),
        db.daily_anchors.toArray(),
        db.habit_templates.toArray(),
        db.goals.toArray(),
        db.goal_comments.toArray()
      ]);

      const payload = {
        tasks, execution_logs, daily_anchors, habit_templates, goals, goal_comments
      };

      const res = await fetch('/api/sync/import-local', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || '同步失败');
      }

      await executeWipeAndLogin(token);
    } catch (e) {
      console.error(e);
      alert(e instanceof Error ? e.message : '上传合并失败，请重试');
      setLoading(false);
    }
  }

  const handleManualExport = async () => {
    try {
      await DataService.downloadExportFile();
    } catch (e) {
      console.error(e)
      alert("导出失败")
    }
  }

  const executeWipeAndLogin = async (tokenOverride?: string) => {
    const tokenToUse = tokenOverride || handoverToken;
    if (tokenToUse) await confirmSession(tokenToUse);

    await hardResetDatabase();
    await refreshAuth();
    onOpenChange(false);
    window.location.reload();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <div className={`mb-1 flex size-11 items-center justify-center rounded-2xl ${step === 'login' ? 'bg-primary-soft text-primary-strong' : 'bg-sun-soft text-sun-strong'}`}>
            {step === 'login' ? <Cloud className="size-5" aria-hidden="true" /> : <ShieldAlert className="size-5" aria-hidden="true" />}
          </div>
          <DialogTitle>{step === 'login' ? '云接管 · 登录 Pace 账号' : '发现离线数据冲突'}</DialogTitle>
          {step === 'login' && (
            <DialogDescription className="pt-1">
              登录后会把本地数据安全同步到云端，并在多设备之间保持一致。
            </DialogDescription>
          )}
        </DialogHeader>
        {step === 'login' ? (
          <div className="space-y-4 pt-4">
            <div className="flex flex-col gap-1 text-sm">
              <label className="font-medium text-foreground">登录邮箱</label>
              <div className="flex relative">
                <Input
                  placeholder="邮箱账号 (如: simon)"
                  value={emailPrefix}
                  onChange={e => setEmailPrefix(e.target.value)}
                  className="rounded-e-none border-r-0 focus-visible:z-10"
                />
                <select
                  className="h-10 rounded-e-xl border border-l-0 border-input bg-muted/50 px-2 text-sm text-muted-foreground outline-none focus-visible:border-primary/60 focus-visible:ring-[3px] focus-visible:ring-primary/15 w-36 cursor-pointer"
                  value={emailDomain}
                  onChange={e => setEmailDomain(e.target.value)}
                >
                  {ALLOWED_EMAIL_DOMAINS.map(d => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex gap-2">
              <Input placeholder="邮件验证码" value={code} onChange={e => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" />
              <Button onClick={handleSendCode} disabled={loading || !emailPrefix || !turnstileToken || !agreed} variant="outline" className="shrink-0">获取验证码</Button>
            </div>

            <div className="my-2 flex flex-col items-center gap-1 justify-center min-h-[65px]">
              <Turnstile 
                ref={turnstileRef}
                siteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || '1x00000000000000000000AA'} 
                options={{ language: 'zh-cn' }} 
                onSuccess={setTurnstileToken} 
                onExpire={() => {
                  setTurnstileToken('');
                  setErrorMsg('人机验证已超时过期，请点击重新验证。');
                  turnstileRef.current?.reset();
                }}
                onError={() => {
                  setTurnstileToken('');
                  setErrorMsg('验证组件遇到网络异常，系统已自动尝试重连，请稍候。');
                  turnstileRef.current?.reset();
                }}
              />
              {process.env.NODE_ENV !== 'production' && (
                <p className="flex items-center justify-center gap-1.5 text-[10px] text-muted-foreground/80 text-center leading-tight">
                  <Lightbulb className="size-3 shrink-0" aria-hidden="true" /> 开发提示：测试配置仅用于内测，可使用任意邮箱 + 万能验证码 <b className="text-foreground">888888</b>
                </p>
              )}
            </div>

            {errorMsg && (
              <div className="flex items-start gap-2 rounded-xl border border-destructive/15 bg-destructive-soft p-3 text-sm text-destructive animate-in fade-in">
                <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                <span className="font-medium">{errorMsg}</span>
              </div>
            )}
            {successMsg && (
              <div className="flex items-start gap-2 rounded-xl border border-mint/20 bg-mint-soft p-3 text-sm text-mint-strong animate-in fade-in">
                <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                <span className="font-medium">{successMsg}</span>
              </div>
            )}

            <div className="flex items-center gap-2 pt-2">
              <input
                type="checkbox"
                id="privacy-handover"
                className="size-4 rounded border-input text-primary accent-[var(--primary)] cursor-pointer"
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
              />
              <label htmlFor="privacy-handover" className="text-xs leading-relaxed text-muted-foreground cursor-pointer selection:bg-transparent">
                我已阅读并完全同意 <a href="/privacy" target="_blank" className="font-semibold text-primary-strong hover:underline">《隐私条款》</a> 以及数据接管细则
              </label>
            </div>

            <Button className="w-full" size="lg" onClick={handleLogin} disabled={loading || !emailPrefix || !code || !agreed}>
              {loading ? '处理中…' : (<><Cloud className="size-4" aria-hidden="true" /> 登录并接管设备</>)}
            </Button>
          </div>
        ) : (
          <div className="space-y-4 pt-4">
            <DialogDescription className="flex items-start gap-2 rounded-xl bg-sun-soft p-4 font-medium leading-relaxed text-sun-strong">
              <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
              <span>登录将完全接管并锁定此设备，当前设备上<strong className="text-sun-strong">所有未登录时产生的本地数据都将被清空</strong>，并被该账号的云端内容覆盖。强烈建议先导出 JSON 备份。</span>
            </DialogDescription>
            <div className="flex flex-col gap-3 pt-2">
              <Button variant="outline" onClick={handleManualExport} className="w-full">
                <Lightbulb className="size-4" aria-hidden="true" /> 第一步：手动导出本地 JSON 备份
              </Button>
              <Button variant="destructive" onClick={() => { setLoading(true); executeWipeAndLogin(); }} disabled={loading}>
                {loading ? '处理中…' : (<><ArrowRight className="size-4" aria-hidden="true" /> 我已经知晓，确认清空并登录</>)}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
