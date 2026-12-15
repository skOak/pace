"use client"

import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "group/button relative inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-transparent bg-clip-padding text-sm font-semibold whitespace-nowrap transition-all duration-200 outline-none select-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/35 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45 aria-invalid:border-destructive aria-invalid:ring-[3px] aria-invalid:ring-destructive/20 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground shadow-[0_8px_18px_-10px_rgb(79_91_247/0.7)] hover:bg-primary-strong hover:shadow-[0_12px_24px_-12px_rgb(79_91_247/0.8)]",
        secondary:
          "bg-primary-soft text-primary-strong hover:bg-primary/15 aria-expanded:bg-primary/20",
        outline:
          "border-border bg-card text-foreground shadow-[0_1px_2px_rgb(26_33_64/0.04)] hover:border-primary/30 hover:bg-primary-soft/60 hover:text-primary-strong aria-expanded:bg-primary-soft",
        ghost:
          "text-muted-foreground hover:bg-primary-soft/70 hover:text-primary-strong aria-expanded:bg-primary-soft",
        soft: "bg-muted text-foreground hover:bg-muted-foreground/15",
        success:
          "bg-mint-strong text-white shadow-[0_8px_18px_-10px_rgb(6_125_104/0.7)] hover:brightness-110",
        warning: "bg-sun-soft text-sun-strong hover:bg-sun/25",
        destructive:
          "bg-destructive text-destructive-foreground shadow-[0_8px_18px_-10px_rgb(217_58_64/0.7)] hover:brightness-95",
        "destructive-soft":
          "bg-destructive-soft text-destructive hover:bg-destructive/15",
        link: "text-primary-strong underline-offset-4 hover:underline",
      },
      size: {
        default: "h-10 px-4 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
        xs: "h-8 gap-1 rounded-lg px-2.5 text-xs",
        sm: "h-9 gap-1.5 rounded-lg px-3 text-[0.82rem]",
        lg: "h-12 gap-2 rounded-2xl px-6 text-[0.95rem]",
        icon:
          "size-10 rounded-xl after:absolute after:-inset-1 after:content-[''] [&_svg:not([class*='size-'])]:size-[18px]",
        "icon-xs":
          "size-7 rounded-lg after:absolute after:-inset-2 after:content-[''] [&_svg:not([class*='size-'])]:size-3.5",
        "icon-sm":
          "size-8 rounded-lg after:absolute after:-inset-2 after:content-[''] [&_svg:not([class*='size-'])]:size-4",
        "icon-lg":
          "size-11 rounded-2xl after:absolute after:-inset-1 after:content-[''] [&_svg:not([class*='size-'])]:size-5",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }