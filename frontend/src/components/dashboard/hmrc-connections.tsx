"use client";

import Link from "next/link";
import { Link2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusStamp, type StatusStampKind } from "@/components/ui/status-stamp";
import { AttentionNote } from "@/components/ui/attention-note";
import type { HMRCConnection, ConnectionStatus } from "@/types/dashboard";

interface HMRCConnectionsProps {
  connections: HMRCConnection[];
  isLoading?: boolean;
}

const STATUS_CONFIG: Record<
  ConnectionStatus,
  {
    stampKind: StatusStampKind;
    label: string;
    action?: string;
  }
> = {
  connected: {
    stampKind: "recorded",
    label: "Connected",
  },
  "not-connected": {
    stampKind: "not-final",
    label: "NOT CONNECTED",
    action: "Connect",
  },
  expiring: {
    stampKind: "attention",
    label: "EXPIRES SOON",
    action: "Renew",
  },
  expired: {
    stampKind: "attention",
    label: "EXPIRED",
    action: "Reconnect",
  },
};

export function HMRCConnections({
  connections,
  isLoading,
}: HMRCConnectionsProps) {
  if (isLoading) {
    return <HMRCConnectionsSkeleton />;
  }

  const needsAttention = connections.some(
    (c) => c.status === "not-connected" || c.status === "expiring" || c.status === "expired"
  );

  return (
    <Card className="border-line bg-surface">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="flex items-center gap-2 text-lg text-ink">
          <Link2 aria-hidden="true" className="h-5 w-5 text-ink-soft" />
          HMRC Connections
        </CardTitle>
        <Link
          href="/settings/connections"
          className="ts-link text-sm font-medium"
        >
          Manage
        </Link>
      </CardHeader>
      <CardContent>
        {connections.length === 0 ? (
          <HMRCConnectionsEmpty />
        ) : (
          <div className="space-y-3">
            {connections.map((connection) => (
              <ConnectionRow key={connection.type} connection={connection} />
            ))}
            {needsAttention && (
              <AttentionNote role="status" title="Connection needed" className="mt-3">
                <p className="text-sm text-ink">
                  Connect or renew each HMRC service before submitting filings directly.
                </p>
              </AttentionNote>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function ConnectionRow({ connection }: { connection: HMRCConnection }) {
  const config = STATUS_CONFIG[connection.status];
  const detailText =
    connection.status === "connected" && connection.identifier
      ? `Connected — ${connection.identifier}`
      : connection.status === "expiring" && connection.daysUntilExpiry
        ? `Expires in ${connection.daysUntilExpiry} days`
        : undefined;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-paper/50 p-3.5">
      <div className="space-y-1">
        <div className="font-medium text-ink">
          {connection.displayName}
        </div>
        <StatusStamp
          kind={config.stampKind}
          label={connection.status === "connected" ? (detailText ?? config.label) : config.label}
          detail={connection.status === "connected" ? undefined : detailText}
        />
      </div>
      {config.action && (
        <Button variant="outline" size="sm" asChild>
          <Link href={`/settings/connections/${connection.type}`}>
            {config.action}
          </Link>
        </Button>
      )}
    </div>
  );
}

function HMRCConnectionsEmpty() {
  return (
    <div className="py-4 text-center">
      <p className="mb-4 text-sm text-ink-soft">
        Connect to HMRC to submit your tax returns directly.
      </p>
      <Button variant="outline" asChild>
        <Link href="/settings/connections">Set Up Connections</Link>
      </Button>
    </div>
  );
}

function HMRCConnectionsSkeleton() {
  return (
    <Card className="border-line bg-surface">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <div className="flex items-center gap-2">
          <Skeleton className="h-5 w-5 rounded" />
          <Skeleton className="h-5 w-36" />
        </div>
        <Skeleton className="h-4 w-16" />
      </CardHeader>
      <CardContent>
        <div className="space-y-3">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="flex items-center justify-between rounded-xl border border-line p-3.5"
            >
              <div className="space-y-2">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-5 w-36" />
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

export { HMRCConnectionsSkeleton };
