import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import type { VATReturnData } from "../types";
import {
  VAT_MONEY_CONTRACT,
  calculateVATReturnTotals,
  fingerprintVatReviewContext,
  penceToExactPounds,
  poundsToExactPence,
  validateVATReturnData,
} from "../validation";
import * as vatBarrel from "../index";
import * as hmrcBarrel from "../../hmrc/index";

function validReturn(overrides: Partial<VATReturnData> = {}): VATReturnData {
  return {
    periodKey: "24A1",
    vatDueSales: 1000.5,
    vatDueAcquisitions: 25.25,
    totalVatDue: 1025.75,
    vatReclaimedCurrPeriod: 500.25,
    netVatDue: 525.5,
    totalValueSalesExVAT: 5000,
    totalValuePurchasesExVAT: 2500,
    totalValueGoodsSuppliedExVAT: 0,
    totalAcquisitionsExVAT: 125,
    finalised: true,
    ...overrides,
  };
}

describe("PG-05: pure transport-free VAT validation module boundary", () => {
  it("contains zero network transport or HMRC API client imports in vat/validation and vat/index", async () => {
    const validationSource = await readFile(new URL("../validation.ts", import.meta.url), "utf8");
    const indexSource = await readFile(new URL("../index.ts", import.meta.url), "utf8");

    expect(validationSource).not.toMatch(/\bfetch\s*\(/u);
    expect(validationSource).not.toMatch(/\bfrom\s+["'][^"']*hmrc\/vat-api/u);
    expect(indexSource).not.toMatch(/\bfrom\s+["'][^"']*hmrc\/vat-api/u);
  });

  it("preserves identical exports from both @taxsorted/engine/uk/vat and @taxsorted/engine/uk/hmrc", () => {
    expect(vatBarrel.validateVATReturnData).toBe(validateVATReturnData);
    expect(vatBarrel.calculateVATReturnTotals).toBe(calculateVATReturnTotals);
    expect(hmrcBarrel.validateVATReturnData).toBe(validateVATReturnData);
    expect(hmrcBarrel.calculateVATReturnTotals).toBe(calculateVATReturnTotals);
    expect(hmrcBarrel.VAT_MONEY_CONTRACT).toBe(VAT_MONEY_CONTRACT);
  });
});

describe("PG-05: exact money conversion and totals calculation", () => {
  it("converts exact 2-decimal pounds to integer pence and rejects sub-penny drift", () => {
    expect(poundsToExactPence(0)).toBe(0);
    expect(poundsToExactPence(-0)).toBe(0);
    expect(poundsToExactPence(0.01)).toBe(1);
    expect(poundsToExactPence(0.29)).toBe(29);
    expect(poundsToExactPence(19.99)).toBe(1999);
    expect(poundsToExactPence(9_999_999_999_999.99)).toBe(999_999_999_999_999);

    expect(poundsToExactPence(1.005)).toBeNull();
    expect(poundsToExactPence(12.345)).toBeNull();
    expect(poundsToExactPence(0.1 + 0.2)).toBeNull(); // 0.30000000000000004
    expect(poundsToExactPence(Number.NaN)).toBeNull();
    expect(poundsToExactPence(Number.POSITIVE_INFINITY)).toBeNull();
    expect(poundsToExactPence(Number.NEGATIVE_INFINITY)).toBeNull();
    expect(poundsToExactPence("10.00")).toBeNull();
  });

  it("computes Box 3 and Box 5 in exact integer pence without float noise", () => {
    expect(
      calculateVATReturnTotals({
        vatDueSales: 0.1,
        vatDueAcquisitions: 0.2,
        vatReclaimedCurrPeriod: 0.05,
      }),
    ).toEqual({
      totalVatDue: 0.3,
      netVatDue: 0.25,
    });

    // Repayment position (Box 4 > Box 3) yields positive Box 5.
    expect(
      calculateVATReturnTotals({
        vatDueSales: 100.1,
        vatDueAcquisitions: 0,
        vatReclaimedCurrPeriod: 250.35,
      }),
    ).toEqual({
      totalVatDue: 100.1,
      netVatDue: 150.25,
    });

    // Non-finite draft values degrade safely to 0 while typing.
    expect(
      calculateVATReturnTotals({
        vatDueSales: Number.NaN,
        vatDueAcquisitions: Number.POSITIVE_INFINITY,
        vatReclaimedCurrPeriod: undefined,
      }),
    ).toEqual({
      totalVatDue: 0,
      netVatDue: 0,
    });
  });

  it("rejects non-integer pence in penceToExactPounds", () => {
    expect(penceToExactPounds(0)).toBe(0);
    expect(penceToExactPounds(105)).toBe(1.05);
    expect(() => penceToExactPounds(1.5)).toThrow(RangeError);
    expect(() => penceToExactPounds(Number.NaN)).toThrow(RangeError);
  });
});

describe("PG-05: strict VAT return validation", () => {
  it("accepts a valid return including exact repayment and zero returns", () => {
    expect(validateVATReturnData(validReturn())).toEqual({ valid: true, errors: [] });

    expect(
      validateVATReturnData(
        validReturn({
          vatDueSales: 100,
          vatDueAcquisitions: 0,
          totalVatDue: 100,
          vatReclaimedCurrPeriod: 250.75,
          netVatDue: 150.75,
        }),
      ),
    ).toEqual({ valid: true, errors: [] });

    expect(
      validateVATReturnData(
        validReturn({
          vatDueSales: 0,
          vatDueAcquisitions: 0,
          totalVatDue: 0,
          vatReclaimedCurrPeriod: 0,
          netVatDue: 0,
          totalValueSalesExVAT: 0,
          totalValuePurchasesExVAT: 0,
          totalValueGoodsSuppliedExVAT: 0,
          totalAcquisitionsExVAT: 0,
        }),
      ),
    ).toEqual({ valid: true, errors: [] });
  });

  it("accepts exact HMRC upper boundary values and rejects 1 penny/pound past them", () => {
    const maxAllowed = validReturn({
      vatDueSales: VAT_MONEY_CONTRACT.decimalBoxes.maxVatPounds,
      vatDueAcquisitions: 0,
      totalVatDue: VAT_MONEY_CONTRACT.decimalBoxes.maxVatPounds,
      vatReclaimedCurrPeriod: VAT_MONEY_CONTRACT.decimalBoxes.maxVatPounds,
      netVatDue: 0,
      totalValueSalesExVAT: VAT_MONEY_CONTRACT.wholePoundBoxes.maxPounds,
      totalValuePurchasesExVAT: VAT_MONEY_CONTRACT.wholePoundBoxes.maxPounds,
      totalValueGoodsSuppliedExVAT: VAT_MONEY_CONTRACT.wholePoundBoxes.maxPounds,
      totalAcquisitionsExVAT: VAT_MONEY_CONTRACT.wholePoundBoxes.maxPounds,
    });
    expect(validateVATReturnData(maxAllowed).valid).toBe(true);

    const maxNetAllowed = validReturn({
      vatDueSales: VAT_MONEY_CONTRACT.decimalBoxes.maxNetVatPounds,
      vatDueAcquisitions: 0,
      totalVatDue: VAT_MONEY_CONTRACT.decimalBoxes.maxNetVatPounds,
      vatReclaimedCurrPeriod: 0,
      netVatDue: VAT_MONEY_CONTRACT.decimalBoxes.maxNetVatPounds,
    });
    expect(validateVATReturnData(maxNetAllowed).valid).toBe(true);

    const overMaxNet = validateVATReturnData(
      validReturn({
        vatDueSales: 100_000_000_000,
        vatDueAcquisitions: 0,
        totalVatDue: 100_000_000_000,
        vatReclaimedCurrPeriod: 0,
        netVatDue: 100_000_000_000,
      }),
    );
    expect(overMaxNet.valid).toBe(false);
    expect(overMaxNet.errors.some((e) => e.field === "netVatDue")).toBe(true);

    const overMaxWhole = validateVATReturnData(
      validReturn({
        totalValueSalesExVAT: VAT_MONEY_CONTRACT.wholePoundBoxes.maxPounds + 1,
      }),
    );
    expect(overMaxWhole.valid).toBe(false);
    expect(overMaxWhole.errors.some((e) => e.field === "totalValueSalesExVAT")).toBe(true);
  });

  it("rejects NaN, Infinity, and -Infinity across EVERY box including derived Box 3 and Box 5", () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      for (const field of [
        "vatDueSales",
        "vatDueAcquisitions",
        "totalVatDue",
        "vatReclaimedCurrPeriod",
        "netVatDue",
        "totalValueSalesExVAT",
        "totalValuePurchasesExVAT",
        "totalValueGoodsSuppliedExVAT",
        "totalAcquisitionsExVAT",
      ] as const) {
        const result = validateVATReturnData(validReturn({ [field]: bad }));
        expect(result.valid, `${field}=${String(bad)} must fail`).toBe(false);
        expect(
          result.errors.some((e) => e.field === field),
          `${field}=${String(bad)} must report error on ${field}`,
        ).toBe(true);
      }
    }
  });

  it("rejects more than 2 decimal places in Boxes 1–5 and any fractional pence in Boxes 6–9", () => {
    for (const field of [
      "vatDueSales",
      "vatDueAcquisitions",
      "totalVatDue",
      "vatReclaimedCurrPeriod",
      "netVatDue",
    ] as const) {
      const result = validateVATReturnData(validReturn({ [field]: 12.345 }));
      expect(result.valid, `${field}=12.345 must fail`).toBe(false);
      expect(result.errors.some((e) => e.field === field && /2 decimal/i.test(e.message))).toBe(
        true,
      );
    }

    for (const field of [
      "totalValueSalesExVAT",
      "totalValuePurchasesExVAT",
      "totalValueGoodsSuppliedExVAT",
      "totalAcquisitionsExVAT",
    ] as const) {
      const result = validateVATReturnData(validReturn({ [field]: 100.25 }));
      expect(result.valid, `${field}=100.25 must fail`).toBe(false);
      expect(result.errors.some((e) => e.field === field && /whole number/i.test(e.message))).toBe(
        true,
      );
    }
  });

  it("rejects negative values on every box under the current non-negative VAT contract", () => {
    for (const field of [
      "vatDueSales",
      "vatDueAcquisitions",
      "totalVatDue",
      "vatReclaimedCurrPeriod",
      "netVatDue",
      "totalValueSalesExVAT",
      "totalValuePurchasesExVAT",
      "totalValueGoodsSuppliedExVAT",
      "totalAcquisitionsExVAT",
    ] as const) {
      const result = validateVATReturnData(validReturn({ [field]: -1 }));
      expect(result.valid, `${field}=-1 must fail`).toBe(false);
      expect(result.errors.some((e) => e.field === field && /negative/i.test(e.message))).toBe(
        true,
      );
    }
  });

  it("rejects even a single penny mismatch on Box 3 or Box 5 (no 0.01 float slop)", () => {
    const offByOnePennyBox3 = validateVATReturnData(
      validReturn({
        vatDueSales: 100,
        vatDueAcquisitions: 0,
        totalVatDue: 100.01,
        vatReclaimedCurrPeriod: 0,
        netVatDue: 100.01,
      }),
    );
    expect(offByOnePennyBox3.valid).toBe(false);
    expect(offByOnePennyBox3.errors.some((e) => e.field === "totalVatDue")).toBe(true);

    const offByOnePennyBox5 = validateVATReturnData(
      validReturn({
        vatDueSales: 100,
        vatDueAcquisitions: 0,
        totalVatDue: 100,
        vatReclaimedCurrPeriod: 50,
        netVatDue: 50.01,
      }),
    );
    expect(offByOnePennyBox5.valid).toBe(false);
    expect(offByOnePennyBox5.errors.some((e) => e.field === "netVatDue")).toBe(true);
  });

  it("validates periodKey presence/length and strict boolean finalised", () => {
    expect(validateVATReturnData(validReturn({ periodKey: "" })).valid).toBe(false);
    expect(validateVATReturnData(validReturn({ periodKey: "   " })).valid).toBe(false);
    expect(validateVATReturnData(validReturn({ periodKey: "123456789" })).valid).toBe(false);
    expect(validateVATReturnData(validReturn({ finalised: false })).valid).toBe(false);
    expect(
      validateVATReturnData(validReturn({ finalised: "true" as unknown as boolean })).valid,
    ).toBe(false);
  });

  it("produces deterministic VAT review-context fingerprints sensitive to entity, VRN, period, and every box", () => {
    const data = validReturn();
    const base = fingerprintVatReviewContext({
      entityId: "ent-1",
      vrn: "123456789",
      periodKey: "24A1",
      data,
    });
    const same = fingerprintVatReviewContext({
      entityId: "ent-1",
      vrn: "123456789",
      periodKey: "24A1",
      data: { ...data },
    });
    expect(same).toBe(base);

    expect(
      fingerprintVatReviewContext({ entityId: "ent-2", vrn: "123456789", periodKey: "24A1", data }),
    ).not.toBe(base);
    expect(
      fingerprintVatReviewContext({ entityId: "ent-1", vrn: "987654321", periodKey: "24A1", data }),
    ).not.toBe(base);
    expect(
      fingerprintVatReviewContext({ entityId: "ent-1", vrn: "123456789", periodKey: "24A2", data }),
    ).not.toBe(base);
    expect(
      fingerprintVatReviewContext({
        entityId: "ent-1",
        vrn: "123456789",
        periodKey: "24A1",
        data: { ...data, vatDueSales: 1000.51 },
      }),
    ).not.toBe(base);
  });
});
