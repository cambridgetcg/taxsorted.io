import { createHash } from "node:crypto";
import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import {
  assessThresholdInteractions,
  type ThresholdInteractionInput,
} from "@taxsorted/engine/uk/personal";
import {
  professionalAuthenticationResponseHeaders,
  professionalTaskResponseHeaders,
} from "../professional-tools-contract.js";
import { personalTaxThresholdRequestExample } from "../professional-tools-examples.js";

const MAX_PERSONAL_MONEY_PENCE = 1_000_000_000_000;
const MAX_PERSONAL_MONEY_QUARTER_PENCE = MAX_PERSONAL_MONEY_PENCE * 4;
const MAX_TRADE_UNION_ADD_BACK_PENCE = 10_000;

const KnownPartnerIncomeSchema = z.union([
  z.object({ status: z.literal("none") }).strict(),
  z.object({ status: z.literal("unknown") }).strict(),
  z
    .object({
      status: z.literal("known"),
      adjustedNetIncomePence: z
        .number()
        .int()
        .nonnegative()
        .max(MAX_PERSONAL_MONEY_PENCE),
    })
    .strict(),
  z
    .object({
      status: z.literal("known"),
      adjustedNetIncomeQuarterPence: z
        .number()
        .int()
        .nonnegative()
        .max(MAX_PERSONAL_MONEY_QUARTER_PENCE),
    })
    .strict(),
]);

export const PersonalTaxThresholdRequestSchema = z
  .object({
    taxYear: z.literal("2026-27").openapi({
      description: "Supported UK tax year for this deterministic threshold ruleset.",
      example: "2026-27",
    }),
    individual: z
      .object({
        totalTaxableIncomePence: z
          .number()
          .int()
          .nonnegative()
          .max(MAX_PERSONAL_MONEY_PENCE)
          .optional()
          .openapi({
            description:
              "Total taxable income before Personal Allowance and ANI adjustments, in integer pence. Omit if unknown rather than supplying zero.",
            example: 11_200_000,
          }),
        netIncomeDeductionsPence: z
          .number()
          .int()
          .nonnegative()
          .max(MAX_PERSONAL_MONEY_PENCE)
          .optional()
          .openapi({ example: 0 }),
        reliefAtSourcePensionContributionsNetPence: z
          .number()
          .int()
          .nonnegative()
          .max(MAX_PERSONAL_MONEY_PENCE)
          .optional()
          .openapi({
            description:
              "Net amount actually paid to a relief-at-source pension scheme in integer pence; grossed up at basic rate (x 5/4) in exact quarter-pence.",
            example: 960_000,
          }),
        giftAidDonationsNetPence: z
          .number()
          .int()
          .nonnegative()
          .max(MAX_PERSONAL_MONEY_PENCE)
          .optional()
          .openapi({ example: 0 }),
        tradeUnionOrPoliceReliefAddBackPence: z
          .number()
          .int()
          .nonnegative()
          .max(MAX_TRADE_UNION_ADD_BACK_PENCE)
          .optional()
          .openapi({
            description:
              "Step 4 of HMRC's ANI method (maximum £100 / 10,000p).",
            example: 0,
          }),
      })
      .strict(),
    hicbcPartner: KnownPartnerIncomeSchema.openapi({
      description:
        "Partner ANI under the HICBC definition (ITEPA 2003 s 681G) for one unchanged period.",
      example: { status: "none" },
    }),
    taxFreeChildcarePartner: KnownPartnerIncomeSchema.openapi({
      description:
        "Partner ANI under the Tax-Free Childcare definition (Childcare Payments (Eligibility) Regulations 2015 reg 3). Kept separate from hicbcPartner.",
      example: { status: "none" },
    }),
    annualChildBenefitPence: z
      .number()
      .int()
      .nonnegative()
      .max(MAX_PERSONAL_MONEY_PENCE)
      .optional()
      .openapi({
        description:
          "Child Benefit received for the unchanged HICBC period in integer pence. Omit to leave HICBC unassessed; supply 0 for a full-period payment opt-out.",
        example: 225_160,
      }),
    childBenefitClaimant: z
      .enum(["individual", "partner"])
      .optional()
      .openapi({ example: "individual" }),
    taxFreeChildcareChildren: z
      .object({
        ordinary: z.number().int().nonnegative().max(25),
        disabled: z.number().int().nonnegative().max(25),
      })
      .strict()
      .optional()
      .openapi({ example: { ordinary: 2, disabled: 0 } }),
  })
  .strict()
  .openapi("PersonalTaxThresholdRequest");

const PersonalTaxThresholdResponseSchema = z
  .object({
    schema: z.literal("taxsorted.uk.personal-thresholds/1"),
    taxYear: z.literal("2026-27"),
    ruleset: z.object({
      version: z.string(),
      effectiveFrom: z.iso.date(),
      reviewedOn: z.iso.date(),
    }),
    adjustedNetIncome: z.object({
      status: z.enum(["determined", "needs-facts"]),
      totalTaxableIncomePence: z.number().int().nonnegative().nullable(),
      netIncomeDeductionsPence: z.number().int().nonnegative(),
      reliefAtSourcePensionGrossedUpPence: z.number().int().nonnegative(),
      reliefAtSourcePensionGrossedUpQuarterPence: z.number().int().nonnegative(),
      giftAidGrossedUpPence: z.number().int().nonnegative(),
      giftAidGrossedUpQuarterPence: z.number().int().nonnegative(),
      tradeUnionOrPoliceReliefAddBackPence: z.number().int().nonnegative(),
      amountPence: z.number().int().nonnegative().nullable(),
      amountQuarterPence: z.number().int().nonnegative().nullable(),
      calculationPrecision: z.literal("quarter-pence"),
      missingFacts: z.array(z.string()),
    }),
    personalAllowance: z.object({
      status: z.enum(["determined", "needs-facts"]),
      amountPence: z.number().int().nonnegative().nullable(),
      lostPence: z.number().int().nonnegative().nullable(),
      fullyLost: z.boolean().nullable(),
    }),
    highIncomeChildBenefitCharge: z.object({
      status: z.enum(["not-checked", "needs-facts", "no-charge", "charge"]),
      liablePerson: z.enum(["individual", "partner", "unknown"]).nullable(),
      liableAdjustedNetIncomePence: z.number().int().nonnegative().nullable(),
      liableAdjustedNetIncomeQuarterPence: z
        .number()
        .int()
        .nonnegative()
        .nullable(),
      chargePercent: z.number().min(0).max(100).nullable(),
      estimatedChargePence: z.number().int().nonnegative().nullable(),
      missingFacts: z.array(z.string()),
    }),
    taxFreeChildcare: z.object({
      status: z.enum([
        "not-checked",
        "needs-facts",
        "passes-income-test",
        "fails-income-test",
      ]),
      incomeLimitPence: z.number().int().nonnegative(),
      individualOverByPence: z.number().int().nonnegative().nullable(),
      partnerOverByPence: z.number().int().nonnegative().nullable(),
      individualOverByQuarterPence: z.number().int().nonnegative().nullable(),
      partnerOverByQuarterPence: z.number().int().nonnegative().nullable(),
      potentialAnnualTopUpPence: z.number().int().nonnegative().nullable(),
      missingFacts: z.array(z.string()),
      fullEligibilityDetermined: z.literal(false),
    }),
    sources: z.record(z.string(), z.string()),
    trust: z.object({
      method: z.literal("deterministic"),
      requestHash: z.string().regex(/^sha256:[0-9a-f]{64}$/),
      evaluatedOn: z.iso.date(),
      storesRequestFacts: z.literal(false),
      usedForTraining: z.literal(false),
      scopeCaveat: z.string(),
    }),
  })
  .openapi("PersonalTaxThresholdResponse");

const PersonalTaxErrorSchema = z
  .object({
    error: z.string(),
    message: z.string(),
    requestId: z.string().optional(),
    requiredScope: z.string().optional(),
    issues: z
      .array(
        z.object({ path: z.string(), code: z.string(), message: z.string() }),
      )
      .optional(),
    nextActions: z
      .array(
        z.object({
          id: z.string(),
          method: z.literal("GET"),
          href: z.string(),
          accepts: z.array(z.string()),
          description: z.string(),
        }),
      )
      .optional(),
  })
  .openapi("PersonalTaxError");

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(
      ([a], [b]) => a.localeCompare(b),
    );
    return `{${entries
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function requestHash(input: ThresholdInteractionInput, version: string): string {
  const body = canonicalJson({ input, rulesetVersion: version });
  return `sha256:${createHash("sha256").update(body, "utf8").digest("hex")}`;
}

const validationRecoveryActions = [
  {
    id: "inspect-professional-openapi",
    method: "GET" as const,
    href: "/openapi/professional-tools-uk.json",
    accepts: [
      "application/vnd.oai.openapi+json;version=3.1",
      "application/json",
    ],
    description:
      "Inspect PersonalTaxThresholdRequest (integer pence, taxYear 2026-27, and separate HICBC / Tax-Free Childcare partner definitions).",
  },
  {
    id: "inspect-agent-tool-catalog",
    method: "GET" as const,
    href: "/v1/agent/tools",
    accepts: ["application/json"],
    description:
      "Read the Draft 2020-12 input schema and validated example for taxsorted_uk_personal_tax_thresholds_assess.",
  },
];

const assessThresholdsRoute = createRoute({
  method: "post",
  path: "/thresholds",
  "x-taxsorted-required-workspace-scopes": ["personal-tax:assess"],
  "x-taxsorted-retry": {
    applicationOrExternalStateChange: false,
    duplicateRequestStateEffect: "none",
    byteStabilityGuaranteedAcrossTime: false,
    compareWhenRepeating: ["request hash", "evaluatedOn", "ruleset.version"],
  },
  operationId: "assessUkPersonalTaxThresholds",
  summary:
    "Assess 2026/27 UK Adjusted Net Income, Personal Allowance taper, HICBC and Tax-Free Childcare income condition",
  description:
    "Stateless quarter-pence deterministic calculation of Adjusted Net Income (ANI), £100,000 Personal Allowance taper, High Income Child Benefit Charge (£60,000–£80,000), and the £100,000 Tax-Free Childcare per-partner income condition. Stores no taxpayer facts and never guesses missing income as zero.",
  tags: ["UK personal tax"],
  security: [{ WorkspaceKey: [] }],
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: PersonalTaxThresholdRequestSchema,
          example: personalTaxThresholdRequestExample,
        },
      },
    },
  },
  responses: {
    200: {
      description:
        "Deterministic threshold assessment with explicit missing-fact boundaries and official GOV.UK / legislation sources.",
      headers: professionalTaskResponseHeaders,
      content: {
        "application/json": { schema: PersonalTaxThresholdResponseSchema },
      },
    },
    400: {
      description: "The request body is not valid JSON.",
      headers: professionalTaskResponseHeaders,
      content: { "application/json": { schema: PersonalTaxErrorSchema } },
    },
    401: {
      description: "The workspace key is missing, malformed, expired or revoked.",
      headers: professionalAuthenticationResponseHeaders,
      content: { "application/json": { schema: PersonalTaxErrorSchema } },
    },
    403: {
      description: "The workspace key lacks the personal-tax:assess scope.",
      headers: professionalAuthenticationResponseHeaders,
      content: { "application/json": { schema: PersonalTaxErrorSchema } },
    },
    413: {
      description: "The request body is larger than 16 KiB.",
      headers: professionalTaskResponseHeaders,
      content: { "application/json": { schema: PersonalTaxErrorSchema } },
    },
    415: {
      description: "The request body is not application/json.",
      headers: professionalTaskResponseHeaders,
      content: { "application/json": { schema: PersonalTaxErrorSchema } },
    },
    422: {
      description: "The JSON shape or domain bounds are invalid.",
      headers: professionalTaskResponseHeaders,
      content: { "application/json": { schema: PersonalTaxErrorSchema } },
    },
    500: {
      description: "An unexpected server error. Request facts are never echoed.",
      headers: professionalTaskResponseHeaders,
      content: { "application/json": { schema: PersonalTaxErrorSchema } },
    },
  },
});

export interface PersonalTaxRouteOptions {
  today?: () => string;
}

export function createPersonalTaxRoutes(options: PersonalTaxRouteOptions = {}) {
  const today = options.today ?? (() => new Date().toISOString().slice(0, 10));
  const routes = new OpenAPIHono({
    defaultHook: (result, c) => {
      if (!result.success) {
        return c.json(
          {
            error: "invalid_request",
            message: "Some personal-tax threshold facts need fixing before assessment.",
            requestId: c.get("requestId") ?? "unavailable",
            issues: result.error.issues.map((issue) => ({
              path: issue.path.join("."),
              code: issue.code,
              message: issue.message,
            })),
            nextActions: validationRecoveryActions,
          },
          422,
        );
      }
    },
  });

  routes.openapi(assessThresholdsRoute, (c) => {
    const input = c.req.valid("json") as ThresholdInteractionInput;
    try {
      const assessment = assessThresholdInteractions(input);
      return c.json(
        {
          ...assessment,
          trust: {
            method: "deterministic" as const,
            requestHash: requestHash(input, assessment.ruleset.version),
            evaluatedOn: today(),
            storesRequestFacts: false as const,
            usedForTraining: false as const,
            scopeCaveat:
              "Covers UK-wide ANI thresholds (Personal Allowance taper, HICBC single unchanged period, Tax-Free Childcare income condition only). Does not compute Scottish or rUK total income tax due, part-year HICBC splits, or non-income Tax-Free Childcare eligibility conditions.",
          },
        },
        200,
      );
    } catch (error) {
      return c.json(
        {
          error: "invalid_request",
          message:
            error instanceof Error
              ? error.message
              : "Supplied threshold facts are outside the supported bounds.",
          requestId: c.get("requestId") ?? "unavailable",
          nextActions: validationRecoveryActions,
        },
        422,
      );
    }
  });

  return routes;
}

export const personalTaxRoutes = createPersonalTaxRoutes();
