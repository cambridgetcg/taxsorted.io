import { beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.hoisted(() => vi.fn());
vi.mock("../db.js", () => ({ sql: query }));

import { OpenAPIHono } from "@hono/zod-openapi";
import { apiCors } from "../cors.js";
import { registerDeveloperApi } from "../developer-api.js";
import { apiErrorHandler } from "../error-handler.js";
import { vatReturnValidateRequestExample } from "../professional-tools-examples.js";
import { requestId } from "../request-id.js";

const rawKey = `ts_test_${"v".repeat(43)}`;

function mount() {
  const app = new OpenAPIHono();
  let browserSessionCalls = 0;
  app.use("*", apiCors);
  app.use("*", requestId);
  registerDeveloperApi(app, "https://api.taxsorted.io");
  app.use("/v1/*", async (c) => {
    browserSessionCalls += 1;
    c.header("Set-Cookie", "ts_session=must-not-exist");
    return c.json({ error: "browser_session_touched" }, 418);
  });
  app.onError(apiErrorHandler);
  return { app, browserSessionCalls: () => browserSessionCalls };
}

function mockActiveKey(scopes = ["vat:validate"]) {
  query.mockResolvedValueOnce([
    {
      id: "key-vat-1",
      workspace_id: "ws-vat-1",
      mode: "test",
      scopes,
    },
  ]);
}

beforeEach(() => query.mockReset());

describe("POST /v1/uk/vat/validate", () => {
  it("validates a compliant 9-box UK VAT return with exact derived totals", async () => {
    mockActiveKey();
    const { app, browserSessionCalls } = mount();
    const res = await app.request("/v1/uk/vat/validate", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${rawKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(vatReturnValidateRequestExample),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(browserSessionCalls()).toBe(0);

    const body = await res.json();
    expect(body).toMatchObject({
      schema: "taxsorted.uk.vat-validate/1",
      valid: true,
      errors: [],
      derivedTotals: {
        totalVatDue: 1200.5,
        netVatDue: 750.25,
      },
      matchesDerivedTotals: true,
      moneyContract: {
        currency: "GBP",
        decimalBoxes: { allowsNegative: false },
        wholePoundBoxes: { allowsNegative: false },
      },
      trust: {
        method: "deterministic",
        requestHash: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
        evaluatedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      },
      dataUse: {
        stored: false,
        usedForTraining: false,
      },
    });
  });

  it("reports Box 3/5 mismatches, >2dp decimals, fractional Box 6 and unfinalised flags as 200 valid:false", async () => {
    mockActiveKey();
    const { app } = mount();
    const res = await app.request("/v1/uk/vat/validate", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${rawKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ...vatReturnValidateRequestExample,
        vatDueSales: 100.123, // > 2dp
        totalVatDue: 999.99, // mismatch
        netVatDue: 1.0, // mismatch
        totalValueSalesExVAT: 500.5, // fractional whole-pound box
        finalised: false,
      }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.valid).toBe(false);
    expect(body.matchesDerivedTotals).toBe(false);
    const errorFields = body.errors.map((e: { field: string }) => e.field);
    expect(errorFields).toEqual(
      expect.arrayContaining([
        "vatDueSales",
        "netVatDue",
        "totalValueSalesExVAT",
        "finalised",
      ]),
    );
  });

  it("enforces vat:validate scope, 401 pricing hint, and strict 422 schema validation", async () => {
    const { app } = mount();
    const unauth = await app.request("/v1/uk/vat/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(vatReturnValidateRequestExample),
    });
    expect(unauth.status).toBe(401);
    expect(await unauth.json()).toMatchObject({
      error: "invalid_api_key",
      requiredScope: "vat:validate",
      pricing: { currency: "GBP", paygUnitPricePence: 2 },
    });

    mockActiveKey(["sdlt:calculate"]);
    const forbidden = await app.request("/v1/uk/vat/validate", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${rawKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(vatReturnValidateRequestExample),
    });
    expect(forbidden.status).toBe(403);

    mockActiveKey();
    const extraProp = await app.request("/v1/uk/vat/validate", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${rawKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ...vatReturnValidateRequestExample,
        vrn: "123456789", // direct identifier forbidden by strict schema
      }),
    });
    expect(extraProp.status).toBe(422);
    expect(await extraProp.json()).toMatchObject({ error: "invalid_request" });
  });
});
