// Workspace-scoped commercial API plan catalog, billability classifier,
// quota/credit enforcement, and Stripe webhook verification (G3-A Slice 1).
//
// Invariants enforced here (docs/MONEY-BOUNDARY-ADDENDUM-2026-12-08.md):
//   - Consumer web, TaxSorted Local, and public read/open-data APIs stay £0.
//   - Callers are never billed for test-mode keys, 4xx/5xx responses, or
//     TaxSorted's own overdue-source stop (`source_review_required`).
//   - Prepaid integer-pence credits hard-stop at 0p; subscriptions default to
//     a clean 429 stop at quota with zero silent runaway overages.
//   - Checkout and live Stripe webhook intake remain closed by default until
//     explicitly opened with matching live credentials and owner sign-off.

import { createHmac, timingSafeEqual } from "node:crypto";
import type { Context, Next } from "hono";
import type { ApiKeyMode, ApiKeyScope } from "./api-key-lifecycle.js";

export type ApiPlanCode =
  | "sandbox"
  | "payg"
  | "builder"
  | "platform"
  | "commercial_engine";

export type BillingStatus = "free" | "active" | "past_due" | "canceled";
export type BillingEnvironment = "test" | "live";
export type BillingEnforcementMode = "off" | "shadow" | "enforce";
export type CheckoutIntakeMode = "closed" | "test" | "live";

export interface ApiPlanDefinition {
  code: ApiPlanCode;
  name: string;
  audience: string;
  monthlyPricePence: number | null;
  annualPricePence: number | null;
  monthlyLiveQuota: number | null;
  testModeUnlimited: true;
  overageBehavior:
    | "hard_stop_429"
    | "prepaid_credits_hard_stop_0p"
    | "hard_stop_429_unless_prepaid_credits"
    | "annual_commercial_invoice";
  includedScopes: readonly ApiKeyScope[];
  highlights: readonly string[];
}

export interface CommercialEngineEdition {
  id: "uk-single-module" | "uk-full-suite" | "multi-jurisdiction-oem";
  name: string;
  annualPriceGbpRange: string;
  licensingModel: "non-agpl-commercial-dual-license";
  includes: readonly string[];
}

export const OPERATING_ENTITY = {
  name: "Mindicraft Limited",
  jurisdiction: "England & Wales",
  companyNumber: "13782045",
  currency: "GBP",
  vatStatus:
    "Not currently VAT-registered while rolling 12-month taxable turnover stays below the £90,000 UK VAT registration threshold; VAT status will be stated explicitly on every invoice before crossing the threshold or registering voluntarily.",
} as const;

/**
 * Integer-pence per-call pricing for prepaid Pay-As-You-Go credit packs on
 * live workspace keys (G3-A section 3: 2p–5p per billable deterministic call).
 */
export const PAYG_CALL_PRICE_PENCE: Readonly<Record<ApiKeyScope, number>> = {
  "vat:validate": 2,
  "personal-tax:assess": 3,
  "sdlt:calculate": 4,
  "tax-expert:assess": 5,
};

export const ALL_COMPUTE_SCOPES: readonly ApiKeyScope[] = [
  "sdlt:calculate",
  "tax-expert:assess",
  "personal-tax:assess",
  "vat:validate",
];

export const API_PLANS: readonly ApiPlanDefinition[] = [
  {
    code: "sandbox",
    name: "Developer Sandbox",
    audience: "Individual developers, AI agent builders, and evaluation teams",
    monthlyPricePence: 0,
    annualPricePence: 0,
    monthlyLiveQuota: 250,
    testModeUnlimited: true,
    overageBehavior: "hard_stop_429",
    includedScopes: ALL_COMPUTE_SCOPES,
    highlights: [
      "£0 forever; no card required",
      "Unlimited test-mode calls plus 250 billable live calls/month",
      "Identical deterministic engine, WhyGraph provenance, and dated statutory citations",
      "Clean 429 quota_exceeded stop at limit — never silent overage billing",
    ],
  },
  {
    code: "payg",
    name: "Pay-As-You-Go Credits",
    audience: "AI agents, burst workloads, and seasonal UK tax pipelines",
    monthlyPricePence: 0,
    annualPricePence: 0,
    monthlyLiveQuota: 250,
    testModeUnlimited: true,
    overageBehavior: "prepaid_credits_hard_stop_0p",
    includedScopes: ALL_COMPUTE_SCOPES,
    highlights: [
      "Prepaid integer-pence GBP credit packs (2p–5p per billable live call)",
      "Hard stop at 0p balance plus optional workspace monthly spend cap",
      "Zero billing for 4xx/5xx errors, test keys, or source_review_required stops",
      "Native path for future opt-in HTTP 402 agent payments via Stripe MPP",
    ],
  },
  {
    code: "builder",
    name: "Builder / Firm",
    audience: "Conveyancing tools, accountancy practices, and production AI agents",
    monthlyPricePence: 4_900,
    annualPricePence: 49_000,
    monthlyLiveQuota: 5_000,
    testModeUnlimited: true,
    overageBehavior: "hard_stop_429_unless_prepaid_credits",
    includedScopes: ALL_COMPUTE_SCOPES,
    highlights: [
      "5,000 billable live deterministic calls/month",
      "Overlapping workspace key rotation and append-only key audit trail",
      "Optional prepaid credit pack fallback with explicit hard spend cap",
      "Zero taxpayer-fact storage (Cache-Control: no-store, usedForTraining: false)",
    ],
  },
  {
    code: "platform",
    name: "Platform / Scale",
    audience: "UK fintechs, landlord platforms, wealth/pension apps, and high-volume SaaS",
    monthlyPricePence: 19_900,
    annualPricePence: 199_000,
    monthlyLiveQuota: 35_000,
    testModeUnlimited: true,
    overageBehavior: "hard_stop_429_unless_prepaid_credits",
    includedScopes: ALL_COMPUTE_SCOPES,
    highlights: [
      "35,000 billable live deterministic calls/month",
      "Priority UK fiscal-event rule updates and pre-expiry source-review alerts",
      "B2B API Terms, UK GDPR DPA, and documented subprocessor list",
      "Optional prepaid credit packs for peak January/April tax deadlines",
    ],
  },
  {
    code: "commercial_engine",
    name: "Commercial Engine Dual License",
    audience: "Proprietary software embedding @taxsorted/engine without AGPL-3.0 reciprocity",
    monthlyPricePence: null,
    annualPricePence: 600_000,
    monthlyLiveQuota: null,
    testModeUnlimited: true,
    overageBehavior: "annual_commercial_invoice",
    includedScopes: ALL_COMPUTE_SCOPES,
    highlights: [
      "Non-AGPL commercial right to bundle @taxsorted/engine directly in closed-source apps",
      "Annual invoice from Mindicraft Limited (company no. 13782045)",
      "Guaranteed Finance Act / Statutory Instrument rate-table updates + Vitest conformance suite",
      "Runs offline/in-VPC with zero client financial facts leaving your infrastructure",
    ],
  },
];

export const COMMERCIAL_ENGINE_EDITIONS: readonly CommercialEngineEdition[] = [
  {
    id: "uk-single-module",
    name: "UK Single Module (e.g. SDLT or Personal Tax)",
    annualPriceGbpRange: "£6,000/yr (SME) – £15,000/yr (Growth)",
    licensingModel: "non-agpl-commercial-dual-license",
    includes: [
      "Non-AGPL commercial embedding right for one UK ruleset module in one product",
      "Full TypeScript source, integer-pence contracts, and Vitest statutory conformance fixtures",
      "Documented statutory-update turnaround after UK Budgets and Finance Acts",
    ],
  },
  {
    id: "uk-full-suite",
    name: "UK Full Suite (SDLT + Personal Tax + MTD + VAT + WhyGraph)",
    annualPriceGbpRange: "£15,000/yr (SME) – £36,000/yr (Enterprise)",
    licensingModel: "non-agpl-commercial-dual-license",
    includes: [
      "All UK deterministic modules plus WhyGraph provenance and Tax Position Passport contracts",
      "Advance tax-year beta releases ahead of 6 April rate transitions",
      "Dedicated statutory changelog and source-freshness review summaries",
    ],
  },
  {
    id: "multi-jurisdiction-oem",
    name: "Multi-Jurisdiction / OEM Redistribution",
    annualPriceGbpRange: "Custom (£50,000+/yr)",
    licensingModel: "non-agpl-commercial-dual-license",
    includes: [
      "OEM redistribution rights and custom jurisdiction plugin collaboration",
      "Dedicated SLA and security/procurement documentation pack",
    ],
  },
];

export function planByCode(code: ApiPlanCode): ApiPlanDefinition {
  const found = API_PLANS.find((plan) => plan.code === code);
  if (!found) {
    throw new Error(`Unknown API plan code: ${code}`);
  }
  return found;
}

export function unitPricePenceForScope(scope: string): number {
  return (
    PAYG_CALL_PRICE_PENCE[scope as ApiKeyScope] ??
    PAYG_CALL_PRICE_PENCE["tax-expert:assess"]
  );
}

export interface BillabilityDecision {
  billable: boolean;
  reason:
    | "test_mode"
    | "non_2xx_response"
    | "source_review_required"
    | "completed_evaluation";
  unitPricePence: number;
}

/**
 * Determine whether one completed compute response is billable under G3-A Wall #5.
 *
 * Strictly non-billable:
 *   - test-mode keys (`ts_test_*`)
 *   - 4xx / 5xx responses
 *   - TaxSorted's own overdue-source stop (`source_review_required` / `SOURCE_REVIEW_OVERDUE`)
 *
 * Billable on live keys:
 *   - Completed HTTP 2xx deterministic evaluations, including explicit
 *     `needs_review`, `needs_facts`, `needs_professional_review` (non-overdue),
 *     `calculated`, `determined`, and VAT validation results.
 */
export function classifyApiCallBillability(input: {
  mode: ApiKeyMode;
  scope: string;
  httpStatus: number;
  responseBody?: unknown;
}): BillabilityDecision {
  const unitPricePence = unitPricePenceForScope(input.scope);

  if (input.mode === "test") {
    return { billable: false, reason: "test_mode", unitPricePence: 0 };
  }
  if (input.httpStatus < 200 || input.httpStatus >= 300) {
    return { billable: false, reason: "non_2xx_response", unitPricePence: 0 };
  }
  if (isSourceReviewRequiredPayload(input.responseBody)) {
    return {
      billable: false,
      reason: "source_review_required",
      unitPricePence: 0,
    };
  }
  return {
    billable: true,
    reason: "completed_evaluation",
    unitPricePence,
  };
}

function isSourceReviewRequiredPayload(payload: unknown): boolean {
  if (!payload || typeof payload !== "object") return false;
  const record = payload as Record<string, unknown>;
  if (
    record.status === "source_review_required" ||
    record.decision === "source_review_required" ||
    record.error === "source_review_required"
  ) {
    return true;
  }
  if (record.answer && typeof record.answer === "object") {
    const answer = record.answer as Record<string, unknown>;
    if (answer.decision === "source_review_required") return true;
    if (
      Array.isArray(answer.reasonCodes) &&
      answer.reasonCodes.includes("SOURCE_REVIEW_OVERDUE")
    ) {
      return true;
    }
  }
  return false;
}

export interface BillingSql {
  <Row extends object = Record<string, unknown>>(
    strings: TemplateStringsArray,
    ...values: unknown[]
  ): PromiseLike<readonly Row[]>;
  begin<T>(
    operation: (
      transaction: <Row extends object = Record<string, unknown>>(
        strings: TemplateStringsArray,
        ...values: unknown[]
      ) => PromiseLike<readonly Row[]>,
    ) => Promise<T>,
  ): PromiseLike<T>;
}

export interface WorkspaceBillingSnapshot {
  workspaceId: string;
  planCode: ApiPlanCode;
  billingStatus: BillingStatus;
  monthlyLiveQuota: number;
  creditBalancePence: number;
  hardSpendCapPence: number | null;
  monthlyBillableCalls: number;
  monthlyBilledPence: number;
}

export type AllowanceCheckResult =
  | {
      allowed: true;
      funding: "test_mode" | "monthly_quota" | "prepaid_credit";
      quotaRemaining: number | null;
      creditBalancePence: number;
      planCode: ApiPlanCode;
    }
  | {
      allowed: false;
      httpStatus: 402 | 429;
      error: "quota_exceeded" | "credit_exhausted" | "spend_cap_reached";
      message: string;
      quotaRemaining: number;
      creditBalancePence: number;
      planCode: ApiPlanCode;
    };

export function evaluateWorkspaceAllowance(input: {
  mode: ApiKeyMode;
  scope: string;
  snapshot: WorkspaceBillingSnapshot;
}): AllowanceCheckResult {
  const { mode, scope, snapshot } = input;
  const unitPrice = unitPricePenceForScope(scope);

  if (mode === "test") {
    return {
      allowed: true,
      funding: "test_mode",
      quotaRemaining: null,
      creditBalancePence: snapshot.creditBalancePence,
      planCode: snapshot.planCode,
    };
  }

  const quotaRemaining = Math.max(
    0,
    snapshot.monthlyLiveQuota - snapshot.monthlyBillableCalls,
  );
  if (quotaRemaining > 0) {
    return {
      allowed: true,
      funding: "monthly_quota",
      quotaRemaining,
      creditBalancePence: snapshot.creditBalancePence,
      planCode: snapshot.planCode,
    };
  }

  // Monthly included quota exhausted: check prepaid integer-pence credits and
  // any explicit workspace hard spend cap. Never allow silent runaway overages.
  if (snapshot.planCode === "payg" || snapshot.creditBalancePence > 0) {
    if (
      snapshot.hardSpendCapPence !== null &&
      snapshot.monthlyBilledPence + unitPrice > snapshot.hardSpendCapPence
    ) {
      return {
        allowed: false,
        httpStatus: 429,
        error: "spend_cap_reached",
        message:
          "This workspace reached its configured monthly hard spend cap. Raise the cap or wait for the next UTC calendar month.",
        quotaRemaining: 0,
        creditBalancePence: snapshot.creditBalancePence,
        planCode: snapshot.planCode,
      };
    }
    if (snapshot.creditBalancePence < unitPrice) {
      return {
        allowed: false,
        httpStatus: 402,
        error: "credit_exhausted",
        message:
          "Prepaid API credit balance is insufficient for this live call (hard stop at 0p). Top up credits or use a test key.",
        quotaRemaining: 0,
        creditBalancePence: snapshot.creditBalancePence,
        planCode: snapshot.planCode,
      };
    }
    return {
      allowed: true,
      funding: "prepaid_credit",
      quotaRemaining: 0,
      creditBalancePence: snapshot.creditBalancePence,
      planCode: snapshot.planCode,
    };
  }

  return {
    allowed: false,
    httpStatus: 429,
    error: "quota_exceeded",
    message:
      "Monthly included live API quota is exhausted (no silent overages). Wait for the next UTC month, add prepaid credits, or switch to a test key.",
    quotaRemaining: 0,
    creditBalancePence: snapshot.creditBalancePence,
    planCode: snapshot.planCode,
  };
}

export function currentUtcPeriodYm(now: Date = new Date()): string {
  return now.toISOString().slice(0, 7);
}

interface WorkspaceBillingRow {
  plan_code: ApiPlanCode;
  billing_status: BillingStatus;
  monthly_live_quota: number;
  credit_balance_pence: string | number;
  hard_spend_cap_pence: string | number | null;
  monthly_billable_calls: string | number;
  monthly_billed_pence: string | number;
}

export async function loadWorkspaceBillingSnapshot(
  database: BillingSql,
  workspaceId: string,
  periodYm: string,
): Promise<WorkspaceBillingSnapshot | null> {
  const rows = await database<WorkspaceBillingRow>`
    select
      w.plan_code,
      w.billing_status,
      w.monthly_live_quota,
      w.credit_balance_pence,
      w.hard_spend_cap_pence,
      coalesce(sum(u.billable_calls), 0) as monthly_billable_calls,
      coalesce(sum(u.billed_pence), 0) as monthly_billed_pence
    from api_workspaces w
    left join api_usage_monthly u
      on u.workspace_id = w.id
     and u.period_ym = ${periodYm}
     and u.mode = 'live'
    where w.id = ${workspaceId}
    group by w.id
    limit 1
  `;
  const row = rows[0];
  if (!row) return null;
  return {
    workspaceId,
    planCode: row.plan_code,
    billingStatus: row.billing_status,
    monthlyLiveQuota: Number(row.monthly_live_quota),
    creditBalancePence: Number(row.credit_balance_pence),
    hardSpendCapPence:
      row.hard_spend_cap_pence === null
        ? null
        : Number(row.hard_spend_cap_pence),
    monthlyBillableCalls: Number(row.monthly_billable_calls),
    monthlyBilledPence: Number(row.monthly_billed_pence),
  };
}

export interface UsageSettlementResult {
  billable: boolean;
  reason: BillabilityDecision["reason"];
  debitedPence: number;
  creditBalanceAfterPence: number | null;
}

/**
 * Atomically persist aggregate monthly usage and (only when billable and funded
 * by prepaid credits) debit the integer-pence ledger idempotently by requestId.
 * Zero taxpayer facts or request payloads are ever stored.
 */
export async function settleWorkspaceApiCall(
  database: BillingSql,
  input: {
    workspaceId: string;
    mode: ApiKeyMode;
    scope: string;
    requestId: string;
    periodYm: string;
    decision: BillabilityDecision;
    chargeCredits: boolean;
  },
): Promise<UsageSettlementResult> {
  const billableInc = input.decision.billable ? 1 : 0;
  const nonBillableInc = input.decision.billable ? 0 : 1;

  return await database.begin(async (tx) => {
    let debitedPence = 0;
    let creditBalanceAfterPence: number | null = null;

    if (
      input.decision.billable &&
      input.chargeCredits &&
      input.decision.unitPricePence > 0
    ) {
      const existingLedger = await tx<{ balance_after_pence: string | number }>`
        select balance_after_pence
        from api_credit_ledger
        where workspace_id = ${input.workspaceId}
          and request_id = ${input.requestId}
          and entry_type = 'usage_debit'
        limit 1
      `;
      if (existingLedger.length > 0) {
        return {
          billable: true,
          reason: input.decision.reason,
          debitedPence: 0,
          creditBalanceAfterPence: Number(
            existingLedger[0]!.balance_after_pence,
          ),
        };
      }

      const debitedRows = await tx<{ credit_balance_pence: string | number }>`
        update api_workspaces
        set credit_balance_pence = credit_balance_pence - ${input.decision.unitPricePence}
        where id = ${input.workspaceId}
          and credit_balance_pence >= ${input.decision.unitPricePence}
        returning credit_balance_pence
      `;
      if (debitedRows.length === 1) {
        debitedPence = input.decision.unitPricePence;
        creditBalanceAfterPence = Number(debitedRows[0]!.credit_balance_pence);
        await tx`
          insert into api_credit_ledger (
            workspace_id,
            entry_type,
            amount_pence,
            balance_after_pence,
            request_id,
            scope,
            note
          )
          values (
            ${input.workspaceId},
            'usage_debit',
            ${-debitedPence},
            ${creditBalanceAfterPence},
            ${input.requestId},
            ${input.scope},
            'Completed live deterministic API evaluation'
          )
        `;
      }
    }

    await tx`
      insert into api_usage_monthly (
        workspace_id,
        period_ym,
        mode,
        scope,
        billable_calls,
        non_billable_calls,
        billed_pence,
        updated_at
      )
      values (
        ${input.workspaceId},
        ${input.periodYm},
        ${input.mode},
        ${input.scope},
        ${billableInc},
        ${nonBillableInc},
        ${debitedPence},
        now()
      )
      on conflict (workspace_id, period_ym, mode, scope)
      do update set
        billable_calls = api_usage_monthly.billable_calls + excluded.billable_calls,
        non_billable_calls = api_usage_monthly.non_billable_calls + excluded.non_billable_calls,
        billed_pence = api_usage_monthly.billed_pence + excluded.billed_pence,
        updated_at = now()
    `;

    return {
      billable: input.decision.billable,
      reason: input.decision.reason,
      debitedPence,
      creditBalanceAfterPence,
    };
  });
}

export interface MeteringMiddlewareOptions {
  scope: ApiKeyScope;
  mode: BillingEnforcementMode;
  database: BillingSql;
  now?: () => Date;
}

/**
 * Environment-gated metering and quota guard for authenticated compute routes.
 *
 * When `mode === "off"` (default until billing enforcement is activated), this
 * middleware is a zero-query pass-through so existing deployments and mocked-SQL
 * tests incur no database queries.
 */
export function meterWorkspaceComputeCall(options: MeteringMiddlewareOptions) {
  const now = options.now ?? (() => new Date());

  return async (c: Context, next: Next) => {
    if (options.mode === "off") {
      await next();
      return;
    }

    const workspaceId = c.get("apiWorkspaceId");
    const keyMode = c.get("apiKeyMode");
    const requestId = c.get("requestId") ?? "unavailable";
    if (!workspaceId || !keyMode) {
      await next();
      return;
    }

    const periodYm = currentUtcPeriodYm(now());
    const snapshot = await loadWorkspaceBillingSnapshot(
      options.database,
      workspaceId,
      periodYm,
    );
    if (!snapshot) {
      await next();
      return;
    }

    const allowance = evaluateWorkspaceAllowance({
      mode: keyMode,
      scope: options.scope,
      snapshot,
    });

    if (!allowance.allowed && options.mode === "enforce") {
      c.header("X-TaxSorted-Plan", allowance.planCode);
      c.header("X-TaxSorted-Quota-Remaining", String(allowance.quotaRemaining));
      c.header("X-TaxSorted-Billable", "false");
      return c.json(
        {
          error: allowance.error,
          message: allowance.message,
          requestId,
          plan: allowance.planCode,
          quotaRemaining: allowance.quotaRemaining,
          creditBalancePence: allowance.creditBalancePence,
          nextActions: [
            {
              id: "inspect-api-plans",
              method: "GET",
              href: "/v1/api-plans",
              accepts: ["application/json"],
              description:
                "Inspect TaxSorted API plans, prepaid credit pricing, and current checkout availability.",
            },
            {
              id: "inspect-api-workspace",
              method: "GET",
              href: "/v1/api-workspace",
              accepts: ["application/json"],
              description:
                "Verify the presented workspace key mode and authorized scopes.",
            },
          ],
        },
        allowance.httpStatus,
      );
    }

    await next();

    let responseBody: unknown;
    const contentType = c.res.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      try {
        responseBody = await c.res.clone().json();
      } catch {
        responseBody = undefined;
      }
    }

    const decision = classifyApiCallBillability({
      mode: keyMode,
      scope: options.scope,
      httpStatus: c.res.status,
      responseBody,
    });

    const chargeCredits =
      options.mode === "enforce" &&
      allowance.allowed &&
      allowance.funding === "prepaid_credit";

    await settleWorkspaceApiCall(options.database, {
      workspaceId,
      mode: keyMode,
      scope: options.scope,
      requestId,
      periodYm,
      decision,
      chargeCredits,
    });

    c.header("X-TaxSorted-Plan", snapshot.planCode);
    c.header("X-TaxSorted-Billable", decision.billable ? "true" : "false");
    c.header("X-TaxSorted-Billability-Reason", decision.reason);
    if (allowance.allowed && allowance.quotaRemaining !== null) {
      const remainingAfter = decision.billable
        ? Math.max(0, allowance.quotaRemaining - 1)
        : allowance.quotaRemaining;
      c.header("X-TaxSorted-Quota-Remaining", String(remainingAfter));
    }
  };
}

// ---------------------------------------------------------------------------
// Stripe webhook signature verification & idempotent event processing
// ---------------------------------------------------------------------------

export interface VerifiedStripeSignature {
  valid: boolean;
  timestampSeconds?: number;
  reason?:
    | "missing_header"
    | "malformed_header"
    | "timestamp_out_of_tolerance"
    | "signature_mismatch";
}

/**
 * Verify a Stripe `Stripe-Signature` header against the exact raw request body
 * using HMAC-SHA256 and constant-time comparison (no external SDK required).
 */
export function verifyStripeWebhookSignature(input: {
  rawBody: string;
  signatureHeader: string | undefined;
  webhookSecret: string;
  nowSeconds?: number;
  toleranceSeconds?: number;
}): VerifiedStripeSignature {
  const header = input.signatureHeader?.trim();
  if (!header) return { valid: false, reason: "missing_header" };

  let timestampRaw: string | null = null;
  const v1Signatures: string[] = [];
  for (const part of header.split(",")) {
    const [k, v] = part.trim().split("=", 2);
    if (!k || !v) continue;
    if (k === "t" && timestampRaw === null) timestampRaw = v;
    if (k === "v1") v1Signatures.push(v);
  }
  if (!timestampRaw || !/^\d+$/u.test(timestampRaw) || v1Signatures.length === 0) {
    return { valid: false, reason: "malformed_header" };
  }

  const timestampSeconds = Number(timestampRaw);
  const nowSeconds = input.nowSeconds ?? Math.floor(Date.now() / 1_000);
  const tolerance = input.toleranceSeconds ?? 300;
  if (Math.abs(nowSeconds - timestampSeconds) > tolerance) {
    return {
      valid: false,
      timestampSeconds,
      reason: "timestamp_out_of_tolerance",
    };
  }

  const signedPayload = `${timestampSeconds}.${input.rawBody}`;
  const expectedHex = createHmac("sha256", input.webhookSecret)
    .update(signedPayload, "utf8")
    .digest("hex");
  const expectedBuffer = Buffer.from(expectedHex, "hex");

  for (const candidate of v1Signatures) {
    if (!/^[0-9a-f]{64}$/iu.test(candidate)) continue;
    const candidateBuffer = Buffer.from(candidate, "hex");
    if (
      candidateBuffer.length === expectedBuffer.length &&
      timingSafeEqual(candidateBuffer, expectedBuffer)
    ) {
      return { valid: true, timestampSeconds };
    }
  }
  return { valid: false, timestampSeconds, reason: "signature_mismatch" };
}

export interface StripeWebhookEventEnvelope {
  id: string;
  type: string;
  livemode: boolean;
  data: {
    object: Record<string, unknown>;
  };
}

export interface StripeWebhookProcessingResult {
  status: "processed" | "duplicate" | "ignored" | "environment_mismatch";
  eventId: string;
  eventType: string;
  workspaceId: string | null;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

function extractUuid(value: unknown): string | null {
  return typeof value === "string" && UUID_RE.test(value)
    ? value.toLowerCase()
    : null;
}

function extractPlanCode(value: unknown): ApiPlanCode | null {
  if (
    value === "sandbox" ||
    value === "payg" ||
    value === "builder" ||
    value === "platform" ||
    value === "commercial_engine"
  ) {
    return value;
  }
  return null;
}

function extractPositiveIntegerPence(value: unknown): number | null {
  const num =
    typeof value === "number"
      ? value
      : typeof value === "string" && /^\d+$/u.test(value)
        ? Number(value)
        : NaN;
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

/**
 * Process one verified Stripe webhook event idempotently in one transaction.
 * Enforces strict environment pinning (`event.livemode === (env === 'live')`).
 */
export async function processStripeWebhookEvent(
  database: BillingSql,
  event: StripeWebhookEventEnvelope,
  environment: BillingEnvironment,
): Promise<StripeWebhookProcessingResult> {
  if (event.livemode !== (environment === "live")) {
    return {
      status: "environment_mismatch",
      eventId: event.id,
      eventType: event.type,
      workspaceId: null,
    };
  }

  const obj = event.data.object ?? {};
  const metadata =
    obj.metadata && typeof obj.metadata === "object"
      ? (obj.metadata as Record<string, unknown>)
      : {};
  const workspaceId = extractUuid(metadata.taxsorted_workspace_id);

  return await database.begin(async (tx) => {
    const inserted = await tx<{ event_id: string }>`
      insert into stripe_webhook_events (
        event_id,
        environment,
        livemode,
        event_type,
        workspace_id
      )
      values (
        ${event.id},
        ${environment},
        ${event.livemode},
        ${event.type},
        ${workspaceId}
      )
      on conflict (event_id, environment) do nothing
      returning event_id
    `;
    if (inserted.length === 0) {
      return {
        status: "duplicate" as const,
        eventId: event.id,
        eventType: event.type,
        workspaceId,
      };
    }

    if (!workspaceId) {
      return {
        status: "ignored" as const,
        eventId: event.id,
        eventType: event.type,
        workspaceId: null,
      };
    }

    if (event.type === "checkout.session.completed") {
      const creditTopupPence = extractPositiveIntegerPence(
        metadata.taxsorted_credit_pence,
      );
      const planCode = extractPlanCode(metadata.taxsorted_plan_code);
      const stripeCustomerId =
        typeof obj.customer === "string" ? obj.customer : null;
      const stripeSubscriptionId =
        typeof obj.subscription === "string" ? obj.subscription : null;
      const customerDetails =
        obj.customer_details && typeof obj.customer_details === "object"
          ? (obj.customer_details as Record<string, unknown>)
          : {};
      const billingEmail =
        typeof customerDetails.email === "string"
          ? customerDetails.email
          : null;

      if (creditTopupPence !== null) {
        const updated = await tx<{ credit_balance_pence: string | number }>`
          update api_workspaces
          set
            credit_balance_pence = credit_balance_pence + ${creditTopupPence},
            plan_code = case when plan_code = 'sandbox' then 'payg' else plan_code end,
            billing_status = 'active',
            billing_environment = ${environment},
            stripe_customer_id = coalesce(${stripeCustomerId}, stripe_customer_id),
            billing_email = coalesce(${billingEmail}, billing_email)
          where id = ${workspaceId}
          returning credit_balance_pence
        `;
        if (updated.length === 1) {
          const balanceAfter = Number(updated[0]!.credit_balance_pence);
          await tx`
            insert into api_credit_ledger (
              workspace_id,
              entry_type,
              amount_pence,
              balance_after_pence,
              stripe_event_id,
              note
            )
            values (
              ${workspaceId},
              'topup',
              ${creditTopupPence},
              ${balanceAfter},
              ${event.id},
              'Prepaid GBP credit top-up via Stripe Checkout'
            )
          `;
          await tx`
            insert into api_key_audit_events (
              workspace_id,
              event_type,
              actor_type,
              actor_ref,
              metadata
            )
            values (
              ${workspaceId},
              'credit_topped_up',
              'stripe_webhook',
              ${event.id},
              ${JSON.stringify({ amountPence: creditTopupPence, balanceAfterPence: balanceAfter })}::jsonb
            )
          `;
        }
        return {
          status: "processed" as const,
          eventId: event.id,
          eventType: event.type,
          workspaceId,
        };
      }

      if (planCode) {
        const plan = planByCode(planCode);
        const monthlyQuota = plan.monthlyLiveQuota ?? 250;
        await tx`
          update api_workspaces
          set
            plan_code = ${planCode},
            billing_status = 'active',
            billing_environment = ${environment},
            monthly_live_quota = ${monthlyQuota},
            stripe_customer_id = coalesce(${stripeCustomerId}, stripe_customer_id),
            stripe_subscription_id = coalesce(${stripeSubscriptionId}, stripe_subscription_id),
            billing_email = coalesce(${billingEmail}, billing_email)
          where id = ${workspaceId}
        `;
        await tx`
          insert into api_key_audit_events (
            workspace_id,
            event_type,
            actor_type,
            actor_ref,
            metadata
          )
          values (
            ${workspaceId},
            'plan_changed',
            'stripe_webhook',
            ${event.id},
            ${JSON.stringify({ planCode, billingStatus: "active", monthlyLiveQuota: monthlyQuota })}::jsonb
          )
        `;
        return {
          status: "processed" as const,
          eventId: event.id,
          eventType: event.type,
          workspaceId,
        };
      }
    }

    if (
      event.type === "customer.subscription.updated" ||
      event.type === "customer.subscription.deleted"
    ) {
      const planCode =
        event.type === "customer.subscription.deleted"
          ? "sandbox"
          : (extractPlanCode(metadata.taxsorted_plan_code) ?? "builder");
      const plan = planByCode(planCode);
      const rawStatus = typeof obj.status === "string" ? obj.status : "";
      const billingStatus: BillingStatus =
        event.type === "customer.subscription.deleted"
          ? "canceled"
          : rawStatus === "past_due" || rawStatus === "unpaid"
            ? "past_due"
            : "active";
      const monthlyQuota =
        billingStatus === "canceled" ? 250 : (plan.monthlyLiveQuota ?? 250);
      const periodEndUnix =
        typeof obj.current_period_end === "number"
          ? new Date(obj.current_period_end * 1_000)
          : null;

      await tx`
        update api_workspaces
        set
          plan_code = ${planCode},
          billing_status = ${billingStatus},
          monthly_live_quota = ${monthlyQuota},
          current_period_end = ${periodEndUnix}
        where id = ${workspaceId}
      `;
      await tx`
        insert into api_key_audit_events (
          workspace_id,
          event_type,
          actor_type,
          actor_ref,
          metadata
        )
        values (
          ${workspaceId},
          'plan_changed',
          'stripe_webhook',
          ${event.id},
          ${JSON.stringify({ planCode, billingStatus, monthlyLiveQuota: monthlyQuota })}::jsonb
        )
      `;
      return {
        status: "processed" as const,
        eventId: event.id,
        eventType: event.type,
        workspaceId,
      };
    }

    if (event.type === "invoice.payment_failed") {
      await tx`
        update api_workspaces
        set billing_status = 'past_due'
        where id = ${workspaceId}
      `;
      await tx`
        insert into api_key_audit_events (
          workspace_id,
          event_type,
          actor_type,
          actor_ref,
          metadata
        )
        values (
          ${workspaceId},
          'plan_changed',
          'stripe_webhook',
          ${event.id},
          ${JSON.stringify({ billingStatus: "past_due" })}::jsonb
        )
      `;
      return {
        status: "processed" as const,
        eventId: event.id,
        eventType: event.type,
        workspaceId,
      };
    }

    return {
      status: "ignored" as const,
      eventId: event.id,
      eventType: event.type,
      workspaceId,
    };
  });
}
