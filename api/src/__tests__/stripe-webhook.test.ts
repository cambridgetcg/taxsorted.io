import { beforeEach, describe, expect, it, vi } from "vitest";

const sqlMock = vi.hoisted(() => {
  const fn = vi.fn();
  (fn as unknown as { begin: ReturnType<typeof vi.fn> }).begin = vi.fn(
    async (cb: (tx: typeof fn) => Promise<unknown>) => cb(fn),
  );
  return fn as ReturnType<typeof vi.fn> & { begin: ReturnType<typeof vi.fn> };
});
vi.mock("../db.js", () => ({ sql: sqlMock }));

import { Hono } from "hono";
import { createStripeWebhookRoutes } from "../routes/stripe-webhook.js";
import {
  signStripeTestPayload,
  verifyStripeWebhookSignature,
  type StripeConfig,
} from "../stripe.js";

const WORKSPACE_ID = "11111111-1111-4111-8111-111111111111";
const SECRET = "whsec_test_signing_secret_12345";
const NOW_SEC = 1_796_740_000;

const enabledStripe: StripeConfig = {
  enabled: true,
  secretKey: "sk_test_123",
  webhookSecret: SECRET,
  prices: {
    credits1000: "",
    credits2500: "",
    credits10000: "",
    builderMonthly: "price_builder_mo",
    builderAnnual: "price_builder_yr",
    scaleMonthly: "price_scale_mo",
    scaleAnnual: "price_scale_yr",
  },
};

function mountWebhook(stripe: StripeConfig = enabledStripe) {
  const app = new Hono();
  app.route(
    "/v1/webhooks/stripe",
    createStripeWebhookRoutes({ stripe, nowSeconds: () => NOW_SEC }),
  );
  return app;
}

beforeEach(() => {
  sqlMock.mockReset();
  sqlMock.begin.mockClear();
});

describe("Stripe HMAC signature verification", () => {
  it("accepts a valid signature and multi-v1 key rotation headers", () => {
    const payload = JSON.stringify({ id: "evt_1", type: "ping" });
    const sig = signStripeTestPayload(payload, SECRET, NOW_SEC);
    expect(verifyStripeWebhookSignature(payload, sig, SECRET, NOW_SEC)).toEqual({
      ok: true,
      timestamp: NOW_SEC,
    });

    const rotatedHeader = `${sig},v1=0000000000000000000000000000000000000000000000000000000000000000`;
    expect(verifyStripeWebhookSignature(payload, rotatedHeader, SECRET, NOW_SEC)).toEqual({
      ok: true,
      timestamp: NOW_SEC,
    });
  });

  it("rejects missing header, expired timestamps and tampered payloads", () => {
    const payload = JSON.stringify({ id: "evt_1", type: "ping" });
    expect(verifyStripeWebhookSignature(payload, undefined, SECRET, NOW_SEC)).toEqual({
      ok: false,
      reason: "missing_header",
    });

    const staleSig = signStripeTestPayload(payload, SECRET, NOW_SEC - 301);
    expect(verifyStripeWebhookSignature(payload, staleSig, SECRET, NOW_SEC)).toEqual({
      ok: false,
      reason: "timestamp_out_of_range",
    });

    const validSig = signStripeTestPayload(payload, SECRET, NOW_SEC);
    expect(
      verifyStripeWebhookSignature(`${payload} `, validSig, SECRET, NOW_SEC),
    ).toEqual({ ok: false, reason: "signature_mismatch" });
  });
});

describe("POST /v1/webhooks/stripe", () => {
  it("fails closed with 503 when Stripe billing is disabled", async () => {
    const app = mountWebhook({ ...enabledStripe, enabled: false });
    const res = await app.request("/v1/webhooks/stripe", {
      method: "POST",
      body: "{}",
    });
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ error: "billing_not_configured" });
  });

  it("rejects invalid webhook signatures with 400 before touching Postgres", async () => {
    const app = mountWebhook();
    const res = await app.request("/v1/webhooks/stripe", {
      method: "POST",
      headers: { "Stripe-Signature": "t=1796740000,v1=deadbeef" },
      body: JSON.stringify({ id: "evt_bad", type: "checkout.session.completed" }),
    });
    expect(res.status).toBe(400);
    expect(sqlMock).not.toHaveBeenCalled();
  });

  it("credits workspace atomically on checkout.session.completed and ignores duplicate event retries", async () => {
    const payload = JSON.stringify({
      id: "evt_topup_1",
      type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_test_topup_1",
          mode: "payment",
          payment_status: "paid",
          customer: "cus_123",
          amount_total: 2_500,
          metadata: {
            workspace_id: WORKSPACE_ID,
            kind: "credit_topup",
            credit_pence: "2500",
          },
        },
      },
    });
    const sig = signStripeTestPayload(payload, SECRET, NOW_SEC);

    // First delivery: insert event, update workspace, insert credit ledger, insert audit event
    sqlMock
      .mockResolvedValueOnce([{ stripe_event_id: "evt_topup_1" }])
      .mockResolvedValueOnce([{ credit_balance_pence: 2_500, plan: "payg" }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const app = mountWebhook();
    const first = await app.request("/v1/webhooks/stripe", {
      method: "POST",
      headers: { "Stripe-Signature": sig },
      body: payload,
    });
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ received: true, duplicate: false, handled: true });

    // Second delivery (duplicate retry): insert into stripe_webhook_events returns []
    sqlMock.mockResolvedValueOnce([]);
    const duplicate = await app.request("/v1/webhooks/stripe", {
      method: "POST",
      headers: { "Stripe-Signature": sig },
      body: payload,
    });
    expect(duplicate.status).toBe(200);
    expect(await duplicate.json()).toEqual({ received: true, duplicate: true, handled: false });
    expect(sqlMock).toHaveBeenCalledTimes(5);
  });

  it("activates Builder subscription on customer.subscription.updated and preserves unused credits on deletion", async () => {
    const subUpdated = JSON.stringify({
      id: "evt_sub_up_1",
      type: "customer.subscription.updated",
      data: {
        object: {
          id: "sub_123",
          customer: "cus_123",
          status: "active",
          current_period_start: NOW_SEC,
          current_period_end: NOW_SEC + 2_592_000,
          metadata: { workspace_id: WORKSPACE_ID, plan_id: "builder" },
          items: { data: [{ price: { id: "price_builder_mo" } }] },
        },
      },
    });
    sqlMock
      .mockResolvedValueOnce([{ event_id: "evt_sub_up_1" }])
      .mockResolvedValueOnce([]);

    const app = mountWebhook();
    const resUp = await app.request("/v1/webhooks/stripe", {
      method: "POST",
      headers: { "Stripe-Signature": signStripeTestPayload(subUpdated, SECRET, NOW_SEC) },
      body: subUpdated,
    });
    expect(resUp.status).toBe(200);
    expect(sqlMock.mock.calls[1]?.slice(1)).toContain("builder");

    const subDeleted = JSON.stringify({
      id: "evt_sub_del_1",
      type: "customer.subscription.deleted",
      data: {
        object: {
          id: "sub_123",
          customer: "cus_123",
          status: "canceled",
          metadata: { workspace_id: WORKSPACE_ID },
        },
      },
    });
    sqlMock
      .mockResolvedValueOnce([{ event_id: "evt_sub_del_1" }])
      .mockResolvedValueOnce([]);

    const resDel = await app.request("/v1/webhooks/stripe", {
      method: "POST",
      headers: { "Stripe-Signature": signStripeTestPayload(subDeleted, SECRET, NOW_SEC) },
      body: subDeleted,
    });
    expect(resDel.status).toBe(200);
    const delSql = (sqlMock.mock.calls[3]?.[0] as readonly string[]).join("?");
    expect(delSql).toContain("when credit_balance_pence > 0 then 'payg' else 'sandbox'");
  });

  it("marks subscription past_due on invoice.payment_failed", async () => {
    const failed = JSON.stringify({
      id: "evt_inv_fail_1",
      type: "invoice.payment_failed",
      data: {
        object: {
          id: "in_123",
          customer: "cus_123",
          subscription: "sub_123",
        },
      },
    });
    sqlMock
      .mockResolvedValueOnce([{ id: WORKSPACE_ID }]) // lookup workspace by stripe_customer_id
      .mockResolvedValueOnce([{ stripe_event_id: "evt_inv_fail_1" }]) // record webhook event
      .mockResolvedValueOnce([]); // update subscription_status = 'past_due'

    const app = mountWebhook();
    const res = await app.request("/v1/webhooks/stripe", {
      method: "POST",
      headers: { "Stripe-Signature": signStripeTestPayload(failed, SECRET, NOW_SEC) },
      body: failed,
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: true, duplicate: false, handled: true });
    const updateSql = (sqlMock.mock.calls[2]?.[0] as readonly string[]).join("?");
    expect(updateSql).toContain("subscription_status = 'past_due'");
  });
});
