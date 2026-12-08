"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, ArrowLeft, CheckCircle, HelpCircle } from "lucide-react";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { buttonVariants } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { VATReturnForm } from "@/components/vat";
import { api, ApiError, type ApiEntity, type ApiSubmission, type RailStatus } from "@/lib/api";
import type { VATObligation, VATReturnData } from "@taxsorted/engine/uk/vat";
import { formatDate, formatPeriod } from "@/lib/utils";
import {
  classifyVatSubmissionError,
  vatContextKey,
  type VatReviewContext,
  type VatSubmissionOutcome,
} from "@/lib/vat-review-context";

interface BoundReceipt {
  contextKey: string;
  entityName: string | null;
  vrn: string | null;
  submission: ApiSubmission;
}

export default function FileClient() {
  const params = useSearchParams();
  const entityId = params.get("e");
  const periodKey = params.get("period");
  const routeKey = `${entityId ?? ""}::${periodKey ?? ""}`;

  const [activeRouteKey, setActiveRouteKey] = useState(routeKey);
  const [entity, setEntity] = useState<ApiEntity | null>(null);
  const [obligation, setObligation] = useState<VATObligation | null>(null);
  const [loading, setLoading] = useState(Boolean(entityId && periodKey));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [outcome, setOutcome] = useState<VatSubmissionOutcome | null>(null);
  const [boundReceipt, setBoundReceipt] = useState<BoundReceipt | null>(null);
  const [rail, setRail] = useState<RailStatus | null>(null);

  const loadOpRef = useRef(0);
  const submitOpRef = useRef(0);
  const activeRouteRef = useRef(routeKey);

  // Immediately wipe context-bound state when navigating between entities or periods.
  if (activeRouteKey !== routeKey) {
    setActiveRouteKey(routeKey);
    setEntity(null);
    setObligation(null);
    setLoadError(null);
    setSubmitting(false);
    setOutcome(null);
    setBoundReceipt(null);
    setLoading(Boolean(entityId && periodKey));
  }

  useEffect(() => {
    activeRouteRef.current = routeKey;
    loadOpRef.current += 1;
    submitOpRef.current += 1;
  }, [routeKey]);

  useEffect(() => {
    let active = true;
    api
      .railStatus()
      .then((status) => {
        if (active) setRail(status);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!entityId || !periodKey) return;
    const opId = ++loadOpRef.current;
    const expectedRoute = `${entityId}::${periodKey}`;

    void Promise.allSettled([api.obligations(entityId), api.getEntity(entityId)]).then(
      ([obligationsResult, entityResult]) => {
        if (loadOpRef.current !== opId || activeRouteRef.current !== expectedRoute) {
          return;
        }

        if (entityResult.status === "fulfilled" && entityResult.value?.entity) {
          setEntity(entityResult.value.entity);
        }

        if (obligationsResult.status === "rejected") {
          const err = obligationsResult.reason;
          setLoadError(
            err instanceof ApiError
              ? err.message
              : "We can't reach our server right now — nothing was lost. Try again in a minute.",
          );
          setLoading(false);
          return;
        }

        const match = (obligationsResult.value?.obligations ?? []).find(
          (o) => o.periodKey === periodKey,
        );
        if (match) {
          setObligation(match);
        } else {
          setLoadError(
            "That period isn't open for this business — go back to your VAT home and pick again.",
          );
        }
        setLoading(false);
      },
    );
  }, [entityId, periodKey]);

  if (!entityId || !periodKey) {
    return (
      <Shell entityId={entityId}>
        <Alert>
          <AlertTitle>Nothing to file here</AlertTitle>
          <AlertDescription>
            Pick a period from your{" "}
            <Link className="underline" href={entityId ? `/vat/?e=${entityId}` : "/vat/"}>
              VAT home
            </Link>
            .
          </AlertDescription>
        </Alert>
      </Shell>
    );
  }

  const currentContextKey = vatContextKey(entityId, entity?.vrn ?? null, periodKey);
  const receipt =
    boundReceipt && boundReceipt.contextKey === currentContextKey
      ? boundReceipt
      : null;

  const fileIt = async (data: VATReturnData, reviewContext: VatReviewContext) => {
    const expectedRoute = `${entityId}::${periodKey}`;
    const expectedContextKey = vatContextKey(entityId, entity?.vrn ?? null, periodKey);

    // Refuse to send if the reviewed snapshot does not match the active context.
    if (
      reviewContext.entityId !== entityId ||
      reviewContext.periodKey !== periodKey ||
      reviewContext.vrn !== (entity?.vrn ?? null) ||
      data.periodKey !== periodKey
    ) {
      setOutcome({
        kind: "validation_failed",
        title: "Return context changed — nothing was sent",
        message:
          "The active business, VRN or period changed after your review. Please review the figures for this return again.",
        nextStep: "Check the business, VRN and period shown below, then click Review figures.",
        blocksBlindRetry: false,
      });
      return;
    }

    const opId = ++submitOpRef.current;
    setSubmitting(true);
    setOutcome(null);

    try {
      const result = await api.fileReturn(entityId, reviewContext.values);
      if (submitOpRef.current !== opId || activeRouteRef.current !== expectedRoute) {
        return;
      }

      if (!result?.submission || result.submission.period_key !== periodKey) {
        setOutcome({
          kind: "delivery_unknown",
          title: "Delivery outcome unknown",
          message:
            "The response did not match this period cleanly, so TaxSorted cannot confirm the receipt here.",
          nextStep:
            "Go back to your VAT home page, press Refresh, and inspect Receipts before trying again.",
          blocksBlindRetry: true,
        });
        return;
      }

      setBoundReceipt({
        contextKey: expectedContextKey,
        entityName: entity?.name ?? null,
        vrn: entity?.vrn ?? null,
        submission: result.submission,
      });
    } catch (e) {
      if (submitOpRef.current !== opId || activeRouteRef.current !== expectedRoute) {
        return;
      }
      setOutcome(classifyVatSubmissionError(e));
    } finally {
      if (submitOpRef.current === opId && activeRouteRef.current === expectedRoute) {
        setSubmitting(false);
      }
    }
  };

  return (
    <Shell entityId={entityId}>
      {receipt ? (
        <Card className="border-line-strong bg-surface">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-ink">
              <CheckCircle aria-hidden="true" className="h-6 w-6 text-ink" />
              Filed. Receipted.
            </CardTitle>
            <CardDescription>
              HMRC accepted the return for{" "}
              {formatPeriod(obligation?.start ?? "", obligation?.end ?? "")}. The receipt is
              saved with this business — you&apos;ll find it on your VAT home page.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-base">
            {receipt.entityName && (
              <ReceiptLine label="Business" value={receipt.entityName} />
            )}
            {receipt.vrn && <ReceiptLine label="VAT number (VRN)" value={receipt.vrn} />}
            <ReceiptLine
              label="Period"
              value={
                obligation
                  ? `${formatPeriod(obligation.start, obligation.end)} (HMRC code ${receipt.submission.period_key})`
                  : `HMRC period code ${receipt.submission.period_key}`
              }
            />
            <ReceiptLine
              label="Processed"
              value={
                receipt.submission.receipt.processingDate
                  ? formatDate(receipt.submission.receipt.processingDate)
                  : "—"
              }
            />
            <ReceiptLine
              label="HMRC's reference number (keep this)"
              value={receipt.submission.receipt.formBundleNumber ?? "—"}
            />
            {receipt.submission.receipt.chargeRefNumber && (
              <ReceiptLine
                label="HMRC's payment reference (keep this)"
                value={receipt.submission.receipt.chargeRefNumber}
              />
            )}
            <div className="pt-2">
              <Badge variant="outline">{receipt.submission.hmrc_env}</Badge>
              {receipt.submission.hmrc_env === "sandbox" && (
                <span className="ml-2 text-ink-soft">
                  practice money — real filing arrives with HMRC&apos;s approval
                </span>
              )}
            </div>
            <div className="pt-4">
              <Link href={`/vat/?e=${entityId}`} className={buttonVariants()}>
                Back to your VAT home
              </Link>
            </div>
          </CardContent>
        </Card>
      ) : loading ? (
        <p role="status" className="text-base text-ink-soft">
          Loading the period…
        </p>
      ) : loadError ? (
        <Alert>
          <AlertTitle>Can&apos;t file just now</AlertTitle>
          <AlertDescription>{loadError}</AlertDescription>
        </Alert>
      ) : obligation ? (
        <>
          {rail?.env === "sandbox" && (
            <div className="mb-6 flex flex-wrap items-center gap-2 text-base text-ink-soft">
              <Badge variant="outline">sandbox</Badge>
              <span>
                This files to HMRC&apos;s test system (the sandbox) — the real steps, practice
                money.
              </span>
            </div>
          )}
          {outcome && <OutcomeBanner outcome={outcome} entityId={entityId} />}
          <VATReturnForm
            entityId={entityId}
            entityName={entity?.name}
            vrn={entity?.vrn ?? null}
            hmrcEnv={entity?.hmrc_env ?? rail?.env ?? null}
            obligation={obligation}
            onSubmit={fileIt}
            isSubmitting={submitting}
            mode="file"
            cancelHref={`/vat/?e=${entityId}`}
            submissionBlocked={Boolean(outcome?.blocksBlindRetry)}
            submissionBlockedReason={outcome?.blocksBlindRetry ? outcome.nextStep : undefined}
          />
        </>
      ) : null}
    </Shell>
  );
}

function OutcomeBanner({
  outcome,
  entityId,
}: {
  outcome: VatSubmissionOutcome;
  entityId: string;
}) {
  const isUncertain =
    outcome.kind === "delivery_unknown" || outcome.kind === "accepted_unrecorded";
  const Icon = isUncertain ? HelpCircle : AlertTriangle;
  const statusLabel =
    outcome.kind === "delivery_unknown"
      ? "Outcome unknown"
      : outcome.kind === "accepted_unrecorded"
        ? "Accepted — receipt not saved"
        : outcome.kind === "already_filed"
          ? "Already filed"
          : outcome.kind === "validation_failed"
            ? "Validation failed"
            : "Proven not sent";

  return (
    <Alert
      role="alert"
      className="mb-6 border-warm bg-warm/5 text-ink"
      data-outcome-kind={outcome.kind}
    >
      <Icon aria-hidden="true" className="h-4 w-4 text-warm" />
      <AlertTitle className="flex flex-wrap items-center gap-2 text-ink">
        <span>{outcome.title}</span>
        <span className="inline-flex items-center rounded-full border border-warm/50 px-2.5 py-0.5 text-xs font-normal text-ink">
          {statusLabel}
        </span>
      </AlertTitle>
      <AlertDescription className="mt-2 space-y-2 text-ink-soft">
        <p>{outcome.message}</p>
        <p className="font-medium text-ink">{outcome.nextStep}</p>
        {outcome.fieldIssues && outcome.fieldIssues.length > 0 && (
          <ul className="list-disc space-y-1 pl-5 text-sm text-ink">
            {outcome.fieldIssues.map((issue, idx) => (
              <li key={`${issue.field}-${idx}`}>
                <span className="font-medium">{issue.field}:</span> {issue.message}
              </li>
            ))}
          </ul>
        )}
        {(outcome.correlationId || outcome.intentId || outcome.attemptId) && (
          <dl className="mt-2 flex flex-wrap gap-x-6 gap-y-1 rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink-soft">
            {outcome.correlationId && (
              <div>
                <dt className="inline font-semibold text-ink">HMRC correlation ID: </dt>
                <dd className="inline font-mono">{outcome.correlationId}</dd>
              </div>
            )}
            {outcome.intentId && (
              <div>
                <dt className="inline font-semibold text-ink">Submission intent: </dt>
                <dd className="inline font-mono">{outcome.intentId}</dd>
              </div>
            )}
            {outcome.attemptId && (
              <div>
                <dt className="inline font-semibold text-ink">Attempt ID: </dt>
                <dd className="inline font-mono">{outcome.attemptId}</dd>
              </div>
            )}
          </dl>
        )}
        {outcome.blocksBlindRetry && (
          <div className="pt-2">
            <Link
              href={`/vat/?e=${entityId}`}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Go to VAT home and check receipts
            </Link>
          </div>
        )}
      </AlertDescription>
    </Alert>
  );
}

function Shell({ entityId, children }: { entityId: string | null; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 lg:px-8">
      <Breadcrumbs
        items={[
          { href: "/file", label: "File and pay" },
          { href: "/vat", label: "VAT" },
        ]}
        current="File a return"
        className="mb-4"
      />
      <div className="mb-6 flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-ink">File a VAT return</h1>
          <p className="text-base text-ink-soft">
            Check the figures, tick to confirm, review the exact period and VRN, then send.
            You&apos;ll get a receipt from HM Revenue &amp; Customs (HMRC), confirmation that
            nothing was sent, or a clear notice if delivery could not be confirmed.
          </p>
        </div>
        <Link
          href={entityId ? `/vat/?e=${entityId}` : "/vat/"}
          className={buttonVariants({ variant: "ghost", size: "sm" })}
        >
          <ArrowLeft aria-hidden="true" className="mr-2 h-4 w-4" />
          Your VAT home
        </Link>
      </div>
      {children}
    </div>
  );
}

function ReceiptLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 border-b border-line pb-1 last:border-0">
      <span className="text-ink-soft">{label}</span>
      <span className="font-medium text-ink">{value}</span>
    </div>
  );
}
