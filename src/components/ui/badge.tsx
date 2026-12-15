import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const badgeVariants = cva(
  "inline-flex w-fit shrink-0 items-center gap-1 rounded-full border font-semibold whitespace-nowrap transition-colors [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-3",
  {
    variants: {
      variant: {
        primary: "border-primary/15 bg-primary-soft text-primary-strong",
        mint: "border-mint/20 bg-mint-soft text-mint-strong",
        sun: "border-sun/25 bg-sun-soft text-sun-strong",
        grape: "border-grape/15 bg-grape-soft text-grape-strong",
        coral: "border-accent/15 bg-coral-soft text-accent-strong",
        sky: "border-sky/20 bg-sky-soft text-sky-strong",
        destructive: "border-destructive/20 bg-destructive-soft text-destructive",
        neutral: "border-border bg-muted text-muted-foreground",
        outline: "border-border bg-card text-muted-foreground",
      },
      size: {
        sm: "px-2 py-0.5 text-[10px]",
        default: "px-2.5 py-0.5 text-[11px]",
        lg: "px-3 py-1 text-xs",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "default",
    },
  }
)

function Badge({
  className,
  variant,
  size,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return (
    <span
      data-slot="badge"
      className={cn(badgeVariants({ variant, size }), className)}
      {...props}
    />
  )
}

export { Badge, badgeVariants }