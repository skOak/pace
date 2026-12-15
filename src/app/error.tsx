'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, Home, RefreshCcw } from 'lucide-react';

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Unhandled Pace Error:', error);
  }, [error]);

  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center px-4 text-center animate-rise">
      <div className="flex flex-col items-center rounded-[26px] bg-card p-8 shadow-soft ring-1 ring-border/70 sm:max-w-md">
        <div className="flex size-16 items-center justify-center rounded-3xl bg-destructive-soft text-destructive ring-1 ring-destructive/15">
          <AlertTriangle className="size-7" aria-hidden="true" />
        </div>
        <h2 className="mt-5 font-display text-xl font-extrabold text-foreground">这段节奏卡了一下</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          系统遇到了一些异常，我们已经记录下来。你可以刷新重试，或先回到今天。
        </p>
        <div className="mt-6 flex w-full flex-col gap-2.5">
          <button
            onClick={() => reset()}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-primary px-6 text-sm font-semibold text-primary-foreground shadow-glow transition-colors hover:bg-primary-strong"
          >
            <RefreshCcw className="size-4" aria-hidden="true" />
            刷新重试
          </button>
          <Link
            href="/"
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl border border-border bg-card px-6 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
          >
            <Home className="size-4" aria-hidden="true" />
            回到今天
          </Link>
        </div>
      </div>
    </div>
  );
}