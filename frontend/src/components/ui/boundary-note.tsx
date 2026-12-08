import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Common Reader Boundary Note (docs/design/brand/BRAND.md §4).
 *
 * Dashed 1.5px line-strong edge on paper or surface-muted ground, with a mono
 * caps ink label (e.g. "NOT LIVE", "PREVIEW · NOT FINAL", "SANDBOX TEST",
 * "ON THIS DEVICE") and plain ink body text. Replaces amber warning washes
 * where the message is a scope, preview, or custody boundary.
 */
export interface BoundaryNoteProps extends React.HTMLAttributes<HTMLElement> {
  /** Short mono caps boundary label (e.g. "NOT LIVE", "ON THIS DEVICE"). */
  label: string;
  /** Optional muted surface for notes sitting directly on a paper background. */
  surface?: "paper" | "muted";
  /** Render as <aside> (default) or <div> when nested inside another landmark. */
  as?: "aside" | "div";
}

export function BoundaryNote({
  label,
  surface = "paper",
  as = "aside",
  className,
  children,
  ...props
}: BoundaryNoteProps) {
  const Component = as;
  return (
    <Component
      aria-label={as === "aside" ? label : undefined}
      data-pattern="boundary-note"
      className={cn(
        "rounded-2xl border-[1.5px] border-dashed border-line-strong px-4 py-3.5 text-sm leading-6 text-ink",
        surface === "muted" ? "bg-surface-muted" : "bg-paper",
        className,
      )}
      {...props}
    >
      <p className="font-mono text-xs font-bold uppercase tracking-[0.14em] text-ink">
        {label}
      </p>
      {children ? <div className="mt-1.5 text-ink-soft">{children}</div> : null}
    </Component>
  );
}
