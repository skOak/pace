'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { guideContent } from '@/lib/guide-content';
import { MarkdownViewer } from '@/components/MarkdownViewer';
import { PageHeader } from '@/components/app/page-header';
import { EmptyState } from '@/components/app/empty-state';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { BookOpen, ChevronDown, ListTree } from 'lucide-react';

interface Heading {
  text: string;
  level: number;
}

// Extract headings from markdown content
function useHeadings(markdown: string): Heading[] {
  return useMemo(() => {
    // Match ## and ### headings
    const matches = Array.from(markdown.matchAll(/^(#{2,3})\s+(.+)$/gm));
    return matches.map(match => ({
      level: match[1].length,
      text: match[2].trim(),
    }));
  }, [markdown]);
}

/** 粘性顶栏（移动端）会遮住标题，滚动补偿要按视口宽度切换 */
function scrollOffset() {
  return window.innerWidth < 768 ? 84 : 28;
}

export default function GuidePage() {
  const headings = useHeadings(guideContent);
  const [activeHeading, setActiveHeading] = useState<string | null>(null);

  const scrollToHeading = useCallback((text: string) => {
    const elements = Array.from(document.querySelectorAll<HTMLElement>('h2, h3'));
    const target = elements.find(el => el.textContent?.trim() === text);
    if (target) {
      const y = target.getBoundingClientRect().top + window.scrollY - scrollOffset();
      window.scrollTo({ top: y, behavior: 'smooth' });
    }
  }, []);

  // 当前阅读位置高亮：滚动时取最后一个越过顶部的标题
  useEffect(() => {
    if (headings.length === 0) return;
    let raf = 0;
    const update = () => {
      const elements = Array.from(document.querySelectorAll<HTMLElement>('h2, h3'));
      let current: string | null = headings[0]?.text ?? null;
      for (const el of elements) {
        const text = el.textContent?.trim();
        if (!text) continue;
        if (el.getBoundingClientRect().top <= scrollOffset() + 16) current = text;
      }
      setActiveHeading(prev => (prev === current ? prev : current));
    };
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [headings]);

  const toc = (
    <nav aria-label="指南目录" className="flex flex-col gap-1">
      {headings.map((heading, index) => {
        const isActive = activeHeading === heading.text;
        return (
          <button
            key={`${heading.text}-${index}`}
            type="button"
            onClick={() => scrollToHeading(heading.text)}
            aria-current={isActive ? 'true' : undefined}
            className={cn(
              'flex min-h-11 items-center rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:min-h-9',
              heading.level === 3 && 'pl-6 text-xs',
              isActive
                ? 'bg-primary-soft font-semibold text-primary-strong'
                : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'
            )}
          >
            <span className="line-clamp-2">{heading.text}</span>
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className="space-y-6 pb-24 md:space-y-8">
      <PageHeader
        icon={BookOpen}
        tone="sky"
        eyebrow="Guide"
        title="使用指南"
        subtitle="用三分钟了解 Pace 的时间体感法：任务、习惯与目标如何配合成你的一天。"
      />

      {/* 移动端折叠目录 */}
      <details className="group rounded-[22px] bg-card shadow-soft ring-1 ring-border/70 md:hidden">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 rounded-[22px] px-4 text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 [&::-webkit-details-marker]:hidden">
          <span className="flex items-center gap-2">
            <ListTree className="size-4 text-sky-strong" aria-hidden="true" />
            目录
            <span className="text-xs font-medium text-muted-foreground">{headings.length} 节</span>
          </span>
          <ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="border-t border-border/70 px-2 py-2">{toc}</div>
      </details>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-[220px_minmax(0,1fr)] md:gap-8">
        {/* 桌面端粘性目录 */}
        <aside className="hidden md:block">
          <Card className="sticky top-6 max-h-[calc(100vh-3rem)] overflow-y-auto p-4">
            <div className="mb-3 flex items-center gap-2 px-1 text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
              <ListTree className="size-3.5 text-sky-strong" aria-hidden="true" />
              目录
            </div>
            {toc}
          </Card>
        </aside>

        {/* 正文 */}
        <main className="min-w-0">
          <Card className="mx-auto w-full max-w-[760px] animate-rise">
            <div className="px-5 py-2 sm:px-8 sm:py-4 md:px-10 md:py-6">
              {guideContent ? (
                <MarkdownViewer content={guideContent} />
              ) : (
                <EmptyState
                  icon={BookOpen}
                  tone="sky"
                  title="指南内容暂时不可用"
                  description="内容还在准备中，请稍后再来看看。"
                />
              )}
            </div>
          </Card>
        </main>
      </div>
    </div>
  );
}