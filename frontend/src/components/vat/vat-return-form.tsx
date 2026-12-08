"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle, Info, Loader2 } from "lucide-react";
import { cn, formatDate, formatPeriod } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import type { VATReturnData, VATObligation } from "@taxsorted/engine/uk/vat";
import { validateVATReturnData } from "@taxsorted/engine/uk/hmrc";
import { summarizeReturn, explainReturn } from "@taxsorted/engine/uk/vat";
import {
  MAX_NET_VAT_DUE_POUNDS,
  buildVatReturnDraft,
  createVatReviewContext,
  emptyVatBoxInputs,
  isVatReviewContextCurrent,
  vatContextKey,
  type EditableVatBoxKey,
  type VatBoxInputStrings,
  type VatBoxKey,
  type VatReviewContext,
} from "@/lib/vat-review-context";

interface VATReturnFormProps {
  entityId: string;
  obligation: VATObligation;
  onSubmit: (data: VATReturnData, reviewContext: VatReviewContext) => Promise<void>;
  isSubmitting?: boolean;
  /**
   * "prepare" (default): figures are saved, nothing is sent — the demo flow.
   * "file": consent means consent — the return goes to HMRC.
   * The two are never blurred; every word of copy follows this switch.
   */
  mode?: "prepare" | "file";
  /** Where Cancel leads. Defaults to the sample-books route. */
  cancelHref?: string;
  /** Entity display name shown in the bound review context (PG-05). */
  entityName?: string;
  /** Business VRN bound to the reviewed snapshot (PG-05). */
  vrn?: string | null;
  /** HMRC environment label when known ("sandbox" | "production"). */
  hmrcEnv?: string | null;
  /** When true, prevents blind resubmission (e.g. delivery_unknown or already_filed). */
  submissionBlocked?: boolean;
  submissionBlockedReason?: string;
}

// Each box: a plain-English label + one line of help, shown as visible text (not a hover tooltip).
interface BoxDefinition {
  box: number;
  label: string;
  help: string;
  decimal: boolean;
  calculated?: boolean;
}

const BOX_DEFINITIONS: Record<VatBoxKey, BoxDefinition> = {
  vatDueSales: {
    box: 1,
    label: "VAT you charged on sales",
    help: "The VAT you added to what you sold this period.",
    decimal: true,
  },
  vatDueAcquisitions: {
    box: 2,
    label: "VAT on goods bought from the EU",
    help: "Only if you move goods to/from the EU under the Northern Ireland rules. Otherwise leave at 0.",
    decimal: true,
  },
  totalVatDue: {
    box: 3,
    label: "Total VAT you charged",
    help: "Box 1 + Box 2. Worked out for you.",
    decimal: true,
    calculated: true,
  },
  vatReclaimedCurrPeriod: {
    box: 4,
    label: "VAT you can claim back on costs",
    help: "The VAT you paid on business purchases and can reclaim.",
    decimal: true,
  },
  netVatDue: {
    box: 5,
    label: "What you owe HMRC (or they owe you)",
    help: "The difference between Box 3 and Box 4. Worked out for you.",
    decimal: true,
    calculated: true,
  },
  totalValueSalesExVAT: {
    box: 6,
    label: "Total sales, before VAT",
    help: "Everything you sold this period, not counting the VAT.",
    decimal: false,
  },
  totalValuePurchasesExVAT: {
    box: 7,
    label: "Total purchases, before VAT",
    help: "Everything you bought for the business, not counting the VAT.",
    decimal: false,
  },
  totalValueGoodsSuppliedExVAT: {
    box: 8,
    label: "Goods sold to the EU, before VAT",
    help: "Only under the Northern Ireland rules. Otherwise leave at 0.",
    decimal: false,
  },
  totalAcquisitionsExVAT: {
    box: 9,
    label: "Goods bought from the EU, before VAT",
    help: "Only under the Northern Ireland rules. Otherwise leave at 0.",
    decimal: false,
  },
};

function formatBoxReadonlyValue(value: number, decimal: boolean): string {
  if (!Number.isFinite(value)) return "—";
  return decimal ? value.toFixed(2) : String(Math.round(value));
}

export function VATReturnForm({
  entityId,
  obligation,
  onSubmit,
  isSubmitting = false,
  mode = "prepare",
  cancelHref,
  entityName,
  vrn = null,
  hmrcEnv = null,
  submissionBlocked = false,
  submissionBlockedReason,
}: VATReturnFormProps) {
  const filing = mode === "file";
  const router = useRouter();
  const contextKey = vatContextKey(entityId, vrn, obligation.periodKey);

  const [boundContextKey, setBoundContextKey] = useState(contextKey);
  const [boxInputs, setBoxInputs] = useState<VatBoxInputStrings>(emptyVatBoxInputs);
  const [finalised, setFinalised] = useState(false);
  const [draftRevision, setDraftRevision] = useState(1);
  const [reviewedContext, setReviewedContext] = useState<VatReviewContext | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Context change (entity, VRN or obligation period) immediately clears any
  // prior draft and review approval so figures can never leak across returns.
  if (boundContextKey !== contextKey) {
    setBoundContextKey(contextKey);
    setBoxInputs(emptyVatBoxInputs());
    setFinalised(false);
    setDraftRevision(1);
    setReviewedContext(null);
    setErrors({});
  }

  const built = buildVatReturnDraft(obligation.periodKey, boxInputs, finalised);
  const formData = built.data;
  const hasInputErrors = Object.keys(built.inputErrors).length > 0;

  // Guard the plain-English summary against NaN while an invalid raw string is being typed.
  const summarySource: VATReturnData = {
    ...formData,
    vatDueSales: Number.isFinite(formData.vatDueSales) ? formData.vatDueSales : 0,
    vatDueAcquisitions: Number.isFinite(formData.vatDueAcquisitions) ? formData.vatDueAcquisitions : 0,
    vatReclaimedCurrPeriod: Number.isFinite(formData.vatReclaimedCurrPeriod)
      ? formData.vatReclaimedCurrPeriod
      : 0,
    totalValueSalesExVAT: Number.isFinite(formData.totalValueSalesExVAT)
      ? formData.totalValueSalesExVAT
      : 0,
    totalValuePurchasesExVAT: Number.isFinite(formData.totalValuePurchasesExVAT)
      ? formData.totalValuePurchasesExVAT
      : 0,
    totalValueGoodsSuppliedExVAT: Number.isFinite(formData.totalValueGoodsSuppliedExVAT)
      ? formData.totalValueGoodsSuppliedExVAT
      : 0,
    totalAcquisitionsExVAT: Number.isFinite(formData.totalAcquisitionsExVAT)
      ? formData.totalAcquisitionsExVAT
      : 0,
  };
  const summary = summarizeReturn(summarySource, obligation.end);
  const explanation = explainReturn(summary);

  const reviewCurrent = isVatReviewContextCurrent(reviewedContext, {
    entityId,
    vrn,
    periodKey: obligation.periodKey,
    revision: draftRevision,
    values: formData,
  });

  const handleInputChange = (field: EditableVatBoxKey, rawValue: string) => {
    setBoxInputs((prev) => ({ ...prev, [field]: rawValue }));
    setDraftRevision((prev) => prev + 1);
    setReviewedContext(null);
    setErrors((prev) => {
      if (!prev[field] && !prev.submit && !prev.totalVatDue && !prev.netVatDue) {
        return prev;
      }
      const next = { ...prev };
      delete next[field];
      delete next.totalVatDue;
      delete next.netVatDue;
      delete next.submit;
      return next;
    });
  };

  const handleFinalisedChange = (checked: boolean) => {
    setFinalised(checked);
    setDraftRevision((prev) => prev + 1);
    setReviewedContext(null);
    setErrors((prev) => {
      if (!prev.finalised && !prev.submit) return prev;
      const next = { ...prev };
      delete next.finalised;
      delete next.submit;
      return next;
    });
  };

  const validateCurrentDraft = (): Record<string, string> => {
    const errorMap: Record<string, string> = {};

    for (const [field, message] of Object.entries(built.inputErrors)) {
      if (!message) continue;
      const def = BOX_DEFINITIONS[field as VatBoxKey];
      errorMap[field] = def ? `${def.label}: ${message}` : message;
    }

    if (
      Number.isFinite(formData.netVatDue) &&
      Math.abs(formData.netVatDue) > MAX_NET_VAT_DUE_POUNDS
    ) {
      errorMap.netVatDue = `${BOX_DEFINITIONS.netVatDue.label}: Net VAT due cannot exceed £99,999,999,999.99.`;
    }

    const validation = validateVATReturnData(formData);
    if (!validation.valid) {
      for (const err of validation.errors) {
        if (errorMap[err.field]) continue;
        const def = BOX_DEFINITIONS[err.field as VatBoxKey];
        errorMap[err.field] = def ? `${def.label}: ${err.message}` : err.message;
      }
    }

    return errorMap;
  };

  const handleSubmit = async () => {
    if (submissionBlocked) return;

    const errorMap = validateCurrentDraft();
    if (Object.keys(errorMap).length > 0) {
      setReviewedContext(null);
      setErrors(errorMap);
      return;
    }

    if (!reviewCurrent || !reviewedContext) {
      setErrors({});
      setReviewedContext(
        createVatReviewContext({
          entityId,
          vrn,
          periodKey: obligation.periodKey,
          revision: draftRevision,
          values: formData,
        }),
      );
      return;
    }

    const snapshotToSend = reviewedContext;
    try {
      await onSubmit(snapshotToSend.values, snapshotToSend);
    } catch {
      setErrors({
        submit: filing
          ? "Submission did not complete cleanly. Do not assume it failed — check your VAT home page for a receipt before trying again."
          : "Something went wrong preparing your return. Please check your figures and try again.",
      });
    }
  };

  const periodDescription = formatPeriod(obligation.start, obligation.end);

  return (
    <div className="space-y-6">
      {/* Title & exact bound context */}
      <Card>
        <CardHeader>
          <CardTitle>{filing ? "File your VAT return" : "Prepare your VAT return"}</CardTitle>
          <CardDescription>
            {periodDescription} · HMRC period {obligation.periodKey} · due{" "}
            {formatDate(obligation.due)}
          </CardDescription>
        </CardHeader>
        {(entityName || vrn || hmrcEnv) && (
          <CardContent className="pt-0">
            <dl className="grid gap-3 rounded-xl border border-line bg-paper p-3 text-sm sm:grid-cols-3">
              {entityName && (
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                    Business
                  </dt>
                  <dd className="mt-0.5 font-medium text-ink">{entityName}</dd>
                </div>
              )}
              {vrn && (
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                    VAT number (VRN)
                  </dt>
                  <dd className="mt-0.5 font-mono font-medium text-ink">{vrn}</dd>
                </div>
              )}
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                  Draft state
                </dt>
                <dd className="mt-0.5 font-medium text-ink">
                  Revision #{draftRevision}
                  {hmrcEnv ? ` · ${hmrcEnv}` : ""}
                </dd>
              </div>
            </dl>
          </CardContent>
        )}
      </Card>

      {/* The plain answer, leading everything */}
      <div
        className={cn(
          "rounded-xl border p-5",
          hasInputErrors
            ? "border-warm/50 bg-warm/5"
            : "border-line-strong bg-surface",
        )}
      >
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
          {hasInputErrors
            ? "Check figures"
            : summary.position === "repayment"
              ? "Repayment estimated"
              : summary.position === "payable"
                ? "Payment estimated"
                : "Nil return"}
        </p>
        <h2 className="mt-1 text-xl font-semibold text-ink">
          {hasInputErrors ? "Check the highlighted boxes below" : summary.headline}
        </h2>
        <p className="mt-1 text-sm text-ink-soft">
          {hasInputErrors
            ? "One or more boxes contain text that cannot be used as a VAT figure. Fix them to see the updated total."
            : summary.detail}
        </p>
        {!hasInputErrors && summary.dueDate && (
          <p className="mt-1 text-sm text-ink-soft">
            Due {formatDate(summary.dueDate)}
            {typeof summary.daysRemaining === "number" &&
              summary.daysRemaining >= 0 &&
              ` · ${summary.daysRemaining} day${summary.daysRemaining === 1 ? "" : "s"} left`}
          </p>
        )}
      </div>

      {/* What this means — reassurance in plain words */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Info aria-hidden="true" className="h-4 w-4 text-accent" />
            What this means
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <p className="text-ink">{explanation.whatItMeans}</p>
          <ExplainList title="What you need to do" items={explanation.youNeedTo} />
          <ExplainList title="What you can skip" items={explanation.youCanSkip} muted />
          <ExplainList title="How to pay less" items={explanation.howToOptimise} muted />
        </CardContent>
      </Card>

      {/* The figures */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">The figures</CardTitle>
          <CardDescription>
            Enter what you charged and what you can claim back. The totals work themselves out.
            Changing any figure clears your review confirmation.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* VAT you charged */}
          <div className="space-y-4">
            <h3 className="font-medium text-ink">VAT you charged on sales</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                field="vatDueSales"
                value={boxInputs.vatDueSales}
                onChange={handleInputChange}
                error={errors.vatDueSales}
              />
              <FormField
                field="totalVatDue"
                value={formatBoxReadonlyValue(formData.totalVatDue, true)}
                error={errors.totalVatDue}
                disabled
              />
            </div>
          </div>

          {/* VAT you can claim back */}
          <div className="space-y-4">
            <h3 className="font-medium text-ink">VAT you can claim back on costs</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                field="vatReclaimedCurrPeriod"
                value={boxInputs.vatReclaimedCurrPeriod}
                onChange={handleInputChange}
                error={errors.vatReclaimedCurrPeriod}
              />
            </div>
          </div>

          {/* Net */}
          <div className="rounded-xl border border-line-strong bg-paper p-4">
            <FormField
              field="netVatDue"
              value={formatBoxReadonlyValue(formData.netVatDue, true)}
              error={errors.netVatDue}
              disabled
              highlight
            />
          </div>

          {/* Totals */}
          <div className="space-y-4">
            <h3 className="font-medium text-ink">Totals, before VAT</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                field="totalValueSalesExVAT"
                value={boxInputs.totalValueSalesExVAT}
                onChange={handleInputChange}
                error={errors.totalValueSalesExVAT}
              />
              <FormField
                field="totalValuePurchasesExVAT"
                value={boxInputs.totalValuePurchasesExVAT}
                onChange={handleInputChange}
                error={errors.totalValuePurchasesExVAT}
              />
            </div>
          </div>

          {/* EU trade — hidden by default, since most UK businesses don't need it */}
          <details className="rounded-xl border border-line bg-paper p-4">
            <summary className="cursor-pointer text-sm font-medium text-ink">
              EU trade — most UK businesses leave these at 0
            </summary>
            <p className="mt-2 text-sm text-ink-soft">
              Only fill these in if you move goods between Northern Ireland and the EU.
            </p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {(
                [
                  "vatDueAcquisitions",
                  "totalValueGoodsSuppliedExVAT",
                  "totalAcquisitionsExVAT",
                ] as EditableVatBoxKey[]
              ).map((field) => (
                <FormField
                  key={field}
                  field={field}
                  value={boxInputs[field]}
                  onChange={handleInputChange}
                  error={errors[field]}
                />
              ))}
            </div>
          </details>

          {/* Confirm — plain, honest, no fear */}
          <div className="rounded-xl border border-line bg-paper p-4">
            <div className="flex items-start gap-3">
              <Checkbox
                id="finalised"
                checked={finalised}
                onCheckedChange={(checked) => handleFinalisedChange(checked === true)}
              />
              <div className="flex-1">
                <Label htmlFor="finalised" className="text-sm font-medium text-ink">
                  Tick to confirm these figures are right.
                </Label>
                <p className="mt-1 text-sm text-ink-soft">
                  {filing
                    ? "Filing sends this return to HMRC. It can't be unsent."
                    : "This prepares your return — it doesn't send it to HMRC yet."}
                </p>
                {errors.finalised && (
                  <p className="mt-1 text-sm text-warm">{errors.finalised}</p>
                )}
              </div>
            </div>
          </div>

          {errors.submit && (
            <Alert variant="destructive" className="border-warm bg-warm/5 text-ink">
              <AlertTriangle aria-hidden="true" className="h-4 w-4 text-warm" />
              <AlertTitle className="text-ink">
                {filing ? "Submission needs checking" : "Couldn't prepare the return"}
              </AlertTitle>
              <AlertDescription className="text-ink-soft">{errors.submit}</AlertDescription>
            </Alert>
          )}

          {submissionBlocked && submissionBlockedReason && (
            <Alert role="status" className="border-warm bg-warm/5 text-ink">
              <AlertTriangle aria-hidden="true" className="h-4 w-4 text-warm" />
              <AlertTitle className="text-ink">Resending paused for safety</AlertTitle>
              <AlertDescription className="text-ink-soft">
                {submissionBlockedReason}
              </AlertDescription>
            </Alert>
          )}

          {reviewCurrent && reviewedContext && !submissionBlocked && (
            <Alert className="border-line-strong bg-accent-soft text-ink" role="status">
              <CheckCircle aria-hidden="true" className="h-4 w-4 text-ink" />
              <AlertTitle className="text-ink">
                {filing ? "Reviewed and ready to file" : "Reviewed and ready to prepare"}
              </AlertTitle>
              <AlertDescription className="space-y-2 text-ink-soft">
                <p>
                  {filing ? (
                    <>
                      {summary.headline} for {periodDescription} (HMRC period{" "}
                      <span className="font-mono text-ink">{reviewedContext.periodKey}</span>
                      {reviewedContext.vrn ? (
                        <>
                          {" "}
                          · VRN{" "}
                          <span className="font-mono text-ink">{reviewedContext.vrn}</span>
                        </>
                      ) : null}
                      {entityName ? <> · {entityName}</> : null} · draft revision #
                      {reviewedContext.revision}). Click &ldquo;File with HMRC&rdquo; to send
                      {hmrcEnv === "sandbox"
                        ? " to HMRC's sandbox test system."
                        : " — this is the real thing."}
                    </>
                  ) : (
                    <>
                      {summary.headline} for {periodDescription} (draft revision #
                      {reviewedContext.revision}). Click &ldquo;Prepare return&rdquo; again to
                      save these figures. Nothing is sent to HMRC yet.
                    </>
                  )}
                </p>
                <p className="text-xs text-ink-soft">
                  Box 3 total VAT: £{reviewedContext.values.totalVatDue.toFixed(2)} · Box 4
                  reclaimed: £{reviewedContext.values.vatReclaimedCurrPeriod.toFixed(2)} · Box
                  5 net VAT: £{reviewedContext.values.netVatDue.toFixed(2)}. Editing any box
                  will require reviewing again.
                </p>
              </AlertDescription>
            </Alert>
          )}

          {/* Actions */}
          <div className="flex justify-end gap-3">
            <Button
              variant="outline"
              onClick={() => router.push(cancelHref ?? `/vat/${entityId}`)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              onClick={handleSubmit}
              disabled={isSubmitting || !finalised || submissionBlocked}
            >
              {isSubmitting ? (
                <>
                  <Loader2 aria-hidden="true" className="mr-2 h-4 w-4 animate-spin" />
                  {filing ? "Filing…" : "Preparing…"}
                </>
              ) : reviewCurrent ? (
                filing ? "File with HMRC" : "Prepare return"
              ) : (
                "Review figures"
              )}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function ExplainList({ title, items, muted }: { title: string; items: string[]; muted?: boolean }) {
  if (!items || items.length === 0) return null;
  return (
    <div>
      <p className="font-medium text-ink">{title}</p>
      <ul className="mt-1 space-y-1">
        {items.map((item, i) => (
          <li key={i} className={cn("flex gap-2", muted ? "text-ink-faint" : "text-ink-soft")}>
            <span aria-hidden="true">·</span>
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function FormField({
  field,
  value,
  onChange,
  error,
  disabled = false,
  highlight = false,
}: {
  field: VatBoxKey;
  value: string;
  onChange?: (field: EditableVatBoxKey, value: string) => void;
  error?: string;
  disabled?: boolean;
  highlight?: boolean;
}) {
  const def = BOX_DEFINITIONS[field];
  const helpId = `${field}-help`;
  const errorId = `${field}-error`;

  return (
    <div className={cn("space-y-1", highlight && "col-span-full")}>
      <Label
        htmlFor={field}
        className={cn("text-sm", highlight ? "font-semibold text-ink" : "text-ink")}
      >
        {def.label} <span className="text-ink-faint">(Box {def.box})</span>
      </Label>
      <p id={helpId} className="text-sm text-ink-soft">
        {def.help}
      </p>
      <div className="relative">
        <span
          aria-hidden="true"
          className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft"
        >
          £
        </span>
        <Input
          id={field}
          type="text"
          inputMode={def.decimal ? "decimal" : "numeric"}
          autoComplete="off"
          value={value}
          onChange={(e) => {
            if (!disabled && onChange) {
              onChange(field as EditableVatBoxKey, e.target.value);
            }
          }}
          disabled={disabled}
          aria-describedby={error ? `${helpId} ${errorId}` : helpId}
          aria-invalid={!!error}
          className={cn(
            "pl-7 border-line-strong bg-surface text-ink",
            disabled && "bg-surface-muted text-ink-soft",
            highlight && "text-lg font-semibold text-ink",
            error && "border-warm",
          )}
        />
      </div>
      {error && (
        <p id={errorId} role="alert" className="text-sm font-medium text-warm">
          {error}
        </p>
      )}
    </div>
  );
}
