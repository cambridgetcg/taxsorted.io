import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import {
  classifyApiCallBillability,
  evaluateWorkspaceAllowance,
  meterWorkspaceComputeCall,
  processStripeWebhookEvent,
  settleWorkspaceApiCall,
  verifyStripeWebhookSignature,
  type BillingSql,
  type WorkspaceBillingSnapshot,
} from "../api-billing.js";
import {
  updateWorkspaceSpendCap,
  type LifecycleSql,
  type LifecycleTransaction,
} from "../api-key-lifecycle.js";
import { createStripeWebhookRoutes } from "../routes/api-plans.js";
import { requestId } from "../request-id.js";

const WORKSPACE_ID = "11111111-1111-4111-8111-111111111111";
const WEBHOOK_SECRET = "whsec_test_slice1_signing_secret";

interface RecordedQuery {
  text: string;
  values: unknown[];
}

function makeFakeBillingSql(responses: readonly (readonly object[])[]) {
  const queue = [...responses];
  const queries: RecordedQuery[] = [];
  const run = ((<Row extends object>(
    strings: TemplateStringsArray,
    ...values: unknown[]
  ) => {
    const text = strings.join("?").replace(/\s+/gu, " ").trim();
    queries.push({ text, values });
    const next = queue.shift();
    if (!next) throw new Error(`No fake SQL response for: ${text}`);
    return Promise.resolve(next as readonly Row[]);
  }) as unknown) as BillingSql;
  run.begin = async <T>(
    operation: (
      tx: <Row extends object>(
        strings: TemplateStringsArray,
        ...values: unknown[]
      ) => PromiseLike<readonly Row[]>,
    ) => Promise<T>,
  ) => await operation(run);
  return { sql: run, queries };
}

function signStripeBody(rawBody: string, timestampSeconds: number, secret = WEBHOOK_SECRET) {
  const sig = createHmac("sha256", secret)
    .update(`${timestampSeconds}.${rawBody}`, "utf8")
    .digest("hex");
  return `t=${timestampSeconds},v1=${sig}`;
}

describe("011_api_workspace_billing.sql schema invariants", () => {
  const sqlText = readFileSync(
    new URL("../../migrations/011_api_workspace_billing.sql", import.meta.url),
    "utf8",
  );

  it("keeps consumer users untouched and scopes billing tables to api_workspaces", () => {
    expect(sqlText).not.toMatch(/alter\s+table\s+users/i);
    expect(sqlText).toContain("alter table api_workspaces");
    expect(sqlText).toContain("create table if not exists api_key_audit_events");
    expect(sqlText).toContain("create table if not exists api_usage_monthly");
    expect(sqlText).toContain("create table if not exists api_credit_ledger");
    expect(sqlText).toContain("create table if not exists stripe_webhook_events");
    expect(sqlText).toContain("check (credit_balance_pence >= 0)");
    expect(sqlText).toContain("check (livemode = (environment = 'live'))");
  });
});

describe("G3-A Wall #5: non-billable failure guarantees", () => {
  it("never bills test-mode calls regardless of status", () => {
    expect(
      classifyApiCallBillability({
        mode: "test",
        scope: "sdlt:calculate",
        httpStatus: 200,
        responseBody: { status: "calculated" },
      }),
    ).toEqual({ billable: false, reason: "test_mode", unitPricePence: 0 });
  });

  it.each([400, 401, 403, 413, 415, 422, 429, 500, 503])(
    "never bills HTTP %d responses on live keys",
    (httpStatus) => {
      expect(
        classifyApiCallBillability({
          mode: "live",
          scope: "tax-expert:assess",
          httpStatus,
          responseBody: { error: "failed" },
        }),
      ).toEqual({
        billable: false,
        reason: "non_2xx_response",
        unitPricePence: 0,
      });
    },
  );

  it("never bills TaxSorted's own overdue-source stop (source_review_required)", () => {
    expect(
      classifyApiCallBillability({
        mode: "live",
        scope: "tax-expert:assess",
        httpStatus: 200,
        responseBody: {
          status: "needs_professional_review",
          answer: {
            decision: "source_review_required",
            reasonCodes: ["SOURCE_REVIEW_OVERDUE"],
          },
        },
      }),
    ).toEqual({
      billable: false,
      reason: "source_review_required",
      unitPricePence: 0,
    });
  });

  it("bills completed 200 evaluations on live keys, including explicit needs_review stops, at exact integer-pence rates", () => {
    expect(
      classifyApiCallBillability({
        mode: "live",
        scope: "sdlt:calculate",
        httpStatus: 200,
        responseBody: { status: "needs_review", calculation: null },
      }),
    ).toEqual({
      billable: true,
      reason: "completed_evaluation",
      unitPricePence: 4,
    });

    expect(
      classifyApiCallBillability({
        mode: "live",
        scope: "vat:validate",
        httpStatus: 200,
        responseBody: { status: "valid" },
      }),
    ).toEqual({
      billable: true,
      reason: "completed_evaluation",
      unitPricePence: 2,
    });

    expect(
      classifyApiCallBillability({
        mode: "live",
        scope: "personal-tax:assess",
        httpStatus: 200,
        responseBody: { schema: "taxsorted.uk.personal-thresholds/1" },
      }),
    ).toEqual({
      billable: true,
      reason: "completed_evaluation",
      unitPricePence: 3,
    });
  });
});

describe("G3-A Wall #6: clean quota stop, 0p hard stop, and spend caps", () => {
  const baseSnapshot: WorkspaceBillingSnapshot = {
    workspaceId: WORKSPACE_ID,
    planCode: "sandbox",
    billingStatus: "free",
    monthlyLiveQuota: 250,
    creditBalancePence: 0,
    hardSpendCapPence: null,
    monthlyBillableCalls: 250,
    monthlyBilledPence: 0,
  };

  it("stops cleanly with 429 quota_exceeded when monthly included quota is exhausted and no prepaid credits exist", () => {
    const decision = evaluateWorkspaceAllowance({
      mode: "live",
      scope: "sdlt:calculate",
      snapshot: baseSnapshot,
    });
    expect(decision).toMatchObject({
      allowed: false,
      httpStatus: 429,
      error: "quota_exceeded",
      quotaRemaining: 0,
    });
  });

  it("hard-stops PAYG workspaces at 0p (402 credit_exhausted) when credit balance is below unit price", () => {
    const decision = evaluateWorkspaceAllowance({
      mode: "live",
      scope: "sdlt:calculate",
      snapshot: { ...baseSnapshot, planCode: "payg", creditBalancePence: 3 },
    });
    expect(decision).toMatchObject({
      allowed: false,
      httpStatus: 402,
      error: "credit_exhausted",
      creditBalancePence: 3,
    });
  });

  it("enforces explicit workspace hard_spend_cap_pence before debiting credits", () => {
    const decision = evaluateWorkspaceAllowance({
      mode: "live",
      scope: "tax-expert:assess",
      snapshot: {
        ...baseSnapshot,
        planCode: "payg",
        creditBalancePence: 5_000,
        hardSpendCapPence: 100,
        monthlyBilledPence: 98,
      },
    });
    expect(decision).toMatchObject({
      allowed: false,
      httpStatus: 429,
      error: "spend_cap_reached",
    });
  });

  it("allows prepaid credit calls when balance and spend cap permit", () => {
    const decision = evaluateWorkspaceAllowance({
      mode: "live",
      scope: "sdlt:calculate",
      snapshot: {
        ...baseSnapshot,
        planCode: "payg",
        creditBalancePence: 500,
        hardSpendCapPence: 1_000,
        monthlyBilledPence: 20,
      },
    });
    expect(decision).toMatchObject({
      allowed: true,
      funding: "prepaid_credit",
      creditBalancePence: 500,
    });
  });

  it("enforces metering middleware in enforce mode and does not charge source_review_required responses", async () => {
    const { sql, queries } = makeFakeBillingSql([
      [
        {
          plan_code: "payg",
          billing_status: "active",
          monthly_live_quota: 0,
          credit_balance_pence: "500",
          hard_spend_cap_pence: null,
          monthly_billable_calls: "0",
          monthly_billed_pence: "0",
        },
      ],
      [], // api_usage_monthly upsert only (no credit debit!)
    ]);

    const app = new Hono();
    app.use("*", requestId);
    app.use("*", async (c, next) => {
      c.set("apiWorkspaceId", WORKSPACE_ID);
      c.set("apiKeyMode", "live");
      await next();
    });
    app.use(
      "*",
      meterWorkspaceComputeCall({
        scope: "tax-expert:assess",
        mode: "enforce",
        database: sql,
        now: () => new Date("2026-12-08T16:00:00Z"),
      }),
    );
    app.post("/assess", (c) =>
      c.json(
        {
          status: "needs_professional_review",
          answer: {
            decision: "source_review_required",
            reasonCodes: ["SOURCE_REVIEW_OVERDUE"],
          },
        },
        200,
      ),
    );

    const response = await app.request("/assess", { method: "POST" });
    expect(response.status).toBe(200);
    expect(response.headers.get("x-taxsorted-billable")).toBe("false");
    expect(response.headers.get("x-taxsorted-billability-reason")).toBe(
      "source_review_required",
    );
    expect(
      queries.some((q) => q.text.includes("update api_workspaces")),
    ).toBe(false);
    expect(
      queries.some((q) => q.text.includes("insert into api_usage_monthly")),
    ).toBe(true);
  });

  it("idempotently skips duplicate credit debits for the same requestId", async () => {
    const { sql, queries } = makeFakeBillingSql([
      [{ balance_after_pence: "496" }], // existing ledger entry found
    ]);

    const settled = await settleWorkspaceApiCall(sql, {
      workspaceId: WORKSPACE_ID,
      mode: "live",
      scope: "sdlt:calculate",
      requestId: "req-dup-1",
      periodYm: "2026-12",
      decision: {
        billable: true,
        reason: "completed_evaluation",
        unitPricePence: 4,
      },
      chargeCredits: true,
    });

    expect(settled).toEqual({
      billable: true,
      reason: "completed_evaluation",
      debitedPence: 0,
      creditBalanceAfterPence: 496,
    });
    expect(queries).toHaveLength(1);
  });
});

describe("Stripe webhook signature verification, environment pinning, and idempotency", () => {
  const nowSeconds = 1_796_745_600;

  it("verifies valid raw-body HMAC-SHA256 signatures and rejects tampering or stale timestamps", () => {
    const rawBody = JSON.stringify({ id: "evt_1", type: "checkout.session.completed" });
    const validHeader = signStripeBody(rawBody, nowSeconds - 10);

    expect(
      verifyStripeWebhookSignature({
        rawBody,
        signatureHeader: validHeader,
        webhookSecret: WEBHOOK_SECRET,
        nowSeconds,
      }),
    ).toEqual({ valid: true, timestampSeconds: nowSeconds - 10 });

    expect(
      verifyStripeWebhookSignature({
        rawBody: `${rawBody} `,
        signatureHeader: validHeader,
        webhookSecret: WEBHOOK_SECRET,
        nowSeconds,
      }),
    ).toMatchObject({ valid: false, reason: "signature_mismatch" });

    expect(
      verifyStripeWebhookSignature({
        rawBody,
        signatureHeader: signStripeBody(rawBody, nowSeconds - 301),
        webhookSecret: WEBHOOK_SECRET,
        nowSeconds,
      }),
    ).toMatchObject({ valid: false, reason: "timestamp_out_of_tolerance" });
  });

  it("fails closed with 503 when checkout intake is closed", async () => {
    const { sql, queries } = makeFakeBillingSql([]);
    const app = new Hono();
    app.use("*", requestId);
    app.route(
      "/v1/webhooks/stripe",
      createStripeWebhookRoutes({
        checkoutIntake: "closed",
        environment: "test",
        webhookSecret: "",
        database: sql,
      }),
    );

    const response = await app.request("/v1/webhooks/stripe", {
      method: "POST",
      body: "{}",
    });
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({
      error: "billing_checkout_closed",
    });
    expect(queries).toHaveLength(0);
  });

  it("rejects livemode mismatch and idempotently credits prepaid GBP top-ups", async () => {
    const { sql: mismatchSql } = makeFakeBillingSql([]);
    const mismatch = await processStripeWebhookEvent(
      mismatchSql,
      {
        id: "evt_live_in_test",
        type: "checkout.session.completed",
        livemode: true,
        data: { object: {} },
      },
      "test",
    );
    expect(mismatch.status).toBe("environment_mismatch");

    const { sql, queries } = makeFakeBillingSql([
      [{ event_id: "evt_topup_1" }], // stripe_webhook_events insert
      [{ credit_balance_pence: "2500" }], // api_workspaces credit update
      [], // api_credit_ledger insert
      [], // api_key_audit_events insert
    ]);

    const app = new Hono();
    app.use("*", requestId);
    app.route(
      "/v1/webhooks/stripe",
      createStripeWebhookRoutes({
        checkoutIntake: "test",
        environment: "test",
        webhookSecret: WEBHOOK_SECRET,
        database: sql,
        nowSeconds: () => nowSeconds,
      }),
    );

    const payload = JSON.stringify({
      id: "evt_topup_1",
      type: "checkout.session.completed",
      livemode: false,
      data: {
        object: {
          customer: "cus_test_123",
          customer_details: { email: "billing@firm.example" },
          metadata: {
            taxsorted_workspace_id: WORKSPACE_ID,
            taxsorted_credit_pence: "2500",
          },
        },
      },
    });

    const response = await app.request("/v1/webhooks/stripe", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Stripe-Signature": signStripeBody(payload, nowSeconds),
      },
      body: payload,
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      received: true,
      status: "processed",
      eventId: "evt_topup_1",
    });
    expect(queries.map((q) => q.text.slice(0, 32))).toEqual([
      "insert into stripe_webhook_event",
      "update api_workspaces set credit",
      "insert into api_credit_ledger ( ",
      "insert into api_key_audit_events",
    ]);
  });

  it("audits workspace hard spend cap updates via updateWorkspaceSpendCap", async () => {
    const queries: RecordedQuery[] = [];
    const responses = [
      [
        {
          workspace_id: WORKSPACE_ID,
          workspace_name: "North & Co",
          workspace_status: "active",
        },
      ],
      [],
    ];
    const database: LifecycleSql = {
      async begin<T>(operation: (tx: LifecycleTransaction) => Promise<T>) {
        const tx = (<Row extends object>(
          strings: TemplateStringsArray,
          ...values: unknown[]
        ) => {
          queries.push({
            text: strings.join("?").replace(/\s+/gu, " ").trim(),
            values,
          });
          return Promise.resolve(
            ((responses.shift() ?? []) as unknown) as readonly Row[],
          );
        }) as LifecycleTransaction;
        return await operation(tx);
      },
    };

    const result = await updateWorkspaceSpendCap(database, {
      workspaceId: WORKSPACE_ID,
      hardSpendCapPence: 5_000,
      audit: { actorType: "operator", actorRef: "yu" },
    });
    expect(result).toEqual({
      workspaceId: WORKSPACE_ID,
      hardSpendCapPence: 5_000,
    });
    expect(queries[1]?.text).toContain("insert into api_key_audit_events");
    expect(queries[1]?.values).toContain("spend_cap_updated");
  });
});
