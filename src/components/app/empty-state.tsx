import { type LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { TONE, type Tone } from "@/lib/tones"
import type { ReactNode } from "react"

interface EmptyStateProps {
  icon: LucideIcon
  tone?: Tone
  title: string
  description?: ReactNode
  action?: ReactNode
  className?: string
  /** 更紧凑的尺寸，用于卡片内 */
  compact?: boolean
}

/**
 * 统一空状态：柔和渐变底 + 图标胶囊 + 明确下一步动作。
 * 空状态必须可操作，避免只有“空空如也”的纯文案。
 */
export function EmptyState({
  icon: Icon,
  tone = "primary",
  title,
  description,
  action,
  className,
  compact = false,
}: EmptyStateProps) {
  const t = TONE[tone]
  return (
    <div
      className={cn(
        "relative flex flex-col items-center justify-center overflow-hidden rounded-[22px] border border-dashed border-border bg-card/70 text-center",
        compact ? "px-6 py-8" : "px-6 py-14",
        className
      )}
    >
      <div
        className={cn(
          "pointer-events-none absolute -top-16 left-1/2 size-48 -translate-x-1/2 rounded-full opacity-60 blur-3xl",
          t.soft
        )}
        aria-hidden="true"
      />
      <div
        className={cn(
          "relative flex items-center justify-center rounded-2xl shadow-soft ring-1 ring-inset",
          compact ? "size-12" : "size-16",
          t.chip,
          t.border
        )}
      >
        <Icon className={compact ? "size-6" : "size-8"} aria-hidden="true" />
      </div>
      <h3 className="relative mt-4 font-display text-lg font-bold text-foreground">{title}</h3>
      {description ? (
        <p className="relative mt-1.5 max-w-sm text-sm leading-relaxed text-muted-foreground">{description}</p>
      ) : null}
      {action ? <div className="relative mt-5 flex flex-wrap items-center justify-center gap-2">{action}</div> : null}
    </div>
  )
}