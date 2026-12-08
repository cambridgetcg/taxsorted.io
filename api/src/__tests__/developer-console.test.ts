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
import { hashApiKey } from "../api-key.js";
import { requestId } from "../request-id.js";
import { createDeveloperConsoleRoutes } from "../routes/developer-console.js";
import type { StripeConfig } from "../stripe.js";

const WORKSPACE_ID = "11111111-1111-4111-8111-111111111111";
const KEY_ID = "22222222-2222-4222-8222-222222222222";
const NEW_KEY_ID = "33333333-3333-4333-8333-333333333333";
const USER_ID = "44444444-4444-4444-8444-444444444444";

const disabledStripe: StripeConfig = {
  enabled: false,
  secretKey: "",
  webhookSecret: "",
  prices: {
    credits1000: "",
    credits2500: "",
    credits10000: "",
    builderMonthly: "",
    builderAnnual: "",
    scaleMonthly: "",
    scaleAnnual: "",
  },
};

const enabledStripe: StripeConfig = {
  enabled: true,
  secretKey: "sk_test_mock_secret",
  webhookSecret: "whsec_mock_secret",
  prices: {
    credits1000: "price_credits_1000",
    credits2500: "price_credits_2500",
    credits10000: "price_credits_10000",
    builderMonthly: "price_builder_mo",
    builderAnnual: "price_builder_yr",
    scaleMonthly: "price_scale_mo",
    scaleAnnual: "price_scale_yr",
  },
};

function mountConsole(options: {
  userId?: string | null;
  accountId?: string | null;
  selfServiceKeysEnabled?: boolean;
  stripe?: StripeConfig;
  fetchImpl?: typeof fetch;
} = {}) {
  const app = new Hono();
  app.use("*", requestId);
  app.use("*", async (c, next) => {
    if (options.userId !== undefined) {
      c.set("userId", options.userId ?? undefined);
    } else {
      c.set("userId", USER_ID);
    }
    if (options.accountId !== undefined) {
      c.set("accountId", options.accountId ?? undefined);
    }
    await next();
  });
  app.route(
    "/v1/developer",
    createDeveloperConsoleRoutes({
      selfServiceKeysEnabled: options.selfServiceKeysEnabled ?? true,
      appOrigin: "https://taxsorted.io",
      stripe: options.stripe ?? disabledStripe,
      fetchImpl: options.fetchImpl,
      now: () => new Date("2026-12-08T12:00:00.000Z"),
    }),
  );
  return app;
}

beforeEach(() => {
  sqlMock.mockReset();
  sqlMock.begin.mockClear();
});

describe("Developer Console routes (/v1/developer/*)", () => {
  it("rejects anonymous sessions with 401 and recovery-code sessions with 403", async () => {
    const anonApp = mountConsole({ userId: null, accountId: null });
    const anonRes = await anonApp.request("/v1/developer/workspaces");
    expect(anonRes.status).toBe(401);
    expect(await anonRes.json()).toMatchObject({ error: "passkey_required" });

    const recoveryApp = mountConsole({ userId: null, accountId: USER_ID });
    const recoveryRes = await recoveryApp.request("/v1/developer/workspaces");
    expect(recoveryRes.status).toBe(403);
    expect(await recoveryRes.json()).toMatchObject({
      error: "recovery_session_insufficient",
    });
    expect(sqlMock).not.toHaveBeenCalled();
  });

  it("creates a sandbox workspace, mints test+live keys and stores only SHA-256 hashes", async () => {
    const now = new Date("2026-12-08T12:00:00.000Z");
    sqlMock
      .mockResolvedValueOnce([{ id: WORKSPACE_ID, name: "Acme Agent", billing_email: "dev@acme.test", created_at: now }]) // insert api_workspaces
      .mockResolvedValueOnce([]) // insert api_workspace_members
      .mockResolvedValueOnce([{ id: KEY_ID, name: "Default test key", mode: "test", key_prefix: "ts_test_12345678", scopes: ["personal-tax:assess", "sdlt:calculate", "tax-expert:assess", "vat:validate"], expires_at: now, created_at: now }]) // insert test key
      .mockResolvedValueOnce([{ id: NEW_KEY_ID, name: "Default live key", mode: "live", key_prefix: "ts_live_12345678", scopes: ["personal-tax:assess", "sdlt:calculate", "tax-expert:assess", "vat:validate"], expires_at: now, created_at: now }]) // insert live key
      .mockResolvedValueOnce([]) // audit workspace_created
      .mockResolvedValueOnce([]) // audit test key_issued
      .mockResolvedValueOnce([]); // audit live key_issued

    const app = mountConsole();
    const res = await app.request("/v1/developer/workspaces", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Acme Agent", billingEmail: "dev@acme.test" }),
    });

    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(body.workspace).toMatchObject({
      id: WORKSPACE_ID,
      name: "Acme Agent",
      plan: "sandbox",
      billingEmail: "dev@acme.test",
    });
    expect(body.issuedKeys).toHaveLength(2);
    const [testKey, liveKey] = body.issuedKeys;
    expect(testKey.plaintextKey).toMatch(/^ts_test_[A-Za-z0-9_-]{43}$/);
    expect(liveKey.plaintextKey).toMatch(/^ts_live_[A-Za-z0-9_-]{43}$/);

    // Ensure raw plaintext secrets were NEVER passed to SQL queries — only their SHA-256 digests.
    const allSqlArgs = sqlMock.mock.calls.flatMap((call) => call.slice(1));
    expect(allSqlArgs).toContain(hashApiKey(testKey.plaintextKey));
    expect(allSqlArgs).toContain(hashApiKey(liveKey.plaintextKey));
    expect(allSqlArgs).not.toContain(testKey.plaintextKey);
    expect(allSqlArgs).not.toContain(liveKey.plaintextKey);
  });

  it("blocks self-service workspace creation when disabled by config", async () => {
    const app = mountConsole({ selfServiceKeysEnabled: false });
    const res = await app.request("/v1/developer/workspaces", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Closed" }),
    });
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ error: "self_service_disabled" });
  });

  it("enforces workspace ownership and supports scoped issue, overlap rotate and revoke", async () => {
    // Non-member workspace lookup returns empty -> 404
    sqlMock.mockResolvedValueOnce([]);
    const app = mountConsole();
    const missing = await app.request(`/v1/developer/workspaces/${WORKSPACE_ID}/keys`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Scoped",
        mode: "live",
        scopes: ["vat:validate"],
        expiresInDays: 90,
      }),
    });
    expect(missing.status).toBe(404);

    // Reject unknown scope with 400
    sqlMock.mockResolvedValueOnce([{ id: WORKSPACE_ID, name: "Mine", status: "active" }]);
    const badScope = await app.request(`/v1/developer/workspaces/${WORKSPACE_ID}/keys`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Bad",
        mode: "live",
        scopes: ["admin:root"],
      }),
    });
    expect(badScope.status).toBe(400);

    // Rotate active key creates overlapping replacement without revoking old key
    const now = new Date("2026-12-08T12:00:00.000Z");
    sqlMock
      .mockResolvedValueOnce([{ id: WORKSPACE_ID, name: "Mine", status: "active" }])
      .mockResolvedValueOnce([{ id: KEY_ID, name: "Prod", mode: "live", key_prefix: "ts_live_11111111", scopes: ["sdlt:calculate"], revoked_at: null }])
      .mockResolvedValueOnce([{ id: NEW_KEY_ID, name: "Prod (rotated)", mode: "live", key_prefix: "ts_live_22222222", scopes: ["sdlt:calculate"], expires_at: now, created_at: now }])
      .mockResolvedValueOnce([]);

    const rotated = await app.request(
      `/v1/developer/workspaces/${WORKSPACE_ID}/keys/${KEY_ID}/rotate`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) },
    );
    expect(rotated.status).toBe(201);
    const rotBody = await rotated.json();
    expect(rotBody.replacesKeyId).toBe(KEY_ID);
    expect(rotBody.key.plaintextKey).toMatch(/^ts_live_[A-Za-z0-9_-]{43}$/);

    // Revoke key sets revoked_at and records audit event
    sqlMock
      .mockResolvedValueOnce([{ id: WORKSPACE_ID, name: "Mine", status: "active" }])
      .mockResolvedValueOnce([{ id: KEY_ID, key_prefix: "ts_live_11111111", revoked_at: now }])
      .mockResolvedValueOnce([]);
    const revoked = await app.request(
      `/v1/developer/workspaces/${WORKSPACE_ID}/keys/${KEY_ID}`,
      { method: "DELETE" },
    );
    expect(revoked.status).toBe(200);
    expect(await revoked.json()).toMatchObject({
      revoked: true,
      keyId: KEY_ID,
      prefix: "ts_live_11111111",
    });
  });

  it("updates workspace billing email, credit fallback and spend cap", async () => {
    sqlMock
      .mockResolvedValueOnce([
        {
          id: WORKSPACE_ID,
          name: "Mine",
          status: "active",
          billing_email: null,
          allow_credit_fallback: false,
          monthly_spend_cap_pence: null,
        },
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const app = mountConsole();
    const res = await app.request(
      `/v1/developer/workspaces/${WORKSPACE_ID}/billing-settings`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          billingEmail: "finance@firm.co.uk",
          allowCreditFallback: true,
          monthlySpendCapPence: 5_000,
        }),
      },
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      workspaceId: WORKSPACE_ID,
      billingEmail: "finance@firm.co.uk",
      allowCreditFallback: true,
      monthlySpendCapPence: 5_000,
    });
  });

  it("fails closed on Stripe checkout and portal when billing is not configured (503)", async () => {
    sqlMock.mockResolvedValueOnce([{ id: WORKSPACE_ID, name: "Mine", status: "active" }]);
    const app = mountConsole({ stripe: disabledStripe });
    const co = await app.request(`/v1/developer/workspaces/${WORKSPACE_ID}/checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "credits", packId: "credits_1000" }),
    });
    expect(co.status).toBe(503);
    expect(await co.json()).toMatchObject({ error: "billing_not_configured" });

    sqlMock.mockResolvedValueOnce([{ id: WORKSPACE_ID, name: "Mine", status: "active", stripe_customer_id: "cus_123" }]);
    const portal = await app.request(`/v1/developer/workspaces/${WORKSPACE_ID}/billing-portal`, {
      method: "POST",
    });
    expect(portal.status).toBe(503);
    expect(await portal.json()).toMatchObject({ error: "billing_not_configured" });
  });

  it("creates Stripe customer, Checkout session and Billing Portal session when enabled", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "cus_new_123" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ id: "cs_test_123", url: "https://checkout.stripe.com/c/pay/cs_test_123" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ id: "bps_123", url: "https://billing.stripe.com/p/session/bps_123" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    sqlMock
      .mockResolvedValueOnce([{ id: WORKSPACE_ID, name: "Mine", status: "active", stripe_customer_id: null, billing_email: "dev@firm.co.uk" }])
      .mockResolvedValueOnce([]); // save stripe_customer_id

    const app = mountConsole({ stripe: enabledStripe, fetchImpl: fetchMock });
    const co = await app.request(`/v1/developer/workspaces/${WORKSPACE_ID}/checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "subscription", planId: "builder", interval: "month" }),
    });
    expect(co.status).toBe(200);
    expect(await co.json()).toEqual({
      sessionId: "cs_test_123",
      checkoutUrl: "https://checkout.stripe.com/c/pay/cs_test_123",
    });

    sqlMock.mockResolvedValueOnce([
      { id: WORKSPACE_ID, name: "Mine", status: "active", stripe_customer_id: "cus_new_123" },
    ]);
    const portal = await app.request(`/v1/developer/workspaces/${WORKSPACE_ID}/billing-portal`, {
      method: "POST",
    });
    expect(portal.status).toBe(200);
    expect(await portal.json()).toEqual({
      portalUrl: "https://billing.stripe.com/p/session/bps_123",
    });
  });
});
