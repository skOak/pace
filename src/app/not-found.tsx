import Link from 'next/link';
import { Compass, Home } from 'lucide-react';

export default function NotFound() {
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center px-4 text-center animate-rise">
      <div className="flex size-20 items-center justify-center rounded-3xl bg-primary-soft text-primary-strong ring-1 ring-primary/10">
        <Compass className="size-9" aria-hidden="true" />
      </div>
      <p className="mt-6 font-display text-5xl font-extrabold tracking-tight text-gradient-primary">404</p>
      <h1 className="mt-2 font-display text-2xl font-extrabold text-foreground">这段节奏走丢了</h1>
      <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
        你访问的页面可能已被删除、改名，或暂时不在节拍上。回到今天，重新找回节奏吧。
      </p>
      <Link
        href="/"
        className="mt-8 inline-flex h-11 items-center justify-center gap-2 rounded-2xl bg-primary px-6 text-sm font-semibold text-primary-foreground shadow-glow transition-colors hover:bg-primary-strong"
      >
        <Home className="size-4" aria-hidden="true" />
        回到今天
      </Link>
    </div>
  );
}