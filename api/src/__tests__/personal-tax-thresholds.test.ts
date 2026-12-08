import { beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.hoisted(() => vi.fn());
vi.mock("../db.js", () => ({ sql: query }));

import { OpenAPIHono } from "@hono/zod-openapi";
import { apiCors } from "../cors.js";
import { registerDeveloperApi } from "../developer-api.js";
import { apiErrorHandler } from "../error-handler.js";
import { personalTaxThresholdsRequestExample } from "../professional-tools-examples.js";
import { requestId } from "../request-id.js";

const rawKey = `ts_test_${"p".repeat(43)}`;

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

function mockActiveKey(scopes = ["personal-tax:assess"]) {
  query.mockResolvedValueOnce([
    {
      id: "key-pt-1",
      workspace_id: "ws-pt-1",
      mode: "test",
      scopes,
    },
  ]);
}

beforeEach(() => query.mockReset());

describe("POST /v1/uk/personal-tax/thresholds", () => {
  it("computes quarter-pence ANI, Personal Allowance, HICBC and Tax-Free Childcare deterministically", async () => {
    mockActiveKey();
    const { app, browserSessionCalls } = mount();
    const res = await app.request("/v1/uk/personal-tax/thresholds", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${rawKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(personalTaxThresholdsRequestExample),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(browserSessionCalls()).toBe(0);

    const body = await res.json();
    expect(body).toMatchObject({
      schema: "taxsorted.uk.personal-thresholds/1",
      taxYear: "2026-27",
      adjustedNetIncome: {
        status: "determined",
        amountPence: 10_000_000,
        amountQuarterPence: 40_000_000,
        calculationPrecision: "quarter-pence",
      },
      personalAllowance: {
        status: "determined",
        amountPence: 1_257_000,
        lostPence: 0,
        fullyLost: false,
      },
      highIncomeChildBenefitCharge: {
        status: "charge",
        liablePerson: "individual",
        chargePercent: 100,
        estimatedChargePence: 143_300,
      },
      taxFreeChildcare: {
        status: "passes-income-test",
        incomeLimitPence: 10_000_000,
        individualOverByPence: 0,
        potentialAnnualTopUpPence: 200_000,
        fullEligibilityDetermined: false,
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

  it("preserves exact quarter-pence precision at the £100,000 Tax-Free Childcare boundary", async () => {
    mockActiveKey();
    const { app } = mount();
    // £100,002 taxable income minus £1.59 net Gift Aid (= £1.9875 gross = 795 quarter-pence)
    // -> ANI = £100,000.0125 = 40,000,005 quarter-pence -> fails TFC income test by 5 quarter-pence (ceiling 2p)
    const res = await app.request("/v1/uk/personal-tax/thresholds", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${rawKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        taxYear: "2026-27",
        individual: {
          totalTaxableIncomePence: 10_000_200,
          giftAidDonationsNetPence: 159,
        },
        hicbcPartner: { status: "none" },
        taxFreeChildcarePartner: { status: "none" },
        taxFreeChildcareChildren: { ordinary: 1, disabled: 0 },
      }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.adjustedNetIncome.amountQuarterPence).toBe(40_000_005);
    expect(body.taxFreeChildcare.status).toBe("fails-income-test");
    expect(body.taxFreeChildcare.individualOverByQuarterPence).toBe(5);
    expect(body.taxFreeChildcare.individualOverByPence).toBe(2);
  });

  it("keeps omitted individual income in needs-facts instead of coercing to zero", async () => {
    mockActiveKey();
    const { app } = mount();
    const res = await app.request("/v1/uk/personal-tax/thresholds", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${rawKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        taxYear: "2026-27",
        individual: {},
        hicbcPartner: { status: "unknown" },
        taxFreeChildcarePartner: { status: "unknown" },
        annualChildBenefitPence: 143_365,
        taxFreeChildcareChildren: { ordinary: 1, disabled: 0 },
      }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.adjustedNetIncome.status).toBe("needs-facts");
    expect(body.adjustedNetIncome.missingFacts).toContain("individual.totalTaxableIncomePence");
    expect(body.personalAllowance.status).toBe("needs-facts");
    expect(body.highIncomeChildBenefitCharge.status).toBe("needs-facts");
    expect(body.taxFreeChildcare.status).toBe("needs-facts");
  });

  it("requires personal-tax:assess scope and returns 401 with pricing hint and 422 on invalid input", async () => {
    const { app } = mount();
    const unauth = await app.request("/v1/uk/personal-tax/thresholds", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(personalTaxThresholdsRequestExample),
    });
    expect(unauth.status).toBe(401);
    expect(await unauth.json()).toMatchObject({
      error: "invalid_api_key",
      requiredScope: "personal-tax:assess",
      pricing: { currency: "GBP", paygUnitPricePence: 5 },
      nextActions: expect.arrayContaining([
        expect.objectContaining({ id: "get-free-api-key" }),
      ]),
    });

    mockActiveKey(["sdlt:calculate"]);
    const wrongScope = await app.request("/v1/uk/personal-tax/thresholds", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${rawKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(personalTaxThresholdsRequestExample),
    });
    expect(wrongScope.status).toBe(403);

    mockActiveKey();
    const invalid = await app.request("/v1/uk/personal-tax/thresholds", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${rawKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ...personalTaxThresholdsRequestExample,
        individual: {
          totalTaxableIncomePence: 5_000_000,
          tradeUnionOrPoliceReliefAddBackPence: 20_000, // exceeds £100 statutory max
        },
      }),
    });
    expect(invalid.status).toBe(422);
    expect(await invalid.json()).toMatchObject({
      error: "invalid_request",
      nextActions: expect.arrayContaining([
        expect.objectContaining({ id: "inspect-professional-openapi" }),
      ]),
    });
  });
});
