import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Common Reader Attention pattern (docs/design/brand/BRAND.md §4).
 *
 * Brick (warm) is the single "needs attention" colour in the palette, always
 * paired with plain words explaining what happened and what to do next.
 * Never pair with primrose, and never use brick on a person's name.
 */
export interface AttentionNoteProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Plain-English heading in brick (default: "Needs attention"). */
  title?: string;
  /** Optional collapsible technical diagnostics kept out of the main message. */
  technical?: string;
  /** ARIA role; defaults to "alert" for urgent/error states. */
  role?: "alert" | "status" | "region";
}

export const AttentionNote = React.forwardRef<HTMLDivElement, AttentionNoteProps>(
  ({ title = "Needs attention", technical, role = "alert", className, children, ...props }, ref) => (
    <div
      ref={ref}
      role={role}
      data-pattern="attention-note"
      className={cn(
        "rounded-2xl border-[1.5px] border-warm/40 bg-warm/5 p-4 text-sm leading-6 text-ink",
        className,
      )}
      {...props}
    >
      <p className="font-mono text-xs font-bold uppercase tracking-[0.12em] text-warm">
        {title}
      </p>
      {children ? <div className="mt-1.5 text-ink">{children}</div> : null}
      {technical ? (
        <details className="mt-2.5 text-sm text-ink-soft">
          <summary className="cursor-pointer font-medium text-ink">
            Technical detail
          </summary>
          <p className="mt-1 break-words font-mono text-xs text-ink-soft">{technical}</p>
        </details>
      ) : null}
    </div>
  ),
);
AttentionNote.displayName = "AttentionNote";
