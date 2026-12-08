// Agent & Developer API pricing catalog, rate limiting, and billable-only
// usage metering. Stores aggregate counters and integer-pence ledger rows
// only — never request facts or taxpayer payloads.

import type { Context, Next } from "hono";
import { sql } from "./db.js";
import {
  developerConsoleUrl,
  professionalToolsOpenApiPath,
  professionalToolsPath,
} from "./professional-tools-contract.js";

export type ApiPlanId = "sandbox" | "payg" | "builder" | "scale" | "enterprise";

export type ApiComputeScope =
  | "sdlt:calculate"
  | "tax-expert:assess"
  | "personal-tax:assess"
  | "vat:validate";

export const ALL_API_COMPUTE_SCOPES: readonly ApiComputeScope[] = [
  "sdlt:calculate",
  "tax-expert:assess",
  "personal-tax:assess",
  "vat:validate",
];

export interface ApiPlanDefinition {
  readonly id: ApiPlanId;
  readonly label: string;
  readonly monthlyPricePence: number | null;
  readonly annualPricePence: number | null;
  readonly monthlyLiveIncluded: number;
  readonly monthlyTestIncluded: number;
  readonly rateLimitPerMinute: number;
  /** Per-call fallback cost when opt-in credit fallback is active on a paid subscription. */
  readonly fallbackPerCallPence: number | null;
  readonly summary: string;
}

export const API_PLANS: Readonly<Record<ApiPlanId, ApiPlanDefinition>> = {
  sandbox: {
    id: "sandbox",
    label: "Developer Sandbox",
    monthlyPricePence: 0,
    annualPricePence: 0,
    monthlyLiveIncluded: 50,
    monthlyTestIncluded: 250,
    rateLimitPerMinute: 10,
    fallbackPerCallPence: null,
    summary:
      "Free self-service workspace: 50 live and 250 test compute calls per month, full WhyGraph citations, no card required.",
  },
  payg: {
    id: "payg",
    label: "Pay-As-You-Go Credits",
    monthlyPricePence: 0,
    annualPricePence: 0,
    monthlyLiveIncluded: 50,
    monthlyTestIncluded: 250,
    rateLimitPerMinute: 20,
    fallbackPerCallPence: null,
    summary:
      "Prepaid GBP credits via Stripe (from £10): 2p standard calculations, 5p deep assessments, hard stop at £0.",
  },
  builder: {
    id: "builder",
    label: "Builder / Firm",
    monthlyPricePence: 4_900,
    annualPricePence: 49_000,
    monthlyLiveIncluded: 5_000,
    monthlyTestIncluded: 2_500,
    rateLimitPerMinute: 30,
    fallbackPerCallPence: 1,
    summary:
      "£49/month (£490/year): 5,000 live calls/month, multi-key rotation, key audit trail, UK GDPR DPA and optional 1p/call credit fallback.",
  },
  scale: {
    id: "scale",
    label: "Platform / Scale",
    monthlyPricePence: 19_900,
    annualPricePence: 199_000,
    monthlyLiveIncluded: 35_000,
    monthlyTestIncluded: 10_000,
    rateLimitPerMinute: 60,
    fallbackPerCallPence: 1,
    summary:
      "£199/month (£1,990/year): 35,000 live calls/month, higher burst limits, priority Budget/rule updates and SLA.",
  },
  enterprise: {
    id: "enterprise",
    label: "Enterprise / Commercial Engine",
    monthlyPricePence: null,
    annualPricePence: null,
    monthlyLiveIncluded: 1_000_000,
    monthlyTestIncluded: 1_000_000,
    rateLimitPerMinute: 120,
    fallbackPerCallPence: 0,
    summary:
      "Custom annual contract and commercial dual-licence alongside AGPL-3.0 for proprietary embedding.",
  },
};

export interface ScopePriceDefinition {
  readonly scope: ApiComputeScope;
  readonly unitPricePence: number;
  readonly tier: "standard" | "deep-assessment";
  readonly description: string;
}

export const API_SCOPE_PRICING: Readonly<Record<ApiComputeScope, ScopePriceDefinition>> = {
  "sdlt:calculate": {
    scope: "sdlt:calculate",
    unitPricePence: 2,
    tier: "standard",
    description: "Residential SDLT calculation (England & Northern Ireland)",
  },
  "vat:validate": {
    scope: "vat:validate",
    unitPricePence: 2,
    tier: "standard",
    description: "Pure 9-box UK VAT return validation and totals verification",
  },
  "tax-expert:assess": {
    scope: "tax-expert:assess",
    unitPricePence: 5,
    tier: "deep-assessment",
    description: "MTD for Income Tax readiness assessment with WhyGraph receipts",
  },
  "personal-tax:assess": {
    scope: "personal-tax:assess",
    unitPricePence: 5,
    tier: "deep-assessment",
    description: "2026/27 ANI, Personal Allowance taper, HICBC and Tax-Free Childcare income assessment",
  },
};

export interface CreditPackDefinition {
  readonly id: "credits_1000" | "credits_2500" | "credits_10000";
  readonly amountPence: number;
  readonly label: string;
}

export const API_CREDIT_PACKS: readonly CreditPackDefinition[] = [
  { id: "credits_1000", amountPence: 1_000, label: "£10 API credit pack" },
  { id: "credits_2500", amountPence: 2_500, label: "£25 API credit pack" },
  { id: "credits_10000", amountPence: 10_000, label: "£100 API credit pack" },
];

export interface WorkspaceBillingContext {
  readonly plan: ApiPlanId;
  readonly creditBalancePence: number;
  readonly allowCreditFallback: boolean;
  readonly monthlySpendCapPence: number | null;
  readonly monthlyLiveUsed: number;
  readonly monthlyTestUsed: number;
  readonly monthlyCreditSpentPence: number;
  /** False when a unit-test SQL mock omits billing columns (keeps legacy auth mocks intact). */
  readonly billingStateAvailable: boolean;
}

declare module "hono" {
  interface ContextVariableMap {
    apiWorkspaceBilling?: WorkspaceBillingContext;
  }
}

export function currentPeriodYm(now: Date = new Date()): string {
  return now.toISOString().slice(0, 7);
}

export function nextMonthResetIso(now: Date = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0)).toISOString();
}

export function isApiPlanId(value: unknown): value is ApiPlanId {
  return (
    value === "sandbox" ||
    value === "payg" ||
    value === "builder" ||
    value === "scale" ||
    value === "enterprise"
  );
}

export function unitCostPenceForCall(plan: ApiPlanId, scope: ApiComputeScope): number {
  const planDef = API_PLANS[plan];
  if (planDef.fallbackPerCallPence !== null) return planDef.fallbackPerCallPence;
  return API_SCOPE_PRICING[scope].unitPricePence;
}

export function canDrawFromCredits(
  billing: WorkspaceBillingContext,
  costPence: number,
): { allowed: true } | { allowed: false; reason: "fallback_disabled" | "insufficient_credits" | "spend_cap_reached" } {
  const creditEligible =
    billing.plan === "payg" ||
    billing.creditBalancePence > 0 && (billing.plan === "sandbox" || billing.allowCreditFallback);
  if (!creditEligible) {
    return { allowed: false, reason: "fallback_disabled" };
  }
  if (billing.creditBalancePence < costPence) {
    return { allowed: false, reason: "insufficient_credits" };
  }
  if (
    billing.monthlySpendCapPence !== null &&
    billing.monthlyCreditSpentPence + costPence > billing.monthlySpendCapPence
  ) {
    return { allowed: false, reason: "spend_cap_reached" };
  }
  return { allowed: true };
}

// Per-process fixed-window per-minute burst limiter keyed by workspaceId.
// Keeps accidental agent retry loops from saturating the Fly machine.
interface RateWindow {
  minuteBucket: number;
  count: number;
}
const rateWindows = new Map<string, RateWindow>();

export function resetWorkspaceRateLimits() {
  rateWindows.clear();
}

export function consumeWorkspaceRateLimit(
  workspaceId: string,
  limitPerMinute: number,
  nowMs: number = Date.now(),
): { allowed: boolean; limit: number; remaining: number; resetEpochSeconds: number } {
  const minuteBucket = Math.floor(nowMs / 60_000);
  const resetEpochSeconds = (minuteBucket + 1) * 60;
  const current = rateWindows.get(workspaceId);
  if (!current || current.minuteBucket !== minuteBucket) {
    if (rateWindows.size > 10_000) rateWindows.clear();
    rateWindows.set(workspaceId, { minuteBucket, count: 1 });
    return {
      allowed: true,
      limit: limitPerMinute,
      remaining: Math.max(0, limitPerMinute - 1),
      resetEpochSeconds,
    };
  }
  if (current.count >= limitPerMinute) {
    return {
      allowed: false,
      limit: limitPerMinute,
      remaining: 0,
      resetEpochSeconds,
    };
  }
  current.count += 1;
  return {
    allowed: true,
    limit: limitPerMinute,
    remaining: Math.max(0, limitPerMinute - current.count),
    resetEpochSeconds,
  };
}

export interface MeterStore {
  recordIncludedCall(params: {
    workspaceId: string;
    periodYm: string;
    mode: "test" | "live";
    scope: ApiComputeScope;
    billable: boolean;
  }): Promise<void>;
  debitCreditCall(params: {
    workspaceId: string;
    periodYm: string;
    scope: ApiComputeScope;
    requestId: string;
    costPence: number;
  }): Promise<{ debited: boolean; balanceAfterPence: number }>;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

export const postgresMeterStore: MeterStore = {
  async recordIncludedCall({ workspaceId, periodYm, mode, scope, billable }) {
    const billableInc = billable ? 1 : 0;
    const nonBillableInc = billable ? 0 : 1;
    await sql`
      insert into api_usage_monthly (
        workspace_id, period_ym, mode, scope, billable_calls, non_billable_calls, updated_at
      )
      values (${workspaceId}, ${periodYm}, ${mode}, ${scope}, ${billableInc}, ${nonBillableInc}, now())
      on conflict (workspace_id, period_ym, mode, scope)
      do update set
        billable_calls = api_usage_monthly.billable_calls + ${billableInc},
        non_billable_calls = api_usage_monthly.non_billable_calls + ${nonBillableInc},
        updated_at = now()
    `;
  },

  async debitCreditCall({ workspaceId, periodYm, scope, requestId, costPence }) {
    const validReqId = UUID_RE.test(requestId) ? requestId : null;
    return await sql.begin(async (tx) => {
      const q = tx as unknown as typeof sql;
      const [updated] = await q`
        update api_workspaces
        set credit_balance_pence = credit_balance_pence - ${costPence},
            updated_at = now()
        where id = ${workspaceId}
          and status = 'active'
          and credit_balance_pence >= ${costPence}
        returning credit_balance_pence
      `;
      if (!updated) {
        const [cur] = await q`
          select credit_balance_pence from api_workspaces where id = ${workspaceId} limit 1
        `;
        return {
          debited: false,
          balanceAfterPence: Number(cur?.credit_balance_pence ?? 0),
        };
      }
      const balanceAfter = Number(updated.credit_balance_pence);
      await q`
        insert into api_credit_ledger (
          workspace_id, delta_pence, balance_after_pence, kind, scope, request_id
        )
        values (${workspaceId}, ${-costPence}, ${balanceAfter}, 'api_call_debit', ${scope}, ${validReqId})
        on conflict (request_id) do nothing
      `;
      await q`
        insert into api_usage_monthly (
          workspace_id, period_ym, mode, scope, billable_calls, non_billable_calls, updated_at
        )
        values (${workspaceId}, ${periodYm}, 'live', ${scope}, 1, 0, now())
        on conflict (workspace_id, period_ym, mode, scope)
        do update set
          billable_calls = api_usage_monthly.billable_calls + 1,
          updated_at = now()
      `;
      return { debited: true, balanceAfterPence: balanceAfter };
    });
  },
};

export interface MeterMiddlewareOptions {
  scope: ApiComputeScope;
  /** Inspect a 200 JSON body to decide whether the result is billable (e.g. never bill source_review_required). */
  isBillableBody?: (body: unknown) => boolean;
  store?: MeterStore;
  now?: () => Date;
}

export function quotaExceededNextActions(scope: ApiComputeScope) {
  return [
    {
      id: "top-up-credits",
      method: "GET" as const,
      href: `${developerConsoleUrl}?action=topup&scope=${encodeURIComponent(scope)}`,
      accepts: ["text/html"],
      description:
        "Add £10+ pay-as-you-go GBP credits via Stripe in the Developer Console (2p–5p per billable call).",
    },
    {
      id: "upgrade-builder",
      method: "GET" as const,
      href: `${developerConsoleUrl}?plan=builder&scope=${encodeURIComponent(scope)}`,
      accepts: ["text/html"],
      description:
        "Upgrade to Builder (£49/month, 5,000 live calls/month, key audit log and UK GDPR DPA).",
    },
    {
      id: "inspect-professional-tools",
      method: "GET" as const,
      href: professionalToolsPath,
      accepts: ["application/json"],
      description:
        "Inspect current tool pricing, scopes and boundaries.",
    },
  ];
}

/**
 * Enforce rate limits, monthly included allowance / prepaid credit balance,
 * and post-compute billable-only usage accounting on stateless compute POSTs.
 */
export function meterComputeEndpoint(options: MeterMiddlewareOptions) {
  const store = options.store ?? postgresMeterStore;
  const nowFn = options.now ?? (() => new Date());

  return async (c: Context, next: Next) => {
    const billing = c.get("apiWorkspaceBilling");
    const workspaceId = c.get("apiWorkspaceId");
    const mode = c.get("apiKeyMode");
    const requestId = c.get("requestId") ?? "unavailable";

    // When a unit test mocks only the minimal key lookup without billing columns,
    // let the handler execute and emit non-mutating default telemetry headers.
    if (!billing || !billing.billingStateAvailable) {
      await next();
      c.header("X-TaxSorted-Plan", billing?.plan ?? "sandbox");
      c.header("X-TaxSorted-Billable", "false");
      c.header("X-TaxSorted-Cost-Pence", "0");
      return;
    }

    const now = nowFn();
    const planDef = API_PLANS[billing.plan];
    const rate = consumeWorkspaceRateLimit(
      workspaceId,
      planDef.rateLimitPerMinute,
      now.getTime(),
    );
    c.header("X-RateLimit-Limit", String(rate.limit));
    c.header("X-RateLimit-Remaining", String(rate.remaining));
    c.header("X-RateLimit-Reset", String(rate.resetEpochSeconds));
    c.header("X-TaxSorted-Plan", billing.plan);

    if (!rate.allowed) {
      const retryAfter = Math.max(1, rate.resetEpochSeconds - Math.floor(now.getTime() / 1000));
      c.header("Retry-After", String(retryAfter));
      c.header("Cache-Control", "no-store");
      c.header("X-TaxSorted-Billable", "false");
      c.header("X-TaxSorted-Cost-Pence", "0");
      return c.json(
        {
          type: "https://taxsorted.io/problems/rate-limit-exceeded",
          title: "Workspace rate limit exceeded",
          status: 429,
          error: "rate_limit_exceeded",
          message: `This workspace exceeded its ${rate.limit} requests/minute burst limit. Wait ${retryAfter}s before retrying.`,
          requestId,
          plan: billing.plan,
          retryAfterSeconds: retryAfter,
          nextActions: quotaExceededNextActions(options.scope),
        },
        429,
      );
    }

    const quotaLimit =
      mode === "test" ? planDef.monthlyTestIncluded : planDef.monthlyLiveIncluded;
    const quotaUsed =
      mode === "test" ? billing.monthlyTestUsed : billing.monthlyLiveUsed;
    const withinIncludedQuota = quotaUsed < quotaLimit;
    const callCostPence =
      mode === "live" && !withinIncludedQuota
        ? unitCostPenceForCall(billing.plan, options.scope)
        : 0;

    if (!withinIncludedQuota) {
      if (mode === "test") {
        c.header("Cache-Control", "no-store");
        c.header("X-TaxSorted-Billable", "false");
        c.header("X-TaxSorted-Cost-Pence", "0");
        c.header("X-TaxSorted-Quota-Remaining", "0");
        c.header("X-TaxSorted-Credit-Balance-Pence", String(billing.creditBalancePence));
        return c.json(
          {
            type: "https://taxsorted.io/problems/quota-exceeded",
            title: "Workspace monthly test quota exhausted",
            status: 429,
            error: "quota_exceeded",
            message: `This workspace has used all ${quotaLimit} monthly test calls on the ${planDef.label} plan.`,
            requestId,
            plan: billing.plan,
            mode,
            quotaLimit,
            quotaUsed,
            creditBalancePence: billing.creditBalancePence,
            resetsAt: nextMonthResetIso(now),
            nextActions: quotaExceededNextActions(options.scope),
          },
          429,
        );
      }

      const creditCheck = canDrawFromCredits(billing, callCostPence);
      if (!creditCheck.allowed) {
        c.header("Cache-Control", "no-store");
        c.header("X-TaxSorted-Billable", "false");
        c.header("X-TaxSorted-Cost-Pence", "0");
        c.header("X-TaxSorted-Quota-Remaining", "0");
        c.header("X-TaxSorted-Credit-Balance-Pence", String(billing.creditBalancePence));
        const detailByReason = {
          fallback_disabled:
            "Included monthly live allowance is exhausted and prepaid credit fallback is not enabled for this workspace.",
          insufficient_credits:
            `Included monthly live allowance is exhausted and credit balance (${billing.creditBalancePence}p) is below the ${callCostPence}p call price.`,
          spend_cap_reached:
            "This workspace reached its configured monthly credit spend cap. Raise the cap in the Developer Console to continue.",
        };
        return c.json(
          {
            type: "https://taxsorted.io/problems/quota-exceeded",
            title: "Workspace monthly quota or credit balance exhausted",
            status: 429,
            error: "quota_exceeded",
            reason: creditCheck.reason,
            message: detailByReason[creditCheck.reason],
            requestId,
            plan: billing.plan,
            mode,
            quotaLimit,
            quotaUsed,
            unitCostPence: callCostPence,
            creditBalancePence: billing.creditBalancePence,
            resetsAt: nextMonthResetIso(now),
            nextActions: quotaExceededNextActions(options.scope),
          },
          429,
        );
      }
    }

    await next();

    let billable = false;
    if (c.res.status === 200) {
      if (!options.isBillableBody) {
        billable = true;
      } else {
        try {
          const parsed = await c.res.clone().json();
          billable = options.isBillableBody(parsed);
        } catch {
          billable = false;
        }
      }
    }

    const periodYm = currentPeriodYm(now);
    let finalQuotaRemaining = Math.max(0, quotaLimit - quotaUsed);
    let finalCreditBalance = billing.creditBalancePence;
    let chargedPence = 0;

    if (!billable || mode === "test" || withinIncludedQuota) {
      await store.recordIncludedCall({
        workspaceId,
        periodYm,
        mode,
        scope: options.scope,
        billable,
      });
      if (billable) {
        finalQuotaRemaining = Math.max(0, quotaLimit - (quotaUsed + 1));
      }
    } else {
      const debit = await store.debitCreditCall({
        workspaceId,
        periodYm,
        scope: options.scope,
        requestId,
        costPence: callCostPence,
      });
      if (!debit.debited) {
        // Concurrent request drained balance between pre-flight and settlement.
        c.header("X-TaxSorted-Billable", "false");
        c.header("X-TaxSorted-Cost-Pence", "0");
        c.header("X-TaxSorted-Quota-Remaining", "0");
        c.header("X-TaxSorted-Credit-Balance-Pence", String(debit.balanceAfterPence));
        c.res = c.json(
          {
            type: "https://taxsorted.io/problems/quota-exceeded",
            title: "Workspace credit balance exhausted",
            status: 429,
            error: "quota_exceeded",
            reason: "insufficient_credits",
            message:
              "Workspace prepaid credits were exhausted by a concurrent request. Top up in the Developer Console and retry.",
            requestId,
            plan: billing.plan,
            mode,
            quotaLimit,
            quotaUsed,
            unitCostPence: callCostPence,
            creditBalancePence: debit.balanceAfterPence,
            resetsAt: nextMonthResetIso(now),
            nextActions: quotaExceededNextActions(options.scope),
          },
          429,
        );
        return;
      }
      finalCreditBalance = debit.balanceAfterPence;
      chargedPence = callCostPence;
      finalQuotaRemaining = 0;
    }

    c.header("X-TaxSorted-Plan", billing.plan);
    c.header("X-TaxSorted-Billable", String(billable && mode === "live"));
    c.header("X-TaxSorted-Cost-Pence", String(chargedPence));
    c.header("X-TaxSorted-Quota-Remaining", String(finalQuotaRemaining));
    c.header("X-TaxSorted-Credit-Balance-Pence", String(finalCreditBalance));
    if (!c.res.headers.has("Link")) {
      c.header(
        "Link",
        [
          `<${professionalToolsPath}>; rel="help"; type="application/json"`,
          `<${professionalToolsOpenApiPath}>; rel="service-desc"; type="application/vnd.oai.openapi+json;version=3.1"`,
        ].join(", "),
      );
    }
  };
}
