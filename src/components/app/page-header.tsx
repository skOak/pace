import { type LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { TONE, type Tone } from "@/lib/tones"
import type { ReactNode } from "react"

interface PageHeaderProps {
  icon: LucideIcon
  tone?: Tone
  title: string
  subtitle?: ReactNode
  eyebrow?: string
  actions?: ReactNode
  className?: string
}

/**
 * 统一的页面标题区：彩色图标胶囊 + 标题 + 描述 + 右侧动作。
 * 移动端自动纵向堆叠，标题保持 2xl，避免挤压。
 */
export function PageHeader({
  icon: Icon,
  tone = "primary",
  title,
  subtitle,
  eyebrow,
  actions,
  className,
}: PageHeaderProps) {
  const t = TONE[tone]
  return (
    <header className={cn("flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between", className)}>
      <div className="flex min-w-0 items-start gap-3.5">
        <div
          className={cn(
            "mt-0.5 flex size-12 shrink-0 items-center justify-center rounded-2xl shadow-soft ring-1 ring-inset",
            t.chip,
            t.border
          )}
        >
          <Icon className="size-6" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          {eyebrow ? (
            <p className={cn("text-[11px] font-bold tracking-[0.14em] uppercase", t.text)}>{eyebrow}</p>
          ) : null}
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-balance text-foreground sm:text-[28px]">
            {title}
          </h1>
          {subtitle ? (
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">{subtitle}</p>
          ) : null}
        </div>
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  )
}