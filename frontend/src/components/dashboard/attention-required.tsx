"use client";

import Link from "next/link";
import { ArrowRight, Clock } from "lucide-react";
import { cn, formatCurrency, formatDate } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusStamp } from "@/components/ui/status-stamp";
import { TaxAmount } from "@/components/ui/tax-amount";
import type { AttentionFiling, UrgencyLevel } from "@/types/dashboard";

interface AttentionRequiredProps {
  filings: AttentionFiling[];
  isLoading?: boolean;
}

const URGENCY_STYLES: Record<
  UrgencyLevel,
  {
    container: string;
    timingRow: string;
    stampKind: "attention" | "not-final";
    stampLabel: string;
  }
> = {
  overdue: {
    container: "border-[1.5px] border-warm/40 bg-warm/5",
    timingRow: "border border-warm/30 bg-surface text-warm",
    stampKind: "attention",
    stampLabel: "OVERDUE",
  },
  critical: {
    container: "border-[1.5px] border-warm/40 bg-warm/5",
    timingRow: "border border-warm/30 bg-surface text-warm",
    stampKind: "attention",
    stampLabel: "DUE SOON",
  },
  warning: {
    container: "border-[1.5px] border-dashed border-line-strong bg-paper",
    timingRow: "border border-line bg-surface text-ink",
    stampKind: "not-final",
    stampLabel: "UPCOMING",
  },
};

export function AttentionRequired({ filings, isLoading }: AttentionRequiredProps) {
  if (isLoading) {
    return <AttentionRequiredSkeleton />;
  }

  return (
    <Card className="border-line bg-surface">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="flex items-center gap-2 text-lg text-ink">
          <Clock aria-hidden="true" className="h-5 w-5 text-ink-soft" />
          Needs your attention
        </CardTitle>
      </CardHeader>
      <CardContent>
        {filings.length === 0 ? (
          <AttentionRequiredEmpty />
        ) : (
          <div className="space-y-4">
            {filings.map((filing) => (
              <AttentionCard key={filing.id} filing={filing} />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function AttentionCard({ filing }: { filing: AttentionFiling }) {
  const styles = URGENCY_STYLES[filing.urgency];
  const daysText =
    filing.daysRemaining < 0
      ? `${Math.abs(filing.daysRemaining)} days overdue`
      : filing.daysRemaining === 0
        ? "Due today"
        : filing.daysRemaining === 1
          ? "1 day remaining"
          : `${filing.daysRemaining} days remaining`;

  const actionLabel = filing.urgency === "overdue" ? "File now" : "File";

  return (
    <div className={cn("rounded-2xl p-4", styles.container)}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-ink">{filing.displayName}</h3>
          <p className="mt-0.5 text-sm text-ink-soft">
            Period: {filing.periodDescription}
          </p>
          <p className="text-sm text-ink-soft">
            {filing.urgency === "overdue" ? "Was due" : "Due"}:{" "}
            {formatDate(filing.dueDate)}
          </p>
        </div>
        <StatusStamp kind={styles.stampKind} label={styles.stampLabel} />
      </div>

      <div
        className={cn(
          "mt-3 flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium",
          styles.timingRow
        )}
      >
        <Clock aria-hidden="true" className="h-4 w-4 shrink-0" />
        <span>
          {daysText}
          {filing.penaltyInfo ? ` — ${filing.penaltyInfo}` : ""}
        </span>
      </div>

      {filing.amount ? (
        <div className="mt-3">
          <TaxAmount
            size="sm"
            direction={filing.amountLabel || "Amount"}
            amount={formatCurrency(filing.amount)}
          />
        </div>
      ) : null}

      {filing.actionHref ? (
        <div className="mt-4">
          <Button asChild className="w-full sm:w-auto">
            <Link href={filing.actionHref}>
              {actionLabel}
              <ArrowRight aria-hidden="true" className="ml-2 h-4 w-4" />
            </Link>
          </Button>
        </div>
      ) : (
        <p className="mt-4 text-sm text-ink-soft">Filing for this isn’t available yet.</p>
      )}
    </div>
  );
}

function AttentionRequiredEmpty() {
  return (
    <div className="rounded-xl border border-line bg-paper px-4 py-7 text-center">
      <h3 className="font-medium text-ink">Nothing urgent right now</h3>
      <p className="mt-1 text-sm text-ink-soft">
        Nothing needs your attention right now.
      </p>
    </div>
  );
}

function AttentionRequiredSkeleton() {
  return (
    <Card className="border-line bg-surface">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <div className="flex items-center gap-2">
          <Skeleton className="h-5 w-5 rounded" />
          <Skeleton className="h-5 w-40" />
        </div>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          {[1, 2].map((i) => (
            <div key={i} className="rounded-2xl border border-line p-4">
              <div className="flex items-start gap-3">
                <div className="flex-1">
                  <Skeleton className="h-5 w-32" />
                  <Skeleton className="mt-2 h-4 w-48" />
                  <Skeleton className="mt-1 h-4 w-36" />
                </div>
              </div>
              <Skeleton className="mt-3 h-8 w-full rounded-xl" />
              <Skeleton className="mt-4 h-10 w-32" />
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

export { AttentionRequiredSkeleton };
