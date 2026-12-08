import { describe, expect, it } from "vitest";
import type { VATReturnData } from "@taxsorted/engine/uk/vat";
import { ApiError } from "../api";
import {
  buildVatReturnDraft,
  classifyVatSubmissionError,
  createVatReviewContext,
  emptyVatBoxInputs,
  isVatReviewContextCurrent,
  parseVatBoxInput,
} from "../vat-review-context";

function validReturn(overrides: Partial<VATReturnData> = {}): VATReturnData {
  return {
    periodKey: "26A2",
    vatDueSales: 1000.25,
    vatDueAcquisitions: 0,
    totalVatDue: 1000.25,
    vatReclaimedCurrPeriod: 250.1,
    netVatDue: 750.15,
    totalValueSalesExVAT: 5001,
    totalValuePurchasesExVAT: 1250,
    totalValueGoodsSuppliedExVAT: 0,
    totalAcquisitionsExVAT: 0,
    finalised: true,
    ...overrides,
  };
}

describe("parseVatBoxInput", () => {
  it.each([
    ["0", true, 0],
    ["0100", true, 100],
    ["1250.5", true, 1250.5],
    ["1250.50", true, 1250.5],
    ["-0", true, 0],
    ["0", false, 0],
    ["5000", false, 5000],
  ])("parses valid value %j (decimal=%s) -> %s", (raw, decimal, expected) => {
    expect(parseVatBoxInput(raw, { decimal })).toEqual({ ok: true, value: expected });
  });

  it.each([
    ["", true],
    ["   ", false],
    ["abc", true],
    ["NaN", true],
    ["Infinity", true],
    ["1e3", true],
    ["£100", true],
    ["1,000", false],
    ["12.345", true],
    ["100.5", false],
    ["99999999999999.99", true],
    ["99999999999999", false],
  ])("rejects invalid raw value %j (decimal=%s) without coercing to 0", (raw, decimal) => {
    const result = parseVatBoxInput(raw, { decimal });
    expect(result.ok).toBe(false);
  });
});

describe("buildVatReturnDraft", () => {
  it("computes exact integer-pence totals without IEEE-754 drift", () => {
    const inputs = {
      ...emptyVatBoxInputs(),
      vatDueSales: "0.10",
      vatDueAcquisitions: "0.20",
      vatReclaimedCurrPeriod: "0.05",
    };
    const built = buildVatReturnDraft("26A2", inputs, true);
    expect(built.inputErrors).toEqual({});
    expect(built.data.totalVatDue).toBe(0.3);
    expect(built.data.netVatDue).toBe(0.25);
  });

  it("retains inputErrors for invalid text instead of silently zeroing the box", () => {
    const inputs = {
      ...emptyVatBoxInputs(),
      vatDueSales: "12.345",
      totalValueSalesExVAT: "100.5",
    };
    const built = buildVatReturnDraft("26A2", inputs, true);
    expect(built.inputErrors.vatDueSales).toMatch(/two decimal places/i);
    expect(built.inputErrors.totalValueSalesExVAT).toMatch(/whole number/i);
    expect(Number.isNaN(built.data.vatDueSales)).toBe(true);
    expect(Number.isNaN(built.data.totalValueSalesExVAT)).toBe(true);
  });
});

describe("VatReviewContext binding", () => {
  it("matches only the exact entity, VRN, period, revision and values", () => {
    const base = validReturn();
    const reviewed = createVatReviewContext({
      entityId: "ent-1",
      vrn: "123456789",
      periodKey: "26A2",
      revision: 3,
      values: base,
    });

    expect(
      isVatReviewContextCurrent(reviewed, {
        entityId: "ent-1",
        vrn: "123456789",
        periodKey: "26A2",
        revision: 3,
        values: validReturn(),
      }),
    ).toBe(true);

    expect(
      isVatReviewContextCurrent(reviewed, {
        entityId: "ent-2",
        vrn: "123456789",
        periodKey: "26A2",
        revision: 3,
        values: base,
      }),
    ).toBe(false);

    expect(
      isVatReviewContextCurrent(reviewed, {
        entityId: "ent-1",
        vrn: "999999999",
        periodKey: "26A2",
        revision: 3,
        values: base,
      }),
    ).toBe(false);

    expect(
      isVatReviewContextCurrent(reviewed, {
        entityId: "ent-1",
        vrn: "123456789",
        periodKey: "26A3",
        revision: 3,
        values: validReturn({ periodKey: "26A3" }),
      }),
    ).toBe(false);

    expect(
      isVatReviewContextCurrent(reviewed, {
        entityId: "ent-1",
        vrn: "123456789",
        periodKey: "26A2",
        revision: 4,
        values: base,
      }),
    ).toBe(false);

    expect(
      isVatReviewContextCurrent(reviewed, {
        entityId: "ent-1",
        vrn: "123456789",
        periodKey: "26A2",
        revision: 3,
        values: validReturn({ vatDueSales: 1000.26 }),
      }),
    ).toBe(false);
  });
});

describe("classifyVatSubmissionError", () => {
  it("separates validation failure from proven non-delivery and unknown delivery", () => {
    const validation = classifyVatSubmissionError(
      new ApiError(422, "engine_rejected", "Box 6 must be a whole number.", {
        deliveryOutcome: "validation_failed",
        issues: [{ field: "totalValueSalesExVAT", message: "Must be a whole number" }],
      }),
    );
    expect(validation.kind).toBe("validation_failed");
    expect(validation.blocksBlindRetry).toBe(false);
    expect(validation.fieldIssues).toEqual([
      { field: "totalValueSalesExVAT", message: "Must be a whole number" },
    ]);

    const notConnected = classifyVatSubmissionError(
      new ApiError(428, "hmrc_not_connected", "Connect to HMRC first."),
    );
    expect(notConnected.kind).toBe("proven_non_delivery");
    expect(notConnected.blocksBlindRetry).toBe(false);

    const hmrcRejected = classifyVatSubmissionError(
      new ApiError(400, "hmrc", "Invalid period key.", { code: "PERIOD_KEY_INVALID" }),
    );
    expect(hmrcRejected.kind).toBe("proven_non_delivery");
    expect(hmrcRejected.blocksBlindRetry).toBe(false);
  });

  it("never labels unknown outcomes as 'Not filed' and blocks blind retries", () => {
    const cases: unknown[] = [
      new TypeError("Failed to fetch"),
      new ApiError(502, "hmrc", "Upstream timeout"),
      new ApiError(504, "hmrc_timeout", "Gateway timeout"),
      new ApiError(409, "delivery_unknown", "Previous attempt outcome unknown", {
        deliveryOutcome: "delivery_unknown",
        intentId: "intent_123",
        attemptId: "attempt_456",
      }),
      new ApiError(429, "hmrc", "Too many requests"),
    ];

    for (const err of cases) {
      const outcome = classifyVatSubmissionError(err);
      expect(outcome.kind).toBe("delivery_unknown");
      expect(outcome.blocksBlindRetry).toBe(true);
      expect(outcome.title.toLowerCase()).not.toContain("not filed");
    }

    const structured = classifyVatSubmissionError(cases[3]);
    expect(structured.intentId).toBe("intent_123");
    expect(structured.attemptId).toBe("attempt_456");
  });

  it("identifies accepted_unrecorded (receipt_write_failed) with correlation metadata", () => {
    const outcome = classifyVatSubmissionError(
      new ApiError(500, "receipt_write_failed", "HMRC accepted the return, but local save failed.", {
        deliveryOutcome: "accepted_unrecorded",
        intentId: "intent_99",
        hmrcCorrelationId: "corr-abc-123",
      }),
    );
    expect(outcome.kind).toBe("accepted_unrecorded");
    expect(outcome.blocksBlindRetry).toBe(true);
    expect(outcome.intentId).toBe("intent_99");
    expect(outcome.correlationId).toBe("corr-abc-123");
    expect(outcome.title.toLowerCase()).not.toContain("not filed");
  });

  it("identifies already_filed and HMRC DUPLICATE_SUBMISSION", () => {
    const localDup = classifyVatSubmissionError(new ApiError(409, "already_filed", "Already filed"));
    expect(localDup.kind).toBe("already_filed");
    expect(localDup.blocksBlindRetry).toBe(true);

    const hmrcDup = classifyVatSubmissionError(
      new ApiError(403, "hmrc", "Duplicate submission", { code: "DUPLICATE_SUBMISSION" }),
    );
    expect(hmrcDup.kind).toBe("already_filed");
    expect(hmrcDup.blocksBlindRetry).toBe(true);
  });
});
