"use client";

import Link from "next/link";
import { Compass, ChevronRight, Send, BarChart3, Plus, FileText, Download, Upload } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusStamp } from "@/components/ui/status-stamp";
import type { QuickAction, QuickActionIconName } from "@/types/dashboard";

const ACTION_ICONS: Record<QuickActionIconName, LucideIcon> = {
  send: Send,
  "bar-chart-3": BarChart3,
  plus: Plus,
  "file-text": FileText,
  download: Download,
  upload: Upload,
};

interface QuickActionsProps {
  actions: QuickAction[];
  isLoading?: boolean;
}

export function QuickActions({ actions, isLoading }: QuickActionsProps) {
  if (isLoading) {
    return <QuickActionsSkeleton />;
  }

  return (
    <Card className="border-line bg-surface">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-lg text-ink">
          <Compass aria-hidden="true" className="h-5 w-5 text-ink-soft" />
          Quick Actions
        </CardTitle>
      </CardHeader>
      <CardContent>
        {actions.length === 0 ? (
          <QuickActionsEmpty />
        ) : (
          <div className="space-y-2">
            {actions.map((action) => (
              <ActionRow key={action.id} action={action} />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function ActionRow({ action }: { action: QuickAction }) {
  const ActionIcon = ACTION_ICONS[action.icon];

  const inner = (
    <>
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-surface-muted">
        <ActionIcon aria-hidden="true" className="h-4 w-4 text-ink-soft" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="font-medium text-ink">{action.title}</div>
        <div className="truncate text-sm text-ink-soft">{action.subtitle}</div>
      </div>
      {action.href ? (
        <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-accent" />
      ) : (
        <StatusStamp kind="not-final" label="NOT YET" />
      )}
    </>
  );

  // Only render a link when there's a real page to go to.
  if (!action.href) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-dashed border-line bg-paper/60 p-3">
        {inner}
      </div>
    );
  }

  return (
    <Link
      href={action.href}
      className="flex items-center gap-3 rounded-xl border border-line bg-surface p-3 transition-colors hover:border-line-strong hover:bg-accent-soft/50"
    >
      {inner}
    </Link>
  );
}

function QuickActionsEmpty() {
  return (
    <div className="py-4 text-center text-sm text-ink-soft">
      No actions available right now.
    </div>
  );
}

function QuickActionsSkeleton() {
  return (
    <Card className="border-line bg-surface">
      <CardHeader className="pb-2">
        <div className="flex items-center gap-2">
          <Skeleton className="h-5 w-5 rounded" />
          <Skeleton className="h-5 w-28" />
        </div>
      </CardHeader>
      <CardContent>
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="flex items-center gap-3 rounded-xl border border-line p-3"
            >
              <Skeleton className="h-9 w-9 rounded-xl" />
              <div className="flex-1">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="mt-1 h-3 w-40" />
              </div>
              <Skeleton className="h-4 w-4" />
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

export { QuickActionsSkeleton };
