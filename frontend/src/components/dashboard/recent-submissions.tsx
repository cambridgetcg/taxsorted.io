"use client";

import { useState } from "react";
import Link from "next/link";
import { Copy, FileText } from "lucide-react";
import { formatDate, formatReference } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusStamp, type StatusStampKind } from "@/components/ui/status-stamp";
import type { Submission, SubmissionStatus } from "@/types/dashboard";

interface RecentSubmissionsProps {
  submissions: Submission[];
  isLoading?: boolean;
}

const STATUS_CONFIG: Record<
  SubmissionStatus,
  {
    stampKind: StatusStampKind;
    label: string;
  }
> = {
  accepted: {
    stampKind: "recorded",
    label: "Accepted by HMRC",
  },
  processing: {
    stampKind: "not-final",
    label: "PROCESSING",
  },
  submitted: {
    stampKind: "not-final",
    label: "SUBMITTED",
  },
  rejected: {
    stampKind: "attention",
    label: "REJECTED",
  },
};

export function RecentSubmissions({
  submissions,
  isLoading,
}: RecentSubmissionsProps) {
  if (isLoading) {
    return <RecentSubmissionsSkeleton />;
  }

  return (
    <Card className="border-line bg-surface">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="flex items-center gap-2 text-lg text-ink">
          <FileText aria-hidden="true" className="h-5 w-5 text-ink-soft" />
          Recent Submissions
        </CardTitle>
        {submissions.length > 0 && (
          <Link
            href="/submissions"
            className="ts-link text-sm font-medium"
          >
            View All
          </Link>
        )}
      </CardHeader>
      <CardContent>
        {submissions.length === 0 ? (
          <RecentSubmissionsEmpty />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-line">
                  <th className="pb-3 text-left text-sm font-medium text-ink-soft">
                    Filing
                  </th>
                  <th className="pb-3 text-left text-sm font-medium text-ink-soft">
                    Period
                  </th>
                  <th className="hidden pb-3 text-left text-sm font-medium text-ink-soft sm:table-cell">
                    Submitted
                  </th>
                  <th className="pb-3 text-left text-sm font-medium text-ink-soft">
                    Status
                  </th>
                  <th className="hidden pb-3 text-left text-sm font-medium text-ink-soft md:table-cell">
                    Reference
                  </th>
                </tr>
              </thead>
              <tbody>
                {submissions.map((submission) => (
                  <SubmissionRow key={submission.id} submission={submission} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function SubmissionRow({ submission }: { submission: Submission }) {
  const [copied, setCopied] = useState(false);
  const statusConfig = STATUS_CONFIG[submission.status];

  const handleCopyReference = async () => {
    if (submission.hmrcReference) {
      await navigator.clipboard.writeText(submission.hmrcReference);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <tr className="border-b border-line/60 hover:bg-paper/60">
      <td className="py-3 text-sm font-medium text-ink">{submission.displayName}</td>
      <td className="py-3 text-sm text-ink-soft">
        {submission.periodDescription}
      </td>
      <td className="hidden py-3 text-sm text-ink-soft sm:table-cell">
        {formatDate(submission.submittedAt)}
      </td>
      <td className="py-3">
        <StatusStamp kind={statusConfig.stampKind} label={statusConfig.label} />
      </td>
      <td className="hidden py-3 text-sm text-ink-soft md:table-cell">
        {submission.hmrcReference ? (
          <button
            type="button"
            onClick={handleCopyReference}
            className="inline-flex items-center gap-1.5 rounded-lg border border-transparent px-2 py-1 text-ink transition-colors hover:border-line-strong hover:bg-surface-muted"
            title="Copy reference"
          >
            <span className="font-mono tabular-nums">
              {formatReference(submission.hmrcReference)}
            </span>
            {copied ? (
              <span className="font-mono text-xs font-semibold uppercase tracking-[0.1em] text-ink-soft">
                Copied
              </span>
            ) : (
              <Copy aria-hidden="true" className="h-3.5 w-3.5 text-ink-faint" />
            )}
          </button>
        ) : (
          <span className="text-ink-faint">—</span>
        )}
      </td>
    </tr>
  );
}

function RecentSubmissionsEmpty() {
  return (
    <div className="py-8 text-center">
      <FileText aria-hidden="true" className="mx-auto h-10 w-10 text-ink-faint" strokeWidth={1.5} />
      <h3 className="mt-4 font-medium text-ink">No submissions yet</h3>
      <p className="mt-1 text-sm text-ink-soft">
        Your submission history will appear here once you file your first
        return.
      </p>
    </div>
  );
}

function RecentSubmissionsSkeleton() {
  return (
    <Card className="border-line bg-surface">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <div className="flex items-center gap-2">
          <Skeleton className="h-5 w-5 rounded" />
          <Skeleton className="h-5 w-40" />
        </div>
        <Skeleton className="h-4 w-20" />
      </CardHeader>
      <CardContent>
        <div className="space-y-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="flex items-center gap-4 py-2">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-4 w-20" />
              <Skeleton className="hidden h-4 w-24 sm:block" />
              <Skeleton className="h-5 w-20" />
              <Skeleton className="hidden h-4 w-28 md:block" />
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

export { RecentSubmissionsSkeleton };
