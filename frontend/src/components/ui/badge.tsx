import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/**
 * Common Reader status badge (docs/design/brand/BRAND.md §4).
 *
 * Uses words plus edge shape rather than green/yellow/red/blue traffic-light
 * washes. Legacy variant names (`success`, `warning`, `error`, `info`) remain
 * supported so existing callers keep working while moving onto the Common
 * Reader vocabulary:
 * - solid `line-strong` for recorded/confirmed states;
 * - dashed `line-strong` for provisional, sandbox, or in-progress states;
 * - brick (`warm`) tint + edge + text for attention states.
 */
const badgeVariants = cva(
  "inline-flex items-center rounded-lg px-2.5 py-0.5 text-sm font-medium transition-colors",
  {
    variants: {
      variant: {
        default: "border border-line bg-surface-muted text-ink",
        success: "border-[1.5px] border-solid border-line-strong bg-surface text-ink",
        recorded: "border-[1.5px] border-solid border-line-strong bg-surface text-ink",
        warning: "border-[1.5px] border-dashed border-line-strong bg-paper text-ink",
        notFinal: "border-[1.5px] border-dashed border-line-strong bg-paper font-mono text-xs font-bold uppercase tracking-[0.12em] text-ink",
        error: "border-[1.5px] border-solid border-warm/40 bg-warm/5 font-semibold text-warm",
        attention: "border-[1.5px] border-solid border-warm/40 bg-warm/5 font-semibold text-warm",
        info: "border-[1.5px] border-dashed border-line-strong bg-surface-muted text-ink",
        outline: "border border-line-strong bg-transparent text-ink-soft",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
