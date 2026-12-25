'use client';

import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from './providers/AuthProvider';
import { ParentStudy } from './ParentStudy';
import { Sidebar } from './Sidebar';
import { MobileTopBar } from './MobileTopBar';
import { MobileNav } from './MobileNav';
import { StudyMonitor } from './StudyMonitor';

export function AppFrame({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { space } = useAuth();
  const desk = !space && path === '/desk';
  const content =
    space && !['/family', '/settings', '/privacy', '/guide'].includes(path) ? (
      !space.selected ? (
        <section className="mx-auto mt-16 max-w-md rounded-3xl bg-card p-7 shadow-soft">
          <h1 className="text-2xl font-bold">先为孩子开通书桌</h1>
          <p className="my-4 text-muted-foreground">
            关联后就能一起安排作业、习惯和目标，查看孩子的学习进度。
          </p>
          <Link
            className="inline-flex min-h-12 items-center rounded-xl bg-primary px-5 font-bold text-white"
            href="/family"
          >
            前往家庭管理
          </Link>
        </section>
      ) : path === '/' || path === '/desk' ? (
        <ParentStudy desk={path === '/desk'} />
      ) : (
        children
      )
    ) : (
      children
    );
  return (
    <>
      {!space && <StudyMonitor />}
      {desk ? (
        <main id="main-content">{children}</main>
      ) : (
        <>
          <Sidebar />
          <MobileTopBar />
          <div className="flex flex-1 flex-col md:pl-[280px]">
            <main
              id="main-content"
              className="mx-auto w-full max-w-[1180px] flex-1 px-4 pt-4 pb-28 sm:px-6 md:px-8 md:pb-12 md:pt-8"
            >
              {content}
            </main>
          </div>
          <MobileNav />
        </>
      )}
    </>
  );
}
