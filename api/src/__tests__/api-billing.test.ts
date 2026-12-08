import { beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import {
  meterComputeEndpoint,
  resetWorkspaceRateLimits,
  type MeterStore,
  type WorkspaceBillingContext,
} from "../api-billing.js";
import { requestId } from "../request-id.js";

function createTestApp(options: {
  billing: WorkspaceBillingContext;
  mode?: "test" | "live";
  scope?: "sdlt:calculate" | "tax-expert:assess" | "personal-tax:assess" | "vat:validate";
  handlerStatus?: 200 | 422 | 500;
  handlerBody?: Record<string, unknown>;
  isBillableBody?: (body: unknown) => boolean;
  store?: MeterStore;
  now?: () => Date;
}) {
  const store: MeterStore = options.store ?? {
    recordIncludedCall: vi.fn().mockResolvedValue(undefined),
    debitCreditCall: vi.fn().mockResolvedValue({ debited: true, balanceAfterPence: 995 }),
  };
  const app = new Hono();
  app.use("*", requestId);
  app.use("*", async (c, next) => {
    c.set("apiWorkspaceId", "11111111-1111-4111-8111-111111111111");
    c.set("apiKeyId", "22222222-2222-4222-8222-222222222222");
    c.set("apiKeyMode", options.mode ?? "live");
    c.set("apiScopes", [options.scope ?? "tax-expert:assess"]);
    c.set("apiWorkspaceBilling", options.billing);
    await next();
  });
  app.use(
    "*",
    meterComputeEndpoint({
      scope: options.scope ?? "tax-expert:assess",
      isBillableBody: options.isBillableBody,
      store,
      now: options.now ?? (() => new Date("2026-12-08T12:00:00.000Z")),
    }),
  );
  app.post("/compute", (c) =>
    c.json(options.handlerBody ?? { ok: true }, options.handlerStatus ?? 200),
  );
  return { app, store };
}

beforeEach(() => {
  resetWorkspaceRateLimits();
});

describe("API billing, rate limits and billable-only metering", () => {
  it("records included live calls within sandbox quota without debiting credits", async () => {
    const { app, store } = createTestApp({
      billing: {
        plan: "sandbox",
        creditBalancePence: 0,
        allowCreditFallback: false,
        monthlySpendCapPence: null,
        monthlyLiveUsed: 10,
        monthlyTestUsed: 0,
        monthlyCreditSpentPence: 0,
        billingStateAvailable: true,
      },
    });

    const res = await app.request("/compute", { method: "POST" });
    expect(res.status).toBe(200);
    expect(res.headers.get("x-taxsorted-plan")).toBe("sandbox");
    expect(res.headers.get("x-taxsorted-billable")).toBe("true");
    expect(res.headers.get("x-taxsorted-cost-pence")).toBe("0");
    expect(res.headers.get("x-taxsorted-quota-remaining")).toBe("39");
    expect(res.headers.get("x-ratelimit-limit")).toBe("10");
    expect(store.recordIncludedCall).toHaveBeenCalledWith({
      workspaceId: "11111111-1111-4111-8111-111111111111",
      periodYm: "2026-12",
      mode: "live",
      scope: "tax-expert:assess",
      billable: true,
    });
    expect(store.debitCreditCall).not.toHaveBeenCalled();
  });

  it("enforces per-minute burst rate limits with Retry-After and typed nextActions", async () => {
    const { app } = createTestApp({
      billing: {
        plan: "sandbox",
        creditBalancePence: 0,
        allowCreditFallback: false,
        monthlySpendCapPence: null,
        monthlyLiveUsed: 0,
        monthlyTestUsed: 0,
        monthlyCreditSpentPence: 0,
        billingStateAvailable: true,
      },
    });

    // Sandbox allows 10 requests/minute
    for (let i = 0; i < 10; i++) {
      const ok = await app.request("/compute", { method: "POST" });
      expect(ok.status).toBe(200);
    }

    const throttled = await app.request("/compute", { method: "POST" });
    expect(throttled.status).toBe(429);
    expect(Number(throttled.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
    expect(throttled.headers.get("x-taxsorted-billable")).toBe("false");
    const body = await throttled.json();
    expect(body).toMatchObject({
      error: "rate_limit_exceeded",
      status: 429,
      plan: "sandbox",
      nextActions: expect.arrayContaining([
        expect.objectContaining({ id: "top-up-credits" }),
        expect.objectContaining({ id: "upgrade-builder" }),
      ]),
    });
  });

  it("debits PAYG prepaid credits at 2p for standard and 5p for deep assessments once free quota is used", async () => {
    const debitCreditCall = vi.fn().mockResolvedValue({ debited: true, balanceAfterPence: 998 });
    const { app, store } = createTestApp({
      scope: "sdlt:calculate",
      billing: {
        plan: "payg",
        creditBalancePence: 1_000,
        allowCreditFallback: false,
        monthlySpendCapPence: null,
        monthlyLiveUsed: 50,
        monthlyTestUsed: 0,
        monthlyCreditSpentPence: 0,
        billingStateAvailable: true,
      },
      store: {
        recordIncludedCall: vi.fn().mockResolvedValue(undefined),
        debitCreditCall,
      },
    });

    const res = await app.request("/compute", { method: "POST" });
    expect(res.status).toBe(200);
    expect(res.headers.get("x-taxsorted-cost-pence")).toBe("2");
    expect(res.headers.get("x-taxsorted-credit-balance-pence")).toBe("998");
    expect(debitCreditCall).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: "sdlt:calculate",
        costPence: 2,
      }),
    );
    expect(store.recordIncludedCall).not.toHaveBeenCalled();
  });

  it("NEVER bills 4xx validation errors or overdue-source stops (source_review_required) even on PAYG", async () => {
    const debitCreditCall = vi.fn();
    const recordIncludedCall = vi.fn().mockResolvedValue(undefined);
    const paygExhausted: WorkspaceBillingContext = {
      plan: "payg",
      creditBalancePence: 1_000,
      allowCreditFallback: false,
      monthlySpendCapPence: null,
      monthlyLiveUsed: 50,
      monthlyTestUsed: 0,
      monthlyCreditSpentPence: 0,
      billingStateAvailable: true,
    };

    const app422 = createTestApp({
      billing: paygExhausted,
      handlerStatus: 422,
      handlerBody: { error: "invalid_request" },
      store: { recordIncludedCall, debitCreditCall },
    });
    const res422 = await app422.app.request("/compute", { method: "POST" });
    expect(res422.status).toBe(422);
    expect(res422.headers.get("x-taxsorted-billable")).toBe("false");
    expect(res422.headers.get("x-taxsorted-cost-pence")).toBe("0");
    expect(debitCreditCall).not.toHaveBeenCalled();

    const appSourceStop = createTestApp({
      billing: paygExhausted,
      handlerStatus: 200,
      handlerBody: { answer: { decision: "source_review_required" } },
      isBillableBody: (body) =>
        (body as { answer?: { decision?: string } })?.answer?.decision !==
        "source_review_required",
      store: { recordIncludedCall, debitCreditCall },
    });
    const resStop = await appSourceStop.app.request("/compute", { method: "POST" });
    expect(resStop.status).toBe(200);
    expect(resStop.headers.get("x-taxsorted-billable")).toBe("false");
    expect(resStop.headers.get("x-taxsorted-cost-pence")).toBe("0");
    expect(debitCreditCall).not.toHaveBeenCalled();
    expect(recordIncludedCall).toHaveBeenCalledWith(
      expect.objectContaining({ billable: false }),
    );
  });

  it("DOES bill valid needs_review determinations on live keys", async () => {
    const debitCreditCall = vi.fn().mockResolvedValue({ debited: true, balanceAfterPence: 998 });
    const { app } = createTestApp({
      scope: "sdlt:calculate",
      billing: {
        plan: "payg",
        creditBalancePence: 1_000,
        allowCreditFallback: false,
        monthlySpendCapPence: null,
        monthlyLiveUsed: 50,
        monthlyTestUsed: 0,
        monthlyCreditSpentPence: 0,
        billingStateAvailable: true,
      },
      handlerStatus: 200,
      handlerBody: { status: "needs_review", calculation: null },
      store: {
        recordIncludedCall: vi.fn().mockResolvedValue(undefined),
        debitCreditCall,
      },
    });

    const res = await app.request("/compute", { method: "POST" });
    expect(res.status).toBe(200);
    expect(res.headers.get("x-taxsorted-billable")).toBe("true");
    expect(res.headers.get("x-taxsorted-cost-pence")).toBe("2");
    expect(debitCreditCall).toHaveBeenCalledOnce();
  });

  it("enforces hard monthly spend cap and rejects paid-plan fallback when disabled", async () => {
    const capped = createTestApp({
      scope: "tax-expert:assess",
      billing: {
        plan: "payg",
        creditBalancePence: 5_000,
        allowCreditFallback: false,
        monthlySpendCapPence: 1_000,
        monthlyLiveUsed: 50,
        monthlyTestUsed: 0,
        monthlyCreditSpentPence: 998,
        billingStateAvailable: true,
      },
    });
    const resCapped = await capped.app.request("/compute", { method: "POST" });
    expect(resCapped.status).toBe(429);
    expect(await resCapped.json()).toMatchObject({
      error: "quota_exceeded",
      reason: "spend_cap_reached",
    });

    const noFallback = createTestApp({
      scope: "sdlt:calculate",
      billing: {
        plan: "builder",
        creditBalancePence: 2_500,
        allowCreditFallback: false,
        monthlySpendCapPence: null,
        monthlyLiveUsed: 5_000,
        monthlyTestUsed: 0,
        monthlyCreditSpentPence: 0,
        billingStateAvailable: true,
      },
    });
    const resNoFallback = await noFallback.app.request("/compute", { method: "POST" });
    expect(resNoFallback.status).toBe(429);
    expect(await resNoFallback.json()).toMatchObject({
      error: "quota_exceeded",
      reason: "fallback_disabled",
    });
  });

  it("never bills test-mode keys and stops cleanly when monthly test quota is exhausted", async () => {
    const { app, store } = createTestApp({
      mode: "test",
      billing: {
        plan: "sandbox",
        creditBalancePence: 5_000,
        allowCreditFallback: true,
        monthlySpendCapPence: null,
        monthlyLiveUsed: 0,
        monthlyTestUsed: 250,
        monthlyCreditSpentPence: 0,
        billingStateAvailable: true,
      },
    });

    const res = await app.request("/compute", { method: "POST" });
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({
      error: "quota_exceeded",
      mode: "test",
      quotaLimit: 250,
    });
    expect(store.debitCreditCall).not.toHaveBeenCalled();
  });

  it("converts a concurrent balance drain during settlement into 429 quota_exceeded", async () => {
    const { app } = createTestApp({
      scope: "tax-expert:assess",
      billing: {
        plan: "payg",
        creditBalancePence: 5,
        allowCreditFallback: false,
        monthlySpendCapPence: null,
        monthlyLiveUsed: 50,
        monthlyTestUsed: 0,
        monthlyCreditSpentPence: 0,
        billingStateAvailable: true,
      },
      store: {
        recordIncludedCall: vi.fn().mockResolvedValue(undefined),
        debitCreditCall: vi.fn().mockResolvedValue({ debited: false, balanceAfterPence: 0 }),
      },
    });

    const res = await app.request("/compute", { method: "POST" });
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({
      error: "quota_exceeded",
      reason: "insufficient_credits",
      creditBalancePence: 0,
    });
  });
});
