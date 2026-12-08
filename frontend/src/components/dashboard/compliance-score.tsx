"use client";

import { BarChart3 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusStamp, type StatusStampKind } from "@/components/ui/status-stamp";
import { AttentionNote } from "@/components/ui/attention-note";
import type { ComplianceData, ScoreLevel } from "@/types/dashboard";

interface ComplianceScoreProps {
  data: ComplianceData | null;
  isLoading?: boolean;
}

/**
 * Common Reader filing record summary (BRAND.md §4 & §12.5):
 * replaces the green/yellow/red traffic-light ring with calm ink geometry,
 * words-plus-edge status stamps, and brick attention only when overdue items
 * actually exist.
 */
const SCORE_CONFIG: Record<
  ScoreLevel,
  {
    label: string;
    stampKind: StatusStampKind;
  }
> = {
  excellent: {
    label: "On track this year",
    stampKind: "recorded",
  },
  good: {
    label: "Mostly on time",
    stampKind: "recorded",
  },
  "needs-improvement": {
    label: "NEEDS ATTENTION",
    stampKind: "attention",
  },
  "no-data": {
    label: "NO DATA YET",
    stampKind: "neutral",
  },
};

function getScoreLevel(score: number | null): ScoreLevel {
  if (score === null) return "no-data";
  if (score >= 90) return "excellent";
  if (score >= 70) return "good";
  return "needs-improvement";
}

export function ComplianceScore({ data, isLoading }: ComplianceScoreProps) {
  if (isLoading) {
    return <ComplianceScoreSkeleton />;
  }

  const scoreLevel = getScoreLevel(data?.score ?? null);
  const config = SCORE_CONFIG[scoreLevel];
  const hasData = data && data.score !== null;

  return (
    <Card className="border-line bg-surface">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-lg text-ink">
          <BarChart3 aria-hidden="true" className="h-5 w-5 text-ink-soft" />
          Filing record
        </CardTitle>
      </CardHeader>
      <CardContent className="text-center">
        {/* Circular Progress — neutral ink on hairline track, never traffic-light colours */}
        <div className="relative mx-auto h-32 w-32">
          <svg
            className="h-32 w-32 -rotate-90 transform"
            role="img"
            aria-label={
              hasData
                ? `${data.score}% — ${data.onTimeCount} of ${data.totalCount} filings on time`
                : "No filing record yet"
            }
          >
            <circle
              cx="64"
              cy="64"
              r="56"
              stroke="currentColor"
              strokeWidth="8"
              fill="none"
              className="text-line"
            />
            {hasData && (
              <circle
                cx="64"
                cy="64"
                r="56"
                stroke="currentColor"
                strokeWidth="8"
                fill="none"
                strokeLinecap="round"
                className="text-ink"
                strokeDasharray={`${((data.score ?? 0) / 100) * 352} 352`}
              />
            )}
          </svg>
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="font-mono text-3xl font-bold tabular-nums text-ink">
              {hasData ? `${data.score}%` : "--"}
            </span>
          </div>
        </div>

        <div className="mt-4 flex justify-center">
          <StatusStamp kind={config.stampKind} label={config.label} />
        </div>

        {hasData ? (
          <>
            <p className="mt-3 text-sm text-ink-soft">
              {data.onTimeCount} of {data.totalCount} filings on time this year
            </p>
            {data.overdueCount > 0 && (
              <AttentionNote role="status" title="Overdue" className="mt-3 text-left">
                <p className="text-sm text-ink">
                  {data.overdueCount} overdue filing
                  {data.overdueCount > 1 ? "s" : ""} — review and file when ready.
                </p>
              </AttentionNote>
            )}
          </>
        ) : (
          <p className="mt-3 text-sm text-ink-soft">
            Complete your first filing to see your on-time record.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function ComplianceScoreSkeleton() {
  return (
    <Card className="border-line bg-surface">
      <CardHeader className="pb-2">
        <div className="flex items-center gap-2">
          <Skeleton className="h-5 w-5 rounded" />
          <Skeleton className="h-5 w-36" />
        </div>
      </CardHeader>
      <CardContent className="flex flex-col items-center">
        <Skeleton className="h-32 w-32 rounded-full" />
        <Skeleton className="mt-4 h-6 w-28" />
        <Skeleton className="mt-2 h-4 w-40" />
      </CardContent>
    </Card>
  );
}

export { ComplianceScoreSkeleton };
