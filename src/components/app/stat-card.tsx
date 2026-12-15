import { type LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { TONE, type Tone } from "@/lib/tones"
import type { ReactNode } from "react"

interface StatCardProps {
  icon: LucideIcon
  tone?: Tone
  label: string
  value: ReactNode
  hint?: ReactNode
  /** 底部细进度条，0-100 */
  progress?: number
  className?: string
}

/**
 * 指标卡：图标 + 标签 + 大数字（tabular-nums）+ 可选进度条。
 * 用于“今日总用时 / 完成度 / 连续天数”等数据展示。
 */
export function StatCard({
  icon: Icon,
  tone = "primary",
  label,
  value,
  hint,
  progress,
  className,
}: StatCardProps) {
  const t = TONE[tone]
  return (
    <div
      className={cn(
        "relative flex flex-col gap-2 overflow-hidden rounded-[20px] bg-card p-4 shadow-soft ring-1 ring-border/70",
        className
      )}
    >
      <div className="flex items-center gap-2">
        <span className={cn("flex size-7 items-center justify-center rounded-lg", t.chip)}>
          <Icon className="size-4" aria-hidden="true" />
        </span>
        <span className="text-xs font-semibold text-muted-foreground">{label}</span>
      </div>
      <div className="font-display text-xl font-extrabold tracking-tight text-foreground tabular-nums sm:text-2xl">
        {value}
      </div>
      {typeof progress === "number" ? (
        <div className="mt-auto h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
          <div
            className={cn("h-full rounded-full transition-all duration-700 ease-out", t.solid)}
            style={{ width: `${Math.max(0, Math.min(100, progress))}%` }}
          />
        </div>
      ) : null}
      {hint ? <div className="text-[11px] font-medium text-muted-foreground">{hint}</div> : null}
    </div>
  )
}