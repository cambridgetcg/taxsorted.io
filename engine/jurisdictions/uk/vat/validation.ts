// Pure, transport-free UK VAT return validation and totals derivation.
//
// Extracted from hmrc/vat-api.ts (PG-05) so browser bundles, forms, agents, and
// API routes share one exact contract without pulling in fetch/network helpers.
//
// Money representation boundary:
//   - VATReturnData carries HMRC VAT (MTD) API v1.0 wire pounds:
//       * Boxes 1–5 (vatDueSales, vatDueAcquisitions, totalVatDue,
//         vatReclaimedCurrPeriod, netVatDue): finite decimal GBP pounds with at
//         most 2 decimal places (converted to exact integer pence internally so
//         cross-box reconciliation never relies on float tolerance).
//       * Boxes 6–9 (totalValueSalesExVAT, totalValuePurchasesExVAT,
//         totalValueGoodsSuppliedExVAT, totalAcquisitionsExVAT): finite whole
//         GBP pounds (safe integers, zero decimal places).
//   - TaxSorted's current VAT submission contract requires non-negative values
//     (>= 0) across all 9 boxes; negative credit-note adjustments are rejected
//     explicitly until an explicit negative-adjustment journey is supported.
//   - Upper bounds follow HMRC VAT (MTD) API v1.0 schema limits:
//       * Boxes 1–4: 0.00 to 9,999,999,999,999.99 (13 integer digits + 2dp)
//       * Box 5 (netVatDue): 0.00 to 99,999,999,999.99 (11 integer digits + 2dp)
//       * Boxes 6–9: 0 to 9,999,999,999,999 (13 integer digits, whole pounds)

import type { VATReturnData } from "./types";

export const VAT_MONEY_CONTRACT = {
  currency: "GBP",
  decimalBoxes: {
    representation: "decimal_pounds_max_2dp",
    minPounds: 0,
    maxVatPounds: 9_999_999_999_999.99,
    maxVatPence: 999_999_999_999_999,
    maxNetVatPounds: 99_999_999_999.99,
    maxNetVatPence: 9_999_999_999_999,
    allowsNegative: false,
  },
  wholePoundBoxes: {
    representation: "whole_pounds_integer",
    minPounds: 0,
    maxPounds: 9_999_999_999_999,
    allowsNegative: false,
  },
  periodKey: {
    minLength: 1,
    maxLength: 8,
  },
} as const;

export interface ValidationResult {
  valid: boolean;
  errors: Array<{ field: string; message: string }>;
}

/**
 * Convert a finite decimal GBP pounds figure with at most 2 decimal places into
 * exact integer pence. Returns null for non-numbers, NaN, Infinity, values
 * exceeding 2 decimal places (including IEEE-754 drift like 0.1 + 0.2), or
 * values whose pence representation exceeds Number.MAX_SAFE_INTEGER.
 */
export function poundsToExactPence(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const scaled = value * 100;
  if (!Number.isFinite(scaled)) return null;
  const rounded = Math.round(scaled);
  if (!Number.isSafeInteger(rounded)) return null;
  const reconstructed = Number((rounded / 100).toFixed(2));
  if (reconstructed !== value) return null;
  return rounded === 0 ? 0 : rounded;
}

/**
 * Convert an integer pence value into its exact 2-decimal GBP pounds number.
 */
export function penceToExactPounds(pence: number): number {
  if (!Number.isSafeInteger(pence)) {
    throw new RangeError(`penceToExactPounds: expected safe integer pence, got ${pence}`);
  }
  const normalized = pence === 0 ? 0 : pence;
  return Number((normalized / 100).toFixed(2));
}

function finitePenceForDraft(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  const rounded = Math.round(value * 100);
  if (!Number.isSafeInteger(rounded)) return 0;
  return rounded === 0 ? 0 : rounded;
}

/**
 * Derive Box 3 (totalVatDue = Box 1 + Box 2) and Box 5 (netVatDue = |Box 3 - Box 4|)
 * using exact integer-pence arithmetic so decimal inputs like 0.1 + 0.2 never
 * produce floating-point noise (0.30000000000000004).
 */
export function calculateVATReturnTotals(data: Partial<VATReturnData>): {
  totalVatDue: number;
  netVatDue: number;
} {
  const salesPence = finitePenceForDraft(data.vatDueSales);
  const acquisitionsPence = finitePenceForDraft(data.vatDueAcquisitions);
  const reclaimedPence = finitePenceForDraft(data.vatReclaimedCurrPeriod);

  const totalVatDuePence = salesPence + acquisitionsPence;
  const netVatDuePence = Math.abs(totalVatDuePence - reclaimedPence);

  return {
    totalVatDue: penceToExactPounds(totalVatDuePence),
    netVatDue: penceToExactPounds(netVatDuePence),
  };
}

type DecimalBoxField =
  | "vatDueSales"
  | "vatDueAcquisitions"
  | "totalVatDue"
  | "vatReclaimedCurrPeriod"
  | "netVatDue";

type WholePoundBoxField =
  | "totalValueSalesExVAT"
  | "totalValuePurchasesExVAT"
  | "totalValueGoodsSuppliedExVAT"
  | "totalAcquisitionsExVAT";

function validateDecimalBox(
  field: DecimalBoxField,
  value: unknown,
  maxPounds: number,
  maxPence: number,
  errors: Array<{ field: string; message: string }>,
): number | null {
  if (typeof value !== "number" || Number.isNaN(value)) {
    errors.push({ field, message: `${field} must be a valid number` });
    return null;
  }
  if (!Number.isFinite(value)) {
    errors.push({ field, message: `${field} must be a finite number` });
    return null;
  }
  if (value < VAT_MONEY_CONTRACT.decimalBoxes.minPounds) {
    errors.push({ field, message: `${field} cannot be negative` });
    return null;
  }
  const pence = poundsToExactPence(value);
  if (pence === null) {
    errors.push({
      field,
      message: `${field} must have at most 2 decimal places`,
    });
    return null;
  }
  if (pence > maxPence) {
    errors.push({
      field,
      message: `${field} cannot exceed ${maxPounds.toFixed(2)}`,
    });
    return null;
  }
  return pence;
}

function validateWholePoundBox(
  field: WholePoundBoxField,
  value: unknown,
  errors: Array<{ field: string; message: string }>,
): void {
  if (typeof value !== "number" || Number.isNaN(value)) {
    errors.push({ field, message: `${field} must be a valid number` });
    return;
  }
  if (!Number.isFinite(value)) {
    errors.push({ field, message: `${field} must be a finite number` });
    return;
  }
  if (!Number.isInteger(value)) {
    errors.push({ field, message: `${field} must be a whole number` });
    return;
  }
  if (value < VAT_MONEY_CONTRACT.wholePoundBoxes.minPounds) {
    errors.push({ field, message: `${field} cannot be negative` });
    return;
  }
  if (!Number.isSafeInteger(value) || value > VAT_MONEY_CONTRACT.wholePoundBoxes.maxPounds) {
    errors.push({
      field,
      message: `${field} cannot exceed ${VAT_MONEY_CONTRACT.wholePoundBoxes.maxPounds}`,
    });
  }
}

/**
 * Validate a 9-box UK VAT return against TaxSorted's strict HMRC-aligned money
 * contract. Every box is validated independently (so NaN/Infinity/fractional
 * values in Box 3 or Box 5 can never bypass reconciliation), and cross-box
 * arithmetic is checked in exact integer pence with zero floating-point slop.
 */
export function validateVATReturnData(data: VATReturnData): ValidationResult {
  const errors: Array<{ field: string; message: string }> = [];

  // Period key: non-empty string within HMRC length bounds.
  const periodKey = typeof data.periodKey === "string" ? data.periodKey.trim() : "";
  if (periodKey.length < VAT_MONEY_CONTRACT.periodKey.minLength) {
    errors.push({ field: "periodKey", message: "Period key is required" });
  } else if (periodKey.length > VAT_MONEY_CONTRACT.periodKey.maxLength) {
    errors.push({
      field: "periodKey",
      message: `Period key cannot exceed ${VAT_MONEY_CONTRACT.periodKey.maxLength} characters`,
    });
  }

  // Boxes 1–5 (decimal GBP pounds, max 2dp, exact HMRC bounds).
  const salesPence = validateDecimalBox(
    "vatDueSales",
    data.vatDueSales,
    VAT_MONEY_CONTRACT.decimalBoxes.maxVatPounds,
    VAT_MONEY_CONTRACT.decimalBoxes.maxVatPence,
    errors,
  );
  const acquisitionsPence = validateDecimalBox(
    "vatDueAcquisitions",
    data.vatDueAcquisitions,
    VAT_MONEY_CONTRACT.decimalBoxes.maxVatPounds,
    VAT_MONEY_CONTRACT.decimalBoxes.maxVatPence,
    errors,
  );
  const totalVatDuePence = validateDecimalBox(
    "totalVatDue",
    data.totalVatDue,
    VAT_MONEY_CONTRACT.decimalBoxes.maxVatPounds,
    VAT_MONEY_CONTRACT.decimalBoxes.maxVatPence,
    errors,
  );
  const reclaimedPence = validateDecimalBox(
    "vatReclaimedCurrPeriod",
    data.vatReclaimedCurrPeriod,
    VAT_MONEY_CONTRACT.decimalBoxes.maxVatPounds,
    VAT_MONEY_CONTRACT.decimalBoxes.maxVatPence,
    errors,
  );
  const netVatDuePence = validateDecimalBox(
    "netVatDue",
    data.netVatDue,
    VAT_MONEY_CONTRACT.decimalBoxes.maxNetVatPounds,
    VAT_MONEY_CONTRACT.decimalBoxes.maxNetVatPence,
    errors,
  );

  // Boxes 6–9 (whole GBP pounds, safe integers within HMRC bounds).
  const wholeNumberFields: WholePoundBoxField[] = [
    "totalValueSalesExVAT",
    "totalValuePurchasesExVAT",
    "totalValueGoodsSuppliedExVAT",
    "totalAcquisitionsExVAT",
  ];
  for (const field of wholeNumberFields) {
    validateWholePoundBox(field, data[field], errors);
  }

  // Exact integer-pence cross-box reconciliation:
  // Box 3 = Box 1 + Box 2
  if (salesPence !== null && acquisitionsPence !== null && totalVatDuePence !== null) {
    const expectedTotalPence = salesPence + acquisitionsPence;
    if (totalVatDuePence !== expectedTotalPence) {
      errors.push({
        field: "totalVatDue",
        message: "Total VAT due must equal VAT on sales plus VAT on acquisitions",
      });
    }
  }

  // Box 5 = |Box 3 - Box 4|
  if (totalVatDuePence !== null && reclaimedPence !== null && netVatDuePence !== null) {
    const expectedNetPence = Math.abs(totalVatDuePence - reclaimedPence);
    if (netVatDuePence !== expectedNetPence) {
      errors.push({
        field: "netVatDue",
        message: "Net VAT must equal the absolute difference between total VAT and VAT reclaimed",
      });
    }
  }

  // Finalised declaration must be strictly boolean true.
  if (data.finalised !== true) {
    errors.push({
      field: "finalised",
      message: "You must confirm the return is finalised before submission",
    });
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export interface VatReviewContextInput {
  entityId: string;
  vrn: string;
  periodKey: string;
  data: Pick<
    VATReturnData,
    | "vatDueSales"
    | "vatDueAcquisitions"
    | "totalVatDue"
    | "vatReclaimedCurrPeriod"
    | "netVatDue"
    | "totalValueSalesExVAT"
    | "totalValuePurchasesExVAT"
    | "totalValueGoodsSuppliedExVAT"
    | "totalAcquisitionsExVAT"
    | "finalised"
  >;
}

/**
 * Deterministic, transport-free canonical fingerprint of a reviewed VAT draft
 * bound to (entityId, vrn, periodKey, all 9 boxes, finalised). Shared across
 * browser review flows and server checks without requiring node:crypto.
 */
export function fingerprintVatReviewContext(input: VatReviewContextInput): string {
  const d = input.data;
  return JSON.stringify([
    "vat-review-context/v1",
    input.entityId.trim(),
    input.vrn.trim(),
    input.periodKey.trim(),
    Object.is(d.vatDueSales, -0) ? 0 : d.vatDueSales,
    Object.is(d.vatDueAcquisitions, -0) ? 0 : d.vatDueAcquisitions,
    Object.is(d.totalVatDue, -0) ? 0 : d.totalVatDue,
    Object.is(d.vatReclaimedCurrPeriod, -0) ? 0 : d.vatReclaimedCurrPeriod,
    Object.is(d.netVatDue, -0) ? 0 : d.netVatDue,
    Object.is(d.totalValueSalesExVAT, -0) ? 0 : d.totalValueSalesExVAT,
    Object.is(d.totalValuePurchasesExVAT, -0) ? 0 : d.totalValuePurchasesExVAT,
    Object.is(d.totalValueGoodsSuppliedExVAT, -0) ? 0 : d.totalValueGoodsSuppliedExVAT,
    Object.is(d.totalAcquisitionsExVAT, -0) ? 0 : d.totalAcquisitionsExVAT,
    d.finalised === true,
  ]);
}
