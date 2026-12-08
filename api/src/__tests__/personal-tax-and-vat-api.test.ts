import { beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.hoisted(() => vi.fn());
vi.mock("../db.js", () => ({ sql: query }));

import { OpenAPIHono } from "@hono/zod-openapi";
import { apiCors, isPublicCivicPath } from "../cors.js";
import { registerDeveloperApi } from "../developer-api.js";
import { apiErrorHandler } from "../error-handler.js";
import {
  personalTaxThresholdRequestExample,
  vatValidationRequestExample,
} from "../professional-tools-examples.js";
import { requestId } from "../request-id.js";

const rawKey = `ts_live_${"k".repeat(43)}`;
const workspaceId = "11111111-1111-4111-8111-111111111111";
const keyId = "22222222-2222-4222-8222-222222222222";

function activeKeyRow(scopes: string[]) {
  return {
    id: keyId,
    workspace_id: workspaceId,
    key_prefix: rawKey.slice(0, 16),
    mode: "live",
    scopes,
    created_at: new Date("2026-12-01T00:00:00Z"),
    expires_at: new Date("2027-12-01T00:00:00Z"),
  };
}

function mount() {
  const app = new OpenAPIHono();
  let browserSessionCalls = 0;
  app.use("*", apiCors);
  app.use("*", requestId);
  registerDeveloperApi(app, "https://api.taxsorted.io");
  app.use("/v1/*", async (c) => {
    browserSessionCalls += 1;
    c.header("Set-Cookie", "ts_session=must-not-exist; HttpOnly");
    return c.json({ error: "browser_session_touched" }, 418);
  });
  app.onError(apiErrorHandler);
  return { app, browserSessionCalls: () => browserSessionCalls };
}

beforeEach(() => query.mockReset());

describe("Slice 1 commercial API endpoints (/v1/uk/personal-tax/thresholds, /v1/uk/vat/validations, /v1/api-plans)", () => {
  it("serves /v1/api-plans publicly with CORS *, ETag, £0 commons guarantee, and closed checkout status", async () => {
    expect(isPublicCivicPath("/v1/api-plans")).toBe(true);
    expect(isPublicCivicPath("/v1/webhooks/stripe")).toBe(false);
    expect(isPublicCivicPath("/v1/uk/personal-tax/thresholds")).toBe(false);
    expect(isPublicCivicPath("/v1/uk/vat/validations")).toBe(false);

    const { app, browserSessionCalls } = mount();
    const response = await app.request("/v1/api-plans", {
      headers: { Origin: "https://agent.example" },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(response.headers.get("x-schema-version")).toBe(
      "taxsorted.api-plans/1",
    );
    expect(response.headers.get("etag")).toMatch(/^"sha256-[0-9a-f]{64}"$/);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(browserSessionCalls()).toBe(0);
    expect(query).not.toHaveBeenCalled();

    const body = await response.json();
    expect(body).toMatchObject({
      schema: "taxsorted.api-plans/1",
      decisionId: "G3-A",
      operatingEntity: {
        name: "Mindicraft Limited",
        companyNumber: "13782045",
        currency: "GBP",
      },
      runtimeStatus: {
        checkoutIntake: "closed",
        publicSelfServiceCheckoutLive: false,
      },
      commonsGuarantee: {
        consumerWebPriceGbp: 0,
        desktopLocalAppPriceGbp: 0,
        publicOpenDataApiPriceGbp: 0,
      },
      paygPerCallPricePence: {
        "vat:validate": 2,
        "personal-tax:assess": 3,
        "sdlt:calculate": 4,
        "tax-expert:assess": 5,
      },
    });
    expect(body.plans.map((p: { code: string }) => p.code)).toEqual([
      "sandbox",
      "payg",
      "builder",
      "platform",
      "commercial_engine",
    ]);

    const notModified = await app.request("/v1/api-plans", {
      headers: { "If-None-Match": response.headers.get("etag")! },
    });
    expect(notModified.status).toBe(304);
  });

  it("computes quarter-pence UK 2026/27 personal-tax thresholds with personal-tax:assess scope", async () => {
    query.mockResolvedValue([activeKeyRow(["personal-tax:assess"])]);
    const { app, browserSessionCalls } = mount();

    const response = await app.request("/v1/uk/personal-tax/thresholds", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${rawKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(personalTaxThresholdRequestExample),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(browserSessionCalls()).toBe(0);

    const body = await response.json();
    expect(body).toMatchObject({
      schema: "taxsorted.uk.personal-thresholds/1",
      taxYear: "2026-27",
      adjustedNetIncome: {
        status: "determined",
        amountPence: 10_000_000,
        calculationPrecision: "quarter-pence",
      },
      personalAllowance: {
        status: "determined",
        amountPence: 1_257_000,
        lostPence: 0,
        fullyLost: false,
      },
      taxFreeChildcare: {
        status: "passes-income-test",
        potentialAnnualTopUpPence: 400_000,
        fullEligibilityDetermined: false,
      },
      trust: {
        method: "deterministic",
        storesRequestFacts: false,
        usedForTraining: false,
      },
    });
    expect(body.trust.requestHash).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it("rejects personal-tax threshold calls lacking personal-tax:assess scope", async () => {
    query.mockResolvedValue([activeKeyRow(["sdlt:calculate"])]);
    const { app } = mount();

    const response = await app.request("/v1/uk/personal-tax/thresholds", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${rawKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(personalTaxThresholdRequestExample),
    });

    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("www-authenticate")).toContain(
      'scope="personal-tax:assess"',
    );
  });

  it("validates a UK 9-box VAT return with vat:validate scope and detects Box 5 drift cleanly", async () => {
    query.mockResolvedValue([activeKeyRow(["vat:validate"])]);
    const { app, browserSessionCalls } = mount();

    const validResponse = await app.request("/v1/uk/vat/validations", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${rawKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(vatValidationRequestExample),
    });

    expect(validResponse.status).toBe(200);
    expect(validResponse.headers.get("cache-control")).toBe("no-store");
    expect(validResponse.headers.get("set-cookie")).toBeNull();
    expect(browserSessionCalls()).toBe(0);

    const validBody = await validResponse.json();
    expect(validBody).toMatchObject({
      schema: "taxsorted.uk.vat-validation/1",
      status: "valid",
      valid: true,
      errors: [],
      derivedTotals: {
        totalVatDue: 1250.4,
        netVatDue: 830.25,
      },
      trust: {
        method: "deterministic",
        storesRequestFacts: false,
        usedForTraining: false,
        submitsToHmrc: false,
      },
    });

    query.mockResolvedValue([activeKeyRow(["vat:validate"])]);
    const invalidResponse = await app.request("/v1/uk/vat/validations", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${rawKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ...vatValidationRequestExample,
        netVatDue: 999.99,
      }),
    });
    expect(invalidResponse.status).toBe(200);
    const invalidBody = await invalidResponse.json();
    expect(invalidBody.status).toBe("invalid");
    expect(invalidBody.valid).toBe(false);
    expect(invalidBody.errors.some((e: { field: string }) => e.field === "netVatDue")).toBe(true);
  });

  it("rejects duplicate JSON keys before authentication on both new compute routes", async () => {
    const { app } = mount();
    for (const path of [
      "/v1/uk/personal-tax/thresholds",
      "/v1/uk/vat/validations",
    ]) {
      const response = await app.request(path, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${rawKey}`,
          "Content-Type": "application/json",
        },
        body: '{"taxYear":"2026-27","taxYear":"2026-27"}',
      });
      expect(response.status).toBe(400);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect((await response.json()).error).toBe("duplicate_json_key");
      expect(query).not.toHaveBeenCalled();
    }
  });

  it("keeps /v1/webhooks/stripe closed (503) and outside browser sessions by default", async () => {
    const { app, browserSessionCalls } = mount();
    const response = await app.request("/v1/webhooks/stripe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    expect(response.status).toBe(503);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(browserSessionCalls()).toBe(0);
    expect(query).not.toHaveBeenCalled();
  });
});
