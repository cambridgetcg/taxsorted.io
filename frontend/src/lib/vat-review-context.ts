import type { VATReturnData } from "@taxsorted/engine/uk/vat";
import { calculateVATReturnTotals } from "@taxsorted/engine/uk/hmrc";
import { ApiError, type ApiSubmission } from "./api";

export type EditableVatBoxKey =
  | "vatDueSales"
  | "vatDueAcquisitions"
  | "vatReclaimedCurrPeriod"
  | "totalValueSalesExVAT"
  | "totalValuePurchasesExVAT"
  | "totalValueGoodsSuppliedExVAT"
  | "totalAcquisitionsExVAT";

export type VatBoxKey = EditableVatBoxKey | "totalVatDue" | "netVatDue";

export type VatBoxInputStrings = Record<EditableVatBoxKey, string>;

export const EDITABLE_VAT_BOX_KEYS: readonly EditableVatBoxKey[] = [
  "vatDueSales",
  "vatDueAcquisitions",
  "vatReclaimedCurrPeriod",
  "totalValueSalesExVAT",
  "totalValuePurchasesExVAT",
  "totalValueGoodsSuppliedExVAT",
  "totalAcquisitionsExVAT",
] as const;

export const DECIMAL_VAT_BOX_KEYS = new Set<VatBoxKey>([
  "vatDueSales",
  "vatDueAcquisitions",
  "totalVatDue",
  "vatReclaimedCurrPeriod",
  "netVatDue",
]);

/** HMRC VAT API upper bound for decimal boxes (13 integer digits + 2 dp). */
const MAX_DECIMAL_BOX_POUNDS = 9_999_999_999_999.99;
/** HMRC VAT API upper bound for Box 5 (netVatDue: 11 integer digits + 2 dp). */
export const MAX_NET_VAT_DUE_POUNDS = 99_999_999_999.99;
/** HMRC VAT API upper bound for whole-pound boxes (13 integer digits). */
const MAX_WHOLE_BOX_POUNDS = 9_999_999_999_999;

export function emptyVatBoxInputs(): VatBoxInputStrings {
  return {
    vatDueSales: "0",
    vatDueAcquisitions: "0",
    vatReclaimedCurrPeriod: "0",
    totalValueSalesExVAT: "0",
    totalValuePurchasesExVAT: "0",
    totalValueGoodsSuppliedExVAT: "0",
    totalAcquisitionsExVAT: "0",
  };
}

export type ParsedVatBoxNumber =
  | { ok: true; value: number }
  | { ok: false; message: string };

/**
 * Strictly parses a raw VAT box input string without silently coercing invalid
 * text to zero or truncating extra decimal places.
 */
export function parseVatBoxInput(
  raw: string,
  options: { decimal: boolean },
): ParsedVatBoxNumber {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      ok: false,
      message: "Enter a number, or 0 if this box is zero.",
    };
  }

  if (/[£$,\s]/.test(trimmed) || /[eE]/.test(trimmed)) {
    return {
      ok: false,
      message: "Enter a plain number in pounds without commas, spaces or currency symbols.",
    };
  }

  if (options.decimal) {
    if (!/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
      return {
        ok: false,
        message: "Enter a valid amount in pounds (for example 1250.50).",
      };
    }
    const dotIndex = trimmed.indexOf(".");
    if (dotIndex !== -1 && trimmed.length - dotIndex - 1 > 2) {
      return {
        ok: false,
        message: "Enter at most two decimal places (pounds and pence).",
      };
    }
    const value = Number(trimmed);
    if (!Number.isFinite(value)) {
      return {
        ok: false,
        message: "Enter a finite amount in pounds.",
      };
    }
    if (Math.abs(value) > MAX_DECIMAL_BOX_POUNDS) {
      return {
        ok: false,
        message: "Amount is outside the allowed VAT box range.",
      };
    }
    return { ok: true, value: Object.is(value, -0) ? 0 : value };
  }

  if (/^-?\d+\.\d+$/.test(trimmed)) {
    return {
      ok: false,
      message: "Enter a whole number of pounds (no pence).",
    };
  }
  if (!/^-?\d+$/.test(trimmed)) {
    return {
      ok: false,
      message: "Enter a whole number in pounds (for example 5000).",
    };
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || Math.abs(value) > MAX_WHOLE_BOX_POUNDS) {
    return {
      ok: false,
      message: "Whole-pound amount is outside the allowed VAT box range.",
    };
  }
  return { ok: true, value: Object.is(value, -0) ? 0 : value };
}

function roundPence(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export interface BuiltVatDraft {
  data: VATReturnData;
  inputErrors: Partial<Record<EditableVatBoxKey, string>>;
}

/**
 * Converts raw box strings into a VATReturnData snapshot for live summary and
 * validation while preserving every input parse error rather than hiding it.
 */
export function buildVatReturnDraft(
  periodKey: string,
  inputs: VatBoxInputStrings,
  finalised: boolean,
): BuiltVatDraft {
  const inputErrors: Partial<Record<EditableVatBoxKey, string>> = {};
  const numeric: Record<EditableVatBoxKey, number> = {
    vatDueSales: 0,
    vatDueAcquisitions: 0,
    vatReclaimedCurrPeriod: 0,
    totalValueSalesExVAT: 0,
    totalValuePurchasesExVAT: 0,
    totalValueGoodsSuppliedExVAT: 0,
    totalAcquisitionsExVAT: 0,
  };

  for (const key of EDITABLE_VAT_BOX_KEYS) {
    const parsed = parseVatBoxInput(inputs[key], {
      decimal: DECIMAL_VAT_BOX_KEYS.has(key),
    });
    if (parsed.ok) {
      numeric[key] = parsed.value;
    } else {
      inputErrors[key] = parsed.message;
      numeric[key] = Number.NaN;
    }
  }

  const safeTotalsInput: Partial<VATReturnData> = {
    vatDueSales: Number.isFinite(numeric.vatDueSales) ? numeric.vatDueSales : 0,
    vatDueAcquisitions: Number.isFinite(numeric.vatDueAcquisitions) ? numeric.vatDueAcquisitions : 0,
    vatReclaimedCurrPeriod: Number.isFinite(numeric.vatReclaimedCurrPeriod)
      ? numeric.vatReclaimedCurrPeriod
      : 0,
  };
  const totals = calculateVATReturnTotals(safeTotalsInput);

  const data: VATReturnData = {
    periodKey,
    vatDueSales: numeric.vatDueSales,
    vatDueAcquisitions: numeric.vatDueAcquisitions,
    totalVatDue: roundPence(totals.totalVatDue),
    vatReclaimedCurrPeriod: numeric.vatReclaimedCurrPeriod,
    netVatDue: roundPence(totals.netVatDue),
    totalValueSalesExVAT: numeric.totalValueSalesExVAT,
    totalValuePurchasesExVAT: numeric.totalValuePurchasesExVAT,
    totalValueGoodsSuppliedExVAT: numeric.totalValueGoodsSuppliedExVAT,
    totalAcquisitionsExVAT: numeric.totalAcquisitionsExVAT,
    finalised,
  };

  return { data, inputErrors };
}

export interface VatReviewContext {
  entityId: string;
  vrn: string | null;
  periodKey: string;
  revision: number;
  values: VATReturnData;
  fingerprint: string;
}

export function vatContextKey(
  entityId: string,
  vrn: string | null | undefined,
  periodKey: string,
): string {
  return `${entityId}::${vrn ?? ""}::${periodKey}`;
}

export function vatDraftFingerprint(
  entityId: string,
  vrn: string | null | undefined,
  periodKey: string,
  values: VATReturnData,
): string {
  return JSON.stringify({
    entityId,
    vrn: vrn ?? null,
    periodKey,
    vatDueSales: values.vatDueSales,
    vatDueAcquisitions: values.vatDueAcquisitions,
    totalVatDue: values.totalVatDue,
    vatReclaimedCurrPeriod: values.vatReclaimedCurrPeriod,
    netVatDue: values.netVatDue,
    totalValueSalesExVAT: values.totalValueSalesExVAT,
    totalValuePurchasesExVAT: values.totalValuePurchasesExVAT,
    totalValueGoodsSuppliedExVAT: values.totalValueGoodsSuppliedExVAT,
    totalAcquisitionsExVAT: values.totalAcquisitionsExVAT,
    finalised: values.finalised,
  });
}

export function createVatReviewContext(params: {
  entityId: string;
  vrn: string | null | undefined;
  periodKey: string;
  revision: number;
  values: VATReturnData;
}): VatReviewContext {
  const vrn = params.vrn ?? null;
  const frozenValues: VATReturnData = {
    periodKey: params.periodKey,
    vatDueSales: params.values.vatDueSales,
    vatDueAcquisitions: params.values.vatDueAcquisitions,
    totalVatDue: params.values.totalVatDue,
    vatReclaimedCurrPeriod: params.values.vatReclaimedCurrPeriod,
    netVatDue: params.values.netVatDue,
    totalValueSalesExVAT: params.values.totalValueSalesExVAT,
    totalValuePurchasesExVAT: params.values.totalValuePurchasesExVAT,
    totalValueGoodsSuppliedExVAT: params.values.totalValueGoodsSuppliedExVAT,
    totalAcquisitionsExVAT: params.values.totalAcquisitionsExVAT,
    finalised: params.values.finalised,
  };
  return {
    entityId: params.entityId,
    vrn,
    periodKey: params.periodKey,
    revision: params.revision,
    values: frozenValues,
    fingerprint: vatDraftFingerprint(params.entityId, vrn, params.periodKey, frozenValues),
  };
}

export function isVatReviewContextCurrent(
  reviewed: VatReviewContext | null,
  current: {
    entityId: string;
    vrn: string | null | undefined;
    periodKey: string;
    revision: number;
    values: VATReturnData;
  },
): boolean {
  if (!reviewed) return false;
  if (reviewed.revision !== current.revision) return false;
  const currentFingerprint = vatDraftFingerprint(
    current.entityId,
    current.vrn,
    current.periodKey,
    current.values,
  );
  return reviewed.fingerprint === currentFingerprint;
}

export type VatSubmissionOutcomeKind =
  | "accepted"
  | "accepted_unrecorded"
  | "validation_failed"
  | "already_filed"
  | "proven_non_delivery"
  | "delivery_unknown";

export interface VatSubmissionOutcome {
  kind: VatSubmissionOutcomeKind;
  title: string;
  message: string;
  nextStep: string;
  /** True when resending immediately could duplicate or collide with an unknown/accepted send. */
  blocksBlindRetry: boolean;
  correlationId?: string | null;
  intentId?: string | null;
  attemptId?: string | null;
  receipt?: ApiSubmission;
  fieldIssues?: Array<{ field: string; message: string }>;
}

interface StructuredErrorDetail {
  deliveryOutcome?: string;
  outcome?: string;
  intentId?: string;
  intent_id?: string;
  attemptId?: string;
  attempt_id?: string;
  correlationId?: string;
  hmrcCorrelationId?: string;
  hmrc_correlation_id?: string;
  code?: string;
  issues?: Array<{ field?: string; message?: string }>;
}

function readStructuredDetail(detail: unknown): StructuredErrorDetail {
  if (!detail || typeof detail !== "object") return {};
  return detail as StructuredErrorDetail;
}

function extractCorrelationId(detail: StructuredErrorDetail): string | null {
  return (
    detail.hmrcCorrelationId ??
    detail.hmrc_correlation_id ??
    detail.correlationId ??
    null
  );
}

function extractIntentId(detail: StructuredErrorDetail): string | null {
  return detail.intentId ?? detail.intent_id ?? null;
}

function extractAttemptId(detail: StructuredErrorDetail): string | null {
  return detail.attemptId ?? detail.attempt_id ?? null;
}

const VALIDATION_ERROR_CODES = new Set([
  "invalid_return",
  "engine_rejected",
  "validation_failed",
  "invalid_request",
  "invalid_amount",
]);

const PROVEN_NON_DELIVERY_CODES = new Set([
  "local_app_offline",
  "account_needed",
  "vrn_required",
  "not_found",
  "signed_out",
  "not_connected",
  "hmrc_not_connected",
  "hmrc_not_configured",
  "grant_disconnected",
  "grant_revoked",
  "grant_mismatch",
  "env_mismatch",
  "vrn_mismatch",
  "proven_non_delivery",
  "rejected",
]);

const DELIVERY_UNKNOWN_CODES = new Set([
  "delivery_unknown",
  "submission_in_progress",
  "attempt_in_progress",
  "hmrc_timeout",
  "hmrc_unreachable",
  "network_error",
]);

/**
 * Classifies a VAT filing failure into an honest PG-05/PG-08 delivery state.
 * Unknown or ambiguous outcomes are NEVER labelled "Not filed".
 */
export function classifyVatSubmissionError(error: unknown): VatSubmissionOutcome {
  if (error instanceof ApiError) {
    const detail = readStructuredDetail(error.detail);
    const declaredOutcome = detail.deliveryOutcome ?? detail.outcome;
    const correlationId = extractCorrelationId(detail);
    const intentId = extractIntentId(detail);
    const attemptId = extractAttemptId(detail);

    if (
      error.code === "accepted_unrecorded" ||
      error.code === "receipt_write_failed" ||
      declaredOutcome === "accepted_unrecorded"
    ) {
      return {
        kind: "accepted_unrecorded",
        title: "Accepted by HMRC — receipt not saved locally",
        message:
          error.message ||
          "HMRC accepted this return, but TaxSorted could not store the receipt. Do not submit the return again.",
        nextStep:
          "Keep any reference shown below and check your VAT home page or HMRC online account to confirm the receipt before taking any further action.",
        blocksBlindRetry: true,
        correlationId,
        intentId,
        attemptId,
      };
    }

    if (error.code === "already_filed") {
      return {
        kind: "already_filed",
        title: "Already filed — nothing was sent twice",
        message:
          "This period is already filed — its receipt is on your VAT home page. Nothing was sent twice.",
        nextStep: "Open your VAT home page to inspect the saved receipt.",
        blocksBlindRetry: true,
        correlationId,
        intentId,
        attemptId,
      };
    }

    if (
      declaredOutcome === "validation_failed" ||
      VALIDATION_ERROR_CODES.has(error.code)
    ) {
      const fieldIssues = Array.isArray(detail.issues)
        ? detail.issues
            .filter(
              (issue): issue is { field: string; message: string } =>
                typeof issue?.field === "string" && typeof issue?.message === "string",
            )
            .map((issue) => ({ field: issue.field, message: issue.message }))
        : undefined;
      return {
        kind: "validation_failed",
        title: "Figures need checking — nothing was sent",
        message:
          error.message ||
          "The VAT return figures did not pass validation, so nothing was sent to HMRC.",
        nextStep: "Check the highlighted figures, review them again, then submit.",
        blocksBlindRetry: false,
        correlationId,
        intentId,
        attemptId,
        fieldIssues,
      };
    }

    if (
      declaredOutcome === "delivery_unknown" ||
      DELIVERY_UNKNOWN_CODES.has(error.code) ||
      error.status >= 500 ||
      error.status === 408 ||
      error.status === 429
    ) {
      return {
        kind: "delivery_unknown",
        title: "Delivery outcome unknown",
        message:
          "TaxSorted cannot confirm whether HMRC received this return. Do not send it again until you have checked whether a receipt appeared.",
        nextStep:
          "Return to your VAT home page, press Refresh, and check both Receipts and open periods before deciding what to do next.",
        blocksBlindRetry: true,
        correlationId,
        intentId,
        attemptId,
      };
    }

    if (
      declaredOutcome === "proven_non_delivery" ||
      PROVEN_NON_DELIVERY_CODES.has(error.code) ||
      error.status === 428
    ) {
      return {
        kind: "proven_non_delivery",
        title: "Not sent to HMRC",
        message:
          error.message ||
          "This request stopped before HMRC accepted a return. Nothing was filed.",
        nextStep:
          "Resolve the issue described above (such as connecting to HMRC or checking your VRN), then review and try again.",
        blocksBlindRetry: false,
        correlationId,
        intentId,
        attemptId,
      };
    }

    if (error.code === "hmrc" && error.status >= 400 && error.status < 500) {
      const hmrcCode = typeof detail.code === "string" ? detail.code : null;
      const isDuplicate = hmrcCode === "DUPLICATE_SUBMISSION";
      return {
        kind: isDuplicate ? "already_filed" : "proven_non_delivery",
        title: isDuplicate
          ? "HMRC reports this period is already filed"
          : "Rejected by HMRC — not accepted",
        message:
          error.message ||
          "HMRC rejected this return and did not accept it.",
        nextStep: isDuplicate
          ? "Return to your VAT home page and check HMRC for the existing submission before taking any other action."
          : "Check the reason HMRC returned, correct your figures or period if needed, and review before trying again.",
        blocksBlindRetry: isDuplicate,
        correlationId,
        intentId,
        attemptId,
      };
    }

    if (error.status >= 400 && error.status < 500) {
      return {
        kind: "proven_non_delivery",
        title: "Not sent to HMRC",
        message:
          error.message || "The request could not be completed before sending.",
        nextStep: "Check the details above, review your figures, and try again.",
        blocksBlindRetry: false,
        correlationId,
        intentId,
        attemptId,
      };
    }
  }

  return {
    kind: "delivery_unknown",
    title: "Delivery outcome unknown",
    message:
      "We could not reach the server to confirm whether your return went through. Do not assume it failed or send it again blindly.",
    nextStep:
      "Go back to your VAT home page, refresh, and check for a receipt before trying again.",
    blocksBlindRetry: true,
  };
}
