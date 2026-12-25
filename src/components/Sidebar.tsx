'use client';

import { localDay } from '@/lib/day';
import { LearnerPicker } from './LearnerPicker';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, useEffect } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Timer, Users, Home, Inbox, Settings, PieChart, Repeat, Target, BookOpen, Shield,
  Cloud, WifiOff, LogOut, RefreshCw, MessageSquarePlus, AudioLines,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { TONE, type Tone } from '@/lib/tones';
import { TaskService } from '@/services/task-service';
import { SettingsService } from '@/services/settings-service';
import { TaskStatus } from '@/lib/types';
import { useAuth } from '@/components/providers/AuthProvider';
import { LoginHandoverDialog } from './auth/LoginHandoverDialog';
import { db } from '@/lib/db';
import { ConfirmDialog } from './ConfirmDialog';
import { FeedbackDialog } from './feedback/FeedbackDialog';
import { ProgressRing } from './ui/progress-ring';

type NavItem = { name: string; href: string; icon: LucideIcon; tone: Tone };

const mainNav: NavItem[] = [
  { name: '今天', href: '/', icon: Home, tone: 'primary' as const },
  { name: '书桌', href: '/desk', icon: Timer, tone: 'primary' },
  { name: '收集箱', href: '/inbox', icon: Inbox, tone: 'coral' as const },
  { name: '目标', href: '/goals', icon: Target, tone: 'grape' as const },
  { name: '习惯', href: '/habits', icon: Repeat, tone: 'mint' as const },
  { name: '洞察', href: '/insights', icon: PieChart, tone: 'sun' as const },
];

const secondaryNav: NavItem[] = [
  { name: '家庭', href: '/family', icon: Users, tone: 'mint' },
  { name: '设置', href: '/settings', icon: Settings, tone: 'slate' as const },
  { name: '指南', href: '/guide', icon: BookOpen, tone: 'sky' as const },
];

export function Sidebar() {
  const pathname = usePathname();
  const { status, user, logout, homeOrigin, space } = useAuth();
  const [loginOpen, setLoginOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [completedRatio, setCompletedRatio] = useState(0);
  const [completedCount, setCompletedCount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [profileName, setProfileName] = useState('');
  const [profileAvatar, setProfileAvatar] = useState('');
  const [isOnline, setIsOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  const syncQueueCount = useLiveQuery(() => db.sync_queue.count(), [], 0);
  const draftCount = useLiveQuery(
    () => db.tasks.where('status').equals(TaskStatus.DRAFT).count(),
    [],
    0
  );

  useEffect(() => {
    let active = true;
    const loadProfile = () => {
      SettingsService.getProfile().then(profile => {
        if (!active || !profile) return;
        setProfileName(profile.name || '');
        setProfileAvatar(profile.avatar || '');
      });
    };
    loadProfile();
    window.addEventListener('pace_profile_updated', loadProfile);

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      active = false;
      window.removeEventListener('pace_profile_updated', loadProfile);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    const fetchProgress = async () => {
      try {
        if(space&&!space.selected)return;
        const today = localDay();
        const allTasks = (await TaskService.getByDate(today)).filter(t=> t.status!==TaskStatus.DRAFT && t.status!==TaskStatus.EXPIRED);
        if (!mounted) return;

        const completed = allTasks.filter(t => t.status === TaskStatus.COMPLETED).length;
        setCompletedCount(completed);
        setTotalCount(allTasks.length);
        setCompletedRatio(allTasks.length === 0 ? 0 : Math.round((completed / allTasks.length) * 100));
      } catch (err) {
        console.error('Failed to fetch sidebar progress', err);
      }
    };

    fetchProgress();
    const timer = setInterval(fetchProgress, 2000);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, []);

  const handleLogout = async () => {
    if (homeOrigin) return logout();
    if (status === 'loggedIn') {
      try {
        const [tasks, execution_logs, daily_anchors, habit_templates, goals, goal_comments] = await Promise.all([
          db.tasks.toArray(),
          db.execution_logs.toArray(),
          db.daily_anchors.toArray(),
          db.habit_templates.toArray(),
          db.goals.toArray(),
          db.goal_comments.toArray()
        ]);
        const payload = { tasks, execution_logs, daily_anchors, habit_templates, goals, goal_comments };
        await fetch('/api/sync/import-local', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
      } catch (e) {
        console.error('Logout sync failed', e);
      }
    }

    await logout();
    await db.delete();
    window.location.reload();
  };

  const displayName = profileName || user?.nickname || 'Pace';
  const avatar = user?.avatar || profileAvatar;

  const renderNavItem = (item: NavItem) => {
    const isActive = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
    const tone = TONE[item.tone];
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={isActive ? 'page' : undefined}
        className={cn(
          'group relative flex min-h-11 items-center gap-3 rounded-2xl px-3 py-2 text-sm font-semibold transition-all duration-200',
          isActive
            ? 'bg-card text-foreground shadow-soft ring-1 ring-border/80'
            : 'text-muted-foreground hover:bg-card/70 hover:text-foreground'
        )}
      >
        {isActive && (
          <span className={cn('absolute left-0 top-1/2 h-5 w-1 -translate-y-1/2 rounded-full', tone.solid)} aria-hidden="true" />
        )}
        <span
          className={cn(
            'flex size-8 shrink-0 items-center justify-center rounded-xl transition-colors',
            isActive ? tone.chip : 'bg-muted/70 text-muted-foreground group-hover:bg-card'
          )}
        >
          <item.icon className="size-[18px]" aria-hidden="true" />
        </span>
        <span className="flex-1">{item.name}</span>
        {item.href === '/inbox' && draftCount > 0 ? (
          <span className="rounded-full bg-coral-soft px-2 py-0.5 text-[10px] font-bold text-accent-strong tabular-nums">
            {draftCount > 99 ? '99+' : draftCount}
          </span>
        ) : null}
      </Link>
    );
  };

  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-[280px] flex-col border-r border-border/70 glass md:flex">
      {/* Brand */}
      <div className="px-5 pb-2 pt-5">
        <Link href="/" className="flex items-center gap-3" aria-label="Pace 首页">
          <span className="relative flex size-11 items-center justify-center rounded-2xl bg-gradient-to-br from-primary via-grape to-sky text-white shadow-glow">
            <AudioLines className="size-5" aria-hidden="true" />
            <span className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full bg-mint ring-2 ring-sidebar" aria-hidden="true" />
          </span>
          <span className="min-w-0">
            <span className="block font-display text-xl font-extrabold leading-none tracking-tight text-foreground">
              Pace
            </span>
            <span className="mt-1 block text-[11px] font-medium text-muted-foreground">找到你的节奏</span>
          </span>
        </Link>
      </div>

      {/* Profile + sync */}
      <div className="mx-4 mt-3 rounded-[20px] bg-card/80 p-3 shadow-soft ring-1 ring-border/70">
        <div className="flex items-center gap-2.5">
          {avatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={avatar} alt="" className="size-9 shrink-0 rounded-full object-cover ring-2 ring-card" />
          ) : (
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary to-grape font-display text-sm font-extrabold text-white">
              {displayName.slice(0, 1)}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-foreground">{displayName}{space?' · 家长':''}</p>
            {status === 'loggedIn' ? (
              syncQueueCount === 0 ? (
                <p className="flex items-center gap-1 text-[11px] font-medium text-mint-strong">
                  <Cloud className="size-3" aria-hidden="true" /> 全部已同步
                </p>
              ) : isOnline ? (
                <p className="flex items-center gap-1 text-[11px] font-medium text-primary-strong">
                  <RefreshCw className="size-3 animate-spin" aria-hidden="true" /> 同步中 ({syncQueueCount})
                </p>
              ) : (
                <p className="flex items-center gap-1 text-[11px] font-medium text-sun-strong">
                  <WifiOff className="size-3" aria-hidden="true" /> 等待网络 ({syncQueueCount})
                </p>
              )
            ) : (
              <p className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                <WifiOff className="size-3" aria-hidden="true" /> {homeOrigin?'访客书桌':'纯离线模式'}
              </p>
            )}
          </div>
          {status === 'loggedIn' ? (
            <button
              onClick={() => setLogoutConfirmOpen(true)}
              className="flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive-soft hover:text-destructive"
              title={homeOrigin?"退出登录":"注销账号"}
              aria-label={homeOrigin?"退出登录":"注销账号"}
            >
              <LogOut className="size-3.5" />
            </button>
          ) : (
            <button
              onClick={() => setLoginOpen(true)}
              className="rounded-full bg-primary-soft px-2.5 py-1 text-[11px] font-bold text-primary-strong transition-colors hover:bg-primary/15"
            >
              {homeOrigin?'家庭登录':'云接管'}
            </button>
          )}
        </div>
      </div>

      <LearnerPicker/>
      {/* Today progress */}
      <div className="mx-4 mt-3">
        <div className="relative overflow-hidden rounded-[20px] bg-gradient-to-br from-primary-soft via-card to-sky-soft/70 p-3.5 ring-1 ring-border/60">
          <div className="flex items-center gap-3">
            <ProgressRing value={completedRatio} size={52} strokeWidth={6} glow={completedRatio >= 100}>
              <span className="font-display text-[11px] font-extrabold text-primary-strong tabular-nums">
                {completedRatio}%
              </span>
            </ProgressRing>
            <div className="min-w-0">
              <p className="text-xs font-bold text-foreground">今日进度</p>
              <p className="mt-0.5 text-[11px] font-medium text-muted-foreground">
                {totalCount === 0 ? '还没有安排任务' : `${completedCount} / ${totalCount} 项已完成`}
              </p>
              <p className="mt-1 truncate text-[10px] text-muted-foreground/80">
                {completedRatio >= 100 && totalCount > 0 ? '漂亮，今天全清！' : '一步一步，保持节奏'}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Navigation */}
      <nav className="mt-4 flex-1 space-y-1 overflow-y-auto px-3 pb-3">
        <p className="px-3 pb-1 pt-1 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground/70">
          主菜单
        </p>
        {mainNav.map(renderNavItem)}
        <p className="px-3 pb-1 pt-4 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground/70">
          其他
        </p>
        {secondaryNav.map(renderNavItem)}
        {user?.role === 'SUPER_ADMIN' && (
          <Link
            href="/admin"
            aria-current={pathname.startsWith('/admin') ? 'page' : undefined}
            className={cn(
              'mt-2 flex min-h-11 items-center gap-3 rounded-2xl px-3 py-2 text-sm font-semibold transition-all duration-200',
              pathname.startsWith('/admin')
                ? 'bg-destructive-soft text-destructive shadow-soft ring-1 ring-destructive/15'
                : 'text-muted-foreground hover:bg-destructive-soft/60 hover:text-destructive'
            )}
          >
            <span className="flex size-8 items-center justify-center rounded-xl bg-destructive-soft text-destructive">
              <Shield className="size-[18px]" aria-hidden="true" />
            </span>
            管理后台
          </Link>
        )}
      </nav>

      {/* Footer */}
      <div className="space-y-2 border-t border-border/70 px-4 py-3">
        {status === 'loggedIn' && (
          <button
            onClick={() => setFeedbackOpen(true)}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-card/80 py-2 text-xs font-semibold text-muted-foreground ring-1 ring-border/70 transition-colors hover:text-primary-strong"
          >
            <MessageSquarePlus className="size-3.5" aria-hidden="true" />
            意见与问题反馈
          </button>
        )}
        <p className="text-center text-[10px] font-medium text-muted-foreground/70">
          Pace · 本地优先 · 数据留在这里
        </p>
      </div>

      <LoginHandoverDialog open={loginOpen} onOpenChange={setLoginOpen} />
      <FeedbackDialog open={feedbackOpen} onOpenChange={setFeedbackOpen} />
      <ConfirmDialog
        open={logoutConfirmOpen}
        onOpenChange={setLogoutConfirmOpen}
        title={homeOrigin?"退出家庭账号？":"确认注销？"}
        description={homeOrigin?"回到访客书桌。未同步的修改保留在此设备，下次登录同一账号后继续同步。":"注销账号将会清空当前本地的所有已同步离线缓存并退回纯离线模式，确认退出？"}
        confirmText={homeOrigin?"退出登录":"注销并清空"}
        isDestructive={true}
        onConfirm={handleLogout}
      />
    </aside>
  );
}