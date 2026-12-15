"use client"

import * as React from "react"
import { cn } from "@/lib/utils"

interface ProgressRingProps {
  /** 0 - 100 */
  value: number
  size?: number
  strokeWidth?: number
  /** CSS color value, e.g. "var(--primary)" or "#4F5BF7" */
  color?: string
  trackColor?: string
  className?: string
  children?: React.ReactNode
  /** 无障碍描述，默认由 value 生成 */
  label?: string
  /** 是否显示进度圆头的微光 */
  glow?: boolean
}

/**
 * 纯 SVG 环形进度，用于专注计时 / 今日完成度 / 目标进度。
 * 支持 reduced-motion 与外圈呼吸动画（通过 className 控制）。
 */
export function ProgressRing({
  value,
  size = 120,
  strokeWidth = 10,
  color = "var(--primary)",
  trackColor = "rgb(26 33 64 / 0.08)",
  className,
  children,
  label,
  glow = false,
}: ProgressRingProps) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0))
  const radius = (size - strokeWidth) / 2
  const circumference = 2 * Math.PI * radius
  const dash = (clamped / 100) * circumference

  return (
    <div
      className={cn("relative inline-flex items-center justify-center", className)}
      style={{ width: size, height: size }}
      role="progressbar"
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label || `进度 ${Math.round(clamped)}%`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={trackColor}
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={`${dash} ${circumference - dash}`}
          style={{
            transition: "stroke-dasharray 700ms cubic-bezier(0.22, 1, 0.36, 1)",
            filter: glow ? `drop-shadow(0 0 6px ${color})` : undefined,
          }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">{children}</div>
    </div>
  )
}

export default ProgressRing