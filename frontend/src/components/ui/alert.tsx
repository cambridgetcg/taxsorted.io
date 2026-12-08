import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/**
 * Alert box on the Common Reader tokens (docs/design/brand/BRAND.md §4).
 * Uses brick (`warm`) for attention/destructive states and a dashed
 * `line-strong` edge for boundary notes, keeping body copy in ink.
 */
const alertVariants = cva(
  "relative w-full rounded-2xl border p-4 text-base [&>svg~*]:pl-7 [&>svg+div]:translate-y-[-3px] [&>svg]:absolute [&>svg]:left-4 [&>svg]:top-4",
  {
    variants: {
      variant: {
        default: "border-line bg-surface text-ink [&>svg]:text-ink-soft",
        destructive: "border-[1.5px] border-warm/40 bg-warm/5 text-ink [&>svg]:text-warm",
        boundary: "border-[1.5px] border-dashed border-line-strong bg-paper text-ink [&>svg]:text-ink-soft",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

const Alert = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement> & VariantProps<typeof alertVariants>
>(({ className, variant, ...props }, ref) => (
  <div
    ref={ref}
    role="alert"
    className={cn(alertVariants({ variant }), className)}
    {...props}
  />
));
Alert.displayName = "Alert";

// A bold line, not a heading element: alerts can appear anywhere on a page,
// and the old h5 broke the "heading levels never skip" rule.
const AlertTitle = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => (
  <p
    ref={ref}
    className={cn("mb-1 font-medium leading-snug", className)}
    {...props}
  />
));
AlertTitle.displayName = "AlertTitle";

const AlertDescription = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("text-base [&_p]:leading-relaxed", className)}
    {...props}
  />
));
AlertDescription.displayName = "AlertDescription";

export { Alert, AlertTitle, AlertDescription };
