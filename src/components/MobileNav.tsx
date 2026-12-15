'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useLiveQuery } from 'dexie-react-hooks';
import { Home, Inbox, Repeat, Target, PieChart } from 'lucide-react';
import { cn } from '@/lib/utils';
import { db } from '@/lib/db';
import { TaskStatus } from '@/lib/types';

const items = [
  { name: '今天', href: '/', icon: Home },
  { name: '收集箱', href: '/inbox', icon: Inbox },
  { name: '目标', href: '/goals', icon: Target },
  { name: '习惯', href: '/habits', icon: Repeat },
  { name: '洞察', href: '/insights', icon: PieChart },
];

export function MobileNav() {
  const pathname = usePathname();
  const draftCount = useLiveQuery(
    () => db.tasks.where('status').equals(TaskStatus.DRAFT).count(),
    [],
    0
  );

  return (
    <nav
      aria-label="主要导航"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border/70 bg-card/95 backdrop-blur-xl pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <div className="mx-auto flex h-16 max-w-lg items-stretch justify-between px-2">
        {items.map((item) => {
          const isActive = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                'relative flex min-w-[56px] flex-1 flex-col items-center justify-center gap-1 rounded-2xl px-1 py-1.5 transition-colors duration-200',
                isActive ? 'text-primary-strong' : 'text-muted-foreground active:bg-muted/70'
              )}
            >
              <span
                className={cn(
                  'relative flex h-7 w-12 items-center justify-center rounded-full transition-all duration-200',
                  isActive ? 'bg-primary-soft' : 'bg-transparent'
                )}
              >
                <item.icon className={cn('size-[21px]', isActive ? 'stroke-[2.4]' : 'stroke-2')} aria-hidden="true" />
                {item.href === '/inbox' && draftCount > 0 && (
                  <span className="absolute -right-0.5 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[9px] font-bold leading-none text-destructive-foreground ring-2 ring-card">
                    {draftCount > 9 ? '9+' : draftCount}
                  </span>
                )}
              </span>
              <span className="text-[10px] font-semibold leading-none">{item.name}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}