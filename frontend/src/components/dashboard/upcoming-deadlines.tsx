"use client";

import Link from "next/link";
import { Calendar, ArrowRight } from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusStamp, type StatusStampKind } from "@/components/ui/status-stamp";
import type { Deadline, DeadlineGroup } from "@/types/dashboard";

interface UpcomingDeadlinesProps {
  deadlineGroups: DeadlineGroup[];
  isLoading?: boolean;
}

const URGENCY_STAMP: Record<"critical" | "warning" | "normal", StatusStampKind> = {
  critical: "attention",
  warning: "not-final",
  normal: "neutral",
};

export function UpcomingDeadlines({
  deadlineGroups,
  isLoading,
}: UpcomingDeadlinesProps) {
  if (isLoading) {
    return <UpcomingDeadlinesSkeleton />;
  }

  const totalDeadlines = deadlineGroups.reduce(
    (acc, group) => acc + group.deadlines.length,
    0
  );

  return (
    <Card className="border-line bg-surface">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-lg text-ink">
          <Calendar aria-hidden="true" className="h-5 w-5 text-ink-soft" />
          Upcoming deadlines
        </CardTitle>
      </CardHeader>
      <CardContent>
        {totalDeadlines === 0 ? (
          <UpcomingDeadlinesEmpty />
        ) : (
          <div className="space-y-6">
            {deadlineGroups.slice(0, 3).map((group) => (
              <DeadlineMonth key={group.monthYear} group={group} />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function DeadlineMonth({ group }: { group: DeadlineGroup }) {
  return (
    <div>
      <h3 className="mb-3 font-mono text-xs font-semibold uppercase tracking-[0.12em] text-ink-soft">
        {group.monthYear}
      </h3>
      <div className="space-y-3">
        {group.deadlines.slice(0, 3).map((deadline) => (
          <DeadlineRow key={deadline.id} deadline={deadline} />
        ))}
      </div>
    </div>
  );
}

function DeadlineRow({ deadline }: { deadline: Deadline }) {
  const stampKind = URGENCY_STAMP[deadline.urgencyIndicator];
  const daysText =
    deadline.daysRemaining <= 0
      ? "Due today"
      : deadline.daysRemaining === 1
        ? "1 day left"
        : `${deadline.daysRemaining} days left`;

  return (
    <div className="flex flex-wrap items-center gap-4 rounded-xl border border-line bg-paper/50 p-3.5 transition-colors hover:border-line-strong">
      {/* Date Box */}
      <div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl border border-line bg-surface text-center">
        <span className="font-mono text-lg font-semibold tabular-nums text-ink">
          {deadline.dayOfMonth}
        </span>
        <span className="font-mono text-[0.6875rem] uppercase text-ink-soft">{deadline.monthAbbrev}</span>
      </div>

      {/* Filing Info */}
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium text-ink">
          {deadline.displayName}
        </div>
        <div className="truncate text-sm text-ink-soft">
          {deadline.description}
        </div>
      </div>

      {/* Days Remaining — words plus edge shape, never bare colour dot */}
      <div className="hidden sm:block">
        <StatusStamp kind={stampKind} label={daysText} />
      </div>

      {/* Amount — always ink, tabular-nums */}
      {deadline.amount && (
        <div className="hidden whitespace-nowrap font-mono text-sm font-semibold tabular-nums text-ink md:block">
          {formatCurrency(deadline.amount)}
        </div>
      )}

      {/* Action button — only when there's a real page to act on */}
      {deadline.actionLabel && deadline.actionHref && (
        <Button variant="outline" size="sm" asChild>
          <Link href={deadline.actionHref}>
            {deadline.actionLabel}
            <ArrowRight aria-hidden="true" className="ml-1 h-3 w-3" />
          </Link>
        </Button>
      )}
    </div>
  );
}

function UpcomingDeadlinesEmpty() {
  return (
    <div className="rounded-xl border border-line bg-paper px-4 py-7 text-center">
      <Calendar aria-hidden="true" className="mx-auto h-10 w-10 text-ink-faint" strokeWidth={1.5} />
      <h3 className="mt-3 font-medium text-ink">No upcoming deadlines</h3>
      <p className="mt-1 text-sm text-ink-soft">
        No further deadlines are listed right now.
      </p>
    </div>
  );
}

function UpcomingDeadlinesSkeleton() {
  return (
    <Card className="border-line bg-surface">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <div className="flex items-center gap-2">
          <Skeleton className="h-5 w-5 rounded" />
          <Skeleton className="h-5 w-40" />
        </div>
        <Skeleton className="h-4 w-28" />
      </CardHeader>
      <CardContent>
        <div className="space-y-6">
          {[1, 2].map((month) => (
            <div key={month}>
              <Skeleton className="mb-3 h-4 w-32" />
              <div className="space-y-3">
                {[1, 2].map((row) => (
                  <div
                    key={row}
                    className="flex items-center gap-4 rounded-xl border border-line p-3.5"
                  >
                    <Skeleton className="h-12 w-12 rounded-xl" />
                    <div className="flex-1">
                      <Skeleton className="h-4 w-32" />
                      <Skeleton className="mt-1 h-3 w-48" />
                    </div>
                    <Skeleton className="h-5 w-20" />
                    <Skeleton className="h-8 w-20" />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

export { UpcomingDeadlinesSkeleton };
