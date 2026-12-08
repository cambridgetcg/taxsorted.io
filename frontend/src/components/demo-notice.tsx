import type { ReactNode } from "react";

interface DemoNoticeProps {
  title?: string;
  children?: ReactNode;
}

/**
 * A visible Common Reader boundary bar around fictional or illustrative
 * product surfaces (BRAND.md §4: dashed line-strong edge + mono caps ink
 * label instead of heather or amber status washes).
 */
export function DemoNotice({
  title = "Example only",
  children,
}: DemoNoticeProps) {
  return (
    <aside
      aria-label={title}
      data-pattern="boundary-note"
      className="border-y-[1.5px] border-dashed border-line-strong bg-surface-muted text-ink"
    >
      <div className="mx-auto flex max-w-4xl flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-3 text-sm sm:px-6">
        <strong className="font-mono text-xs font-bold uppercase tracking-[0.14em] text-ink">
          {title}
        </strong>
        {children ? <p className="leading-6 text-ink-soft">{children}</p> : null}
      </div>
    </aside>
  );
}
