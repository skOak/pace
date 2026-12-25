'use client';

import { LearnerPicker } from './LearnerPicker';
import Link from 'next/link';
import { useState } from 'react';
import { AudioLines, BookOpen, Cloud, Settings } from 'lucide-react';
import { useAuth } from '@/components/providers/AuthProvider';
import { LoginHandoverDialog } from '@/components/auth/LoginHandoverDialog';

/**
 * 移动端顶部栏：补齐被隐藏的侧边栏入口（设置、指南、云同步）。
 */
export function MobileTopBar() {
  const { status, homeOrigin, space } = useAuth();
  const [loginOpen, setLoginOpen] = useState(false);

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-border/60 bg-card/95 px-4 backdrop-blur-xl md:hidden">
      <Link href="/" className="flex items-center gap-2.5" aria-label="Pace 首页">
        <span className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-primary via-grape to-sky text-white shadow-glow">
          <AudioLines className="size-[18px]" aria-hidden="true" />
        </span>
        <span className={space?"sr-only":"font-display text-lg font-extrabold tracking-tight text-foreground"}>Pace</span>
      </Link>

      <LearnerPicker compact/>
      <div className="flex items-center gap-0.5">
        <Link
          href="/guide"
          aria-label="使用指南"
          className="flex size-10 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-card hover:text-primary-strong"
        >
          <BookOpen className="size-5" aria-hidden="true" />
        </Link>
        <Link
          href="/settings"
          aria-label="设置"
          className="flex size-10 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-card hover:text-primary-strong"
        >
          <Settings className="size-5" aria-hidden="true" />
        </Link>
        {status === 'loggedIn' ? (
          <Link
            href={homeOrigin?"/family":"/settings"}
            aria-label={homeOrigin?"家庭账号":"账号与云端同步"}
            className="flex size-10 items-center justify-center rounded-xl text-mint-strong transition-colors hover:bg-card"
          >
            <Cloud className="size-5" aria-hidden="true" />
          </Link>
        ) : (
          <button
            onClick={() => setLoginOpen(true)}
            className="flex h-9 items-center gap-1.5 rounded-full bg-primary-soft px-3 text-xs font-bold text-primary-strong transition-colors hover:bg-primary/15"
          >
            <Cloud className="size-3.5" aria-hidden="true" />
            {homeOrigin?'家庭登录':'云接管'}
          </button>
        )}
      </div>

      <LoginHandoverDialog open={loginOpen} onOpenChange={setLoginOpen} />
    </header>
  );
}