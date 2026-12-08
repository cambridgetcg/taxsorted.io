import * as React from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * Common Reader Amounts pattern (docs/design/brand/BRAND.md §4).
 *
 * Rules enforced by structure:
 * - The figure itself is always ink (never brick, red, or green).
 * - Direction and due date are carried in plain words beside the figure,
 *   never by a colour, sign, or arrow alone.
 * - An overdue state sits beside the figure in the attention pattern rather
 *   than recolouring the amount.
 */
export interface TaxAmountProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Pre-formatted monetary amount (e.g. "£1,240" or "£86.40"). Always rendered in ink. */
  amount: string;
  /** Plain-English direction or meaning (e.g. "You owe HMRC", "HMRC owes you"). */
  direction?: string;
  /** Optional due date or period note in words (e.g. "due 31 January 2027"). */
  dueNote?: string;
  /** Optional overdue notice in words (e.g. "Overdue since 1 February"). */
  overdueSince?: string;
  /** Visual scale for the figure. */
  size?: "sm" | "md" | "lg";
}

const AMOUNT_SIZE: Record<NonNullable<TaxAmountProps["size"]>, string> = {
  sm: "text-base font-semibold",
  md: "text-xl font-semibold",
  lg: "text-3xl font-bold tracking-tight",
};

export function TaxAmount({
  amount,
  direction,
  dueNote,
  overdueSince,
  size = "md",
  className,
  ...props
}: TaxAmountProps) {
  return (
    <div
      data-pattern="tax-amount"
      className={cn("flex flex-wrap items-baseline gap-x-2.5 gap-y-1 text-ink", className)}
      {...props}
    >
      {direction ? <span className="text-sm font-medium text-ink-soft">{direction}</span> : null}
      <span className={cn("font-mono tabular-nums text-ink", AMOUNT_SIZE[size])}>{amount}</span>
      {dueNote ? (
        <span className="text-sm text-ink-soft">
          <span aria-hidden="true">· </span>
          {dueNote}
        </span>
      ) : null}
      {overdueSince ? (
        <span className="inline-flex items-center rounded-md border border-warm/40 bg-warm/5 px-2 py-0.5 text-xs font-semibold text-warm">
          {overdueSince}
        </span>
      ) : null}
    </div>
  );
}

/**
 * Common Reader Provenance figure (docs/design/brand/BRAND.md §4).
 *
 * Highlights a figure derived from the person's own records with the primrose
 * band behind ink ("Derive, never key", made visible). It explains where the
 * figure came from and never claims "correct". Keeps any optional link on its
 * own row below so heather never touches primrose.
 */
export interface ProvenanceFigureProps extends React.HTMLAttributes<HTMLDivElement> {
  label: string;
  amount: string;
  /** Plain-English provenance line (e.g. "From your records, not typed in · derived from 12 entries"). */
  provenance: string;
  /** Optional link to inspect the calculation or source entries. */
  howHref?: string;
  howLabel?: string;
}

export function ProvenanceFigure({
  label,
  amount,
  provenance,
  howHref,
  howLabel = "See how",
  className,
  ...props
}: ProvenanceFigureProps) {
  return (
    <div
      data-pattern="provenance-figure"
      className={cn("rounded-2xl border border-line bg-surface p-5 text-ink", className)}
      {...props}
    >
      <p className="font-mono text-xs font-semibold uppercase tracking-[0.12em] text-ink-soft">
        {label}
      </p>
      <p className="mt-2 font-mono text-3xl font-bold tracking-tight tabular-nums text-ink">
        <span className="ts-provenance">{amount}</span>
      </p>
      <p className="mt-2 text-sm leading-6 text-ink-soft">{provenance}</p>
      {howHref ? (
        <p className="mt-2.5">
          <Link href={howHref} className="ts-link text-sm font-medium">
            {howLabel}
          </Link>
        </p>
      ) : null}
    </div>
  );
}
