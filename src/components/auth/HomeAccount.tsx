'use client';

import { useEffect, useState } from 'react';
import { House, LogOut, UserPlus, KeyRound, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogHeader,
  DialogDescription,
} from '@/components/ui/dialog';
import { useAuth } from '@/components/providers/AuthProvider';
import { reopenHome } from '@/components/providers/HomeProvider';
import { LegacyTasks } from './LegacyTasks';
import type { Directory } from '@/lib/family';
import { GuestTasks } from './GuestTasks';

type Action = 'setup' | 'login' | 'child' | 'parent' | 'change' | 'reset';
const headings = {
  setup: [
    '创建家长账号',
    '在 Mac mini 访达中按 ⇧⌘G，前往 ~/Library/Application Support/Pace/ 打开「家庭初始化码.txt」。仅需一次。',
    '创建家庭',
  ],
  login: ['登录家庭账号', '使用家里的 Pace 账号，家长和孩子分别登录。', '登录'],
  child: [
    '为孩子开通书桌',
    '给孩子单独的账号，创建后自动关联。孩子用这个账号在 iPad 登录即可。',
    '创建并关联',
  ],
  parent: [
    '添加家长',
    '给家长设置独立账号和初始密码。只共享勾选的孩子，家长登录后可以修改自己的密码。',
    '创建家长账号',
  ],
  change: ['修改我的密码', '修改后，其他设备需要重新登录。', '更新密码'],
  reset: ['重设孩子密码', '用你的家长密码确认。孩子需要在 iPad 上重新登录。', '重设密码'],
};
type Props = { action: Action; directory?: Directory; childId?: string; onSuccess?: () => void };
export function AccountForm({ action, childId, onSuccess, directory }: Props) {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [title, description, label] = headings[action];
  const input = 'w-full h-12 px-3 text-base rounded-xl border bg-background font-normal';
  const changing = action === 'reset' || action === 'change';
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    const fields = Object.fromEntries(form);
    if (action !== 'login' && fields.password !== fields.confirm) return setError('两次输入的密码不同');
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/auth/home', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          childId,
          childIds: action === 'parent' ? form.getAll('children') : undefined,
          account: user?.uid,
          username: fields.username,
          nickname: fields.nickname,
          setupCode: fields.setupCode,
          password: fields.password,
          current: fields.current,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || '操作失败');
        return;
      }
      if (action === 'setup' || action === 'login') {
        const me = await fetch('/api/auth/me', { cache: 'no-store' });
        if (!me.ok) {
          setError('浏览器未保存登录状态，请检查 Cookie 设置后重新登录。');
          return;
        }
        reopenHome();
      } else onSuccess?.();
    } catch {
      setError('连接失败，请检查家庭网络后再试。');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <DialogHeader>
        <span className="grid size-11 place-items-center rounded-2xl bg-primary-soft text-primary-strong">
          <House size={22} />
        </span>
        <DialogTitle className="text-xl font-bold">{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      {window.location.protocol === 'http:' && (
        <p className="text-sm text-muted-foreground">
          当前使用 HTTP 明文传输。仅限可信家庭 Wi-Fi，请勿复用其他账号密码。
        </p>
      )}
      <form className="grid gap-3 [&_label]:grid [&_label]:gap-1 [&_label]:font-semibold" onSubmit={submit}>
        {action === 'setup' && (
          <label>
            家庭初始化码
            <input
              className={input}
              name="setupCode"
              autoComplete="one-time-code"
              required
              maxLength={64}
            />
          </label>
        )}
        {!changing && (
          <label>
            {action === 'child' ? '孩子账号' : action === 'parent' ? '家长账号' : '账号'}
            <input
              name="username"
              className={input}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              minLength={2}
              maxLength={32}
              required
              placeholder="可用汉字、字母或数字"
            />
          </label>
        )}
        {(action === 'setup' || action === 'child' || action === 'parent') && (
          <label>
            昵称（选填）
            <input
              className={input}
              name="nickname"
              autoComplete="off"
              maxLength={24}
              placeholder={action === 'child' ? '孩子的小名' : '例如，爸爸'}
            />
          </label>
        )}
        {action === 'parent' && !!directory?.children.length && (
          <fieldset className="rounded-xl border p-3">
            <legend className="px-1 font-semibold">关联孩子</legend>
            {directory.children.map(child => (
              <label key={child.uid} className="min-h-11 grid-cols-[auto_1fr] items-center gap-3">
                <input name="children" value={child.uid} type="checkbox" className="size-5 accent-primary" />
                <span className="break-all">{child.name} <small className="text-muted-foreground">@{child.username}</small></span>
              </label>
            ))}
          </fieldset>
        )}
        {(changing || action === 'parent') && (
          <label>
            我的当前密码
            <input
              className={input}
              name="current"
              autoComplete="current-password"
              type="password"
              required
              maxLength={128}
            />
          </label>
        )}
        <label>
          {changing ? '新密码' : action === 'parent' ? '家长初始密码' : '密码'}
          <input
            className={input}
            name="password"
            autoComplete={action === 'login' ? 'current-password' : 'new-password'}
            type="password"
            required
            minLength={action === 'login' ? 1 : 10}
            maxLength={128}
            placeholder={action === 'login' ? '输入密码' : '至少 10 个字符，可使用短语'}
          />
        </label>
        {action !== 'login' && (
          <label>
            确认密码
            <input
              className={input}
              name="confirm"
              autoComplete="new-password"
              type="password"
              required
              minLength={10}
              maxLength={128}
            />
          </label>
        )}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <Button className="h-12 rounded-xl text-base" type="submit" disabled={busy}>
          {busy ? '请稍候…' : label}
        </Button>
      </form>
    </>
  );
}

const popup = 'max-h-[90dvh] overflow-y-auto sm:max-w-[430px]';
export function HomeLoginDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={popup}>{open && <HomeLoginBody />}</DialogContent>
    </Dialog>
  );
}
function HomeLoginBody() {
  const { homeOrigin } = useAuth();
  const [mode, setMode] = useState<'setup' | 'login' | 'error'>();
  const guest = window.location.origin !== homeOrigin;
  useEffect(() => {
    if (!guest)
      fetch('/api/auth/home', { cache: 'no-store' })
        .then(async (r) => {
          if (!r.ok) throw Error();
          setMode((await r.json()).needsSetup ? 'setup' : 'login');
        })
        .catch(() => setMode('error'));
  }, [guest]);
  if (guest)
    return (
      <>
        <DialogTitle>打开家庭入口</DialogTitle>
        <DialogDescription>这个地址仍可使用访客书桌。新入口使用独立账号。</DialogDescription>
        <a href={homeOrigin + '/family'} className="text-primary font-bold">
          前往家庭登录 →
        </a>
      </>
    );
  if (!mode || mode === 'error')
    return (
      <>
        <DialogTitle>家庭账号</DialogTitle>
        <DialogDescription>{mode ? '请检查网络后重试。' : '正在连接 Mac mini…'}</DialogDescription>
      </>
    );
  return <AccountForm action={mode} />;
}

export function HomeControls({ refresh, directory }: { refresh: () => Promise<void>; directory?: Directory }) {
  const { user, logout } = useAuth();
  const [action, setAction] = useState<'change' | 'child' | 'parent'>();
  const [message, setMessage] = useState('');
  if (!user) return null;
  const parent = user.role === 'HOME_PARENT';
  return (
    <section className="rounded-[24px] bg-card p-5 shadow-soft ring-1 ring-border/60 space-y-3">
      <div className="flex flex-wrap gap-2 items-center justify-between">
        <div>
          <span className="text-xs font-bold text-primary-strong">{directory ? '家庭管理员' : parent ? '家长账号' : '孩子账号'}</span>
          <h2 className="text-lg font-bold break-all">
            {user.nickname}
            {user.nickname !== user.email && (
              <span className="ml-2 font-normal text-sm text-muted-foreground">@{user.email}</span>
            )}
          </h2>
        </div>
        <Button
          variant="ghost"
          className="min-h-11"
          onClick={() => {
            if (confirm('退出后回到访客书桌。未同步的内容保留在此设备，重新登录同一账号即可继续。'))
              void logout();
          }}
        >
          <LogOut />
          退出登录
        </Button>
      </div>
      <div className="flex gap-2 flex-wrap">
        {parent ? (
          <Button className="min-h-11" onClick={() => setAction('child')}>
            <UserPlus />
            添加孩子
          </Button>
        ) : (
          <a
            className="inline-flex items-center gap-2 px-4 rounded-xl min-h-11 bg-primary text-white font-semibold"
            href="/desk"
          >
            进入我的书桌
            <ArrowRight size={16} />
          </a>
        )}
        {directory && (
          <Button className="min-h-11" variant="secondary" onClick={() => setAction('parent')}>
            <UserPlus />
            添加家长
          </Button>
        )}
        <Button className="min-h-11" variant="outline" onClick={() => setAction('change')}>
          <KeyRound />
          修改密码
        </Button>
      </div>
      {message && (
        <p role="status" className="text-primary-strong">
          {message}
        </p>
      )}
      {parent&&<LegacyTasks/>}
      <GuestTasks />
      <Dialog
        open={!!action}
        onOpenChange={(v) => {
          if (!v) setAction(undefined);
        }}
      >
        <DialogContent className={popup}>
          {action && (
            <AccountForm
              action={action}
              directory={directory}
              onSuccess={() => {
                setMessage(
                  action === 'parent'
                    ? '家长账号已创建，可在「家庭成员」调整关联。'
                    : action === 'child' ? '已关联。请在孩子的 iPad 上用新账号登录。' : '密码已更新。',
                );
                setAction(undefined);
                void refresh();
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
export function ChildPassword({ id, username }: { id: string; username: string }) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-sm">
      孩子账号 · {username}
      <Button
        variant="ghost"
        onClick={() => {
          setOpen(true);
          setDone(false);
        }}
      >
        重设密码
      </Button>
      {done && <span role="status">密码已更新</span>}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className={popup}>
          {open && (
            <AccountForm
              action="reset"
              childId={id}
              onSuccess={() => {
                setOpen(false);
                setDone(true);
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
