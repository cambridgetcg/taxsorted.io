import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Common Reader status vocabulary (docs/design/brand/BRAND.md §4).
 *
 * Every status is words plus an edge shape — never a tick, never green, and
 * never heather:
 * - "not-final": 1.5px dashed line-strong border, mono caps ink label
 *   (e.g. DRAFT, PREPARED, SANDBOX TEST, NOT LIVE) + optional plain sub-line.
 * - "recorded": 1.5px solid line-strong border, sentence-case attribution
 *   naming who recorded the state, when, and their reference.
 * - "attention": brick (warm) tint and border, brick label in words, ink body.
 * - "neutral": quiet solid hairline for informational / guidance labels.
 */
export type StatusStampKind = "not-final" | "recorded" | "attention" | "neutral";

export const STATUS_PRESETS = {
  draft: {
    kind: "not-final" as const,
    label: "DRAFT",
    detail: "Not final.",
  },
  prepared: {
    kind: "not-final" as const,
    label: "PREPARED",
    detail: "Worked out on this device. Nothing sent.",
  },
  sandbox: {
    kind: "not-final" as const,
    label: "SANDBOX TEST",
    detail: "Not a real filing.",
  },
  notLive: {
    kind: "not-final" as const,
    label: "NOT LIVE",
    detail: "Production filing with HMRC is not live.",
  },
  onThisDevice: {
    kind: "not-final" as const,
    label: "ON THIS DEVICE",
    detail: "Saved only in this browser or local app.",
  },
} as const;

export interface StatusStampProps extends React.HTMLAttributes<HTMLSpanElement> {
  kind: StatusStampKind;
  /** Words naming the state. Required: colour or shape alone never carries a status. */
  label: string;
  /** Optional plain-English line below or beside the label. */
  detail?: string;
  /** Inline pill/stamp (default) vs multi-line block surface. */
  block?: boolean;
}

const CONTAINER_STYLES: Record<StatusStampKind, string> = {
  "not-final": "border-[1.5px] border-dashed border-line-strong bg-paper text-ink",
  recorded: "border-[1.5px] border-solid border-line-strong bg-surface text-ink",
  attention: "border-[1.5px] border-solid border-warm/40 bg-warm/5 text-ink",
  neutral: "border border-solid border-line bg-surface-muted text-ink-soft",
};

const LABEL_STYLES: Record<StatusStampKind, string> = {
  "not-final": "font-mono text-xs font-bold uppercase tracking-[0.12em] text-ink",
  recorded: "text-sm font-medium text-ink",
  attention: "font-mono text-xs font-bold uppercase tracking-[0.12em] text-warm",
  neutral: "font-mono text-xs font-semibold uppercase tracking-[0.12em] text-ink-soft",
};

export function StatusStamp({
  kind,
  label,
  detail,
  block = false,
  className,
  ...props
}: StatusStampProps) {
  if (block) {
    return (
      <div
        data-status-kind={kind}
        className={cn(
          "rounded-2xl px-4 py-3",
          CONTAINER_STYLES[kind],
          className,
        )}
        {...(props as React.HTMLAttributes<HTMLDivElement>)}
      >
        <p className={LABEL_STYLES[kind]}>{label}</p>
        {detail ? (
          <p className="mt-1 text-sm leading-6 text-ink-soft">{detail}</p>
        ) : null}
      </div>
    );
  }

  return (
    <span
      data-status-kind={kind}
      className={cn(
        "inline-flex flex-wrap items-baseline gap-x-2 gap-y-0.5 rounded-lg px-2.5 py-1",
        CONTAINER_STYLES[kind],
        className,
      )}
      {...props}
    >
      <span className={LABEL_STYLES[kind]}>{label}</span>
      {detail ? (
        <span className="text-xs leading-5 text-ink-soft">{detail}</span>
      ) : null}
    </span>
  );
}
