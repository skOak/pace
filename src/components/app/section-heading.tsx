import { cn } from "@/lib/utils"
import type { ReactNode } from "react"

interface SectionHeadingProps {
  title: string
  count?: number
  description?: ReactNode
  action?: ReactNode
  className?: string
  /** 左侧小色点 */
  toneClass?: string
}

/**
 * 任务/内容分区标题，统一“标题 + 数量 + 操作”的节奏。
 */
export function SectionHeading({
  title,
  count,
  description,
  action,
  className,
  toneClass = "bg-primary",
}: SectionHeadingProps) {
  return (
    <div className={cn("flex items-end justify-between gap-3", className)}>
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 font-display text-base font-extrabold tracking-tight text-foreground">
          <span className={cn("size-2 rounded-full", toneClass)} aria-hidden="true" />
          {title}
          {typeof count === "number" ? (
            <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold text-muted-foreground tabular-nums">
              {count}
            </span>
          ) : null}
        </h2>
        {description ? <p className="mt-1 text-xs text-muted-foreground">{description}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  )
}