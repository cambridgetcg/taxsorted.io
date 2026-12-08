import { createHash } from "node:crypto";
import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import {
  UK_PERSONAL_2026_27,
  assessThresholdInteractions,
  type ThresholdInteractionInput,
} from "@taxsorted/engine/uk/personal";
import { personalTaxThresholdsRequestExample } from "../professional-tools-examples.js";
import {
  developerConsoleUrl,
  professionalAuthenticationResponseHeaders,
  professionalTaskResponseHeaders,
} from "../professional-tools-contract.js";

const MAX_PENCE = 1_000_000_000_000; // £10bn — safe under ×5 quarter-pence scaling
const MAX_QUARTER_PENCE = MAX_PENCE * 4;
const MAX_TRADE_UNION_ADD_BACK_PENCE =
  UK_PERSONAL_2026_27.adjustedNetIncomeTradeUnionPoliceAddBackMaximum * 100;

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
        .max(MAX_PENCE)
        .openapi({
          description:
            "Whole-pence Adjusted Net Income for the partner when no sub-penny gross-up precision is needed.",
          example: 5_500_000,
        }),
    })
    .strict(),
  z
    .object({
      status: z.literal("known"),
      adjustedNetIncomeQuarterPence: z
        .number()
        .int()
        .nonnegative()
        .max(MAX_QUARTER_PENCE)
        .openapi({
          description:
            "Exact scaled Adjusted Net Income in quarter-pence (pipe directly from amountQuarterPence to avoid boundary drift).",
          example: 22_000_000,
        }),
    })
    .strict(),
]);

export const PersonalTaxThresholdsRequestSchema = z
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
          .max(MAX_PENCE)
          .optional()
          .openapi({
            description:
              "Total taxable income in integer pence before Personal Allowance and ANI adjustments. Omit to leave ANI unassessed (never pass zero for an unknown income).",
            example: 10_500_000,
          }),
        netIncomeDeductionsPence: z
          .number()
          .int()
          .nonnegative()
          .max(MAX_PENCE)
          .optional()
          .openapi({
            description:
              "Qualifying net-income reliefs (such as trading losses or gross pension contributions) in integer pence.",
          }),
        reliefAtSourcePensionContributionsNetPence: z
          .number()
          .int()
          .nonnegative()
          .max(MAX_PENCE)
          .optional()
          .openapi({
            description:
              "Net relief-at-source pension payment that left the bank, in integer pence; grossed up at 20% using exact quarter-pence arithmetic.",
            example: 400_000,
          }),
        giftAidDonationsNetPence: z
          .number()
          .int()
          .nonnegative()
          .max(MAX_PENCE)
          .optional()
          .openapi({
            description:
              "Net Gift Aid donation that left the bank, in integer pence; grossed up at 20% using exact quarter-pence arithmetic.",
          }),
        tradeUnionOrPoliceReliefAddBackPence: z
          .number()
          .int()
          .nonnegative()
          .max(MAX_TRADE_UNION_ADD_BACK_PENCE)
          .optional()
          .openapi({
            description:
              "Step 4 HMRC ANI add-back for qualifying trade union or police payments (max £100 / 10,000 pence).",
          }),
      })
      .strict(),
    hicbcPartner: KnownPartnerIncomeSchema.openapi({
      description:
        "High Income Child Benefit Charge partner status under ITEPA 2003 s 681G for one unchanged assessment period.",
    }),
    taxFreeChildcarePartner: KnownPartnerIncomeSchema.openapi({
      description:
        "Tax-Free Childcare partner status under Childcare Payments (Eligibility) Regulations 2015 reg 3.",
    }),
    annualChildBenefitPence: z
      .number()
      .int()
      .nonnegative()
      .max(100_000_000)
      .optional()
      .openapi({
        description:
          "Child Benefit received in integer pence for the unchanged HICBC period. Omit to leave HICBC unassessed; pass 0 for a full-period opt-out.",
        example: 143_365,
      }),
    childBenefitClaimant: z
      .enum(["individual", "partner"])
      .optional()
      .openapi({
        description:
          "Needed only when individual and HICBC partner have identical Adjusted Net Income above £60,000.",
      }),
    taxFreeChildcareChildren: z
      .object({
        ordinary: z.number().int().nonnegative().max(50),
        disabled: z.number().int().nonnegative().max(50),
      })
      .strict()
      .optional()
      .openapi({
        description:
          "Mutually exclusive counts of children checked for Tax-Free Childcare income-test exposure. Omit to leave unassessed.",
        example: { ordinary: 1, disabled: 0 },
      }),
  })
  .strict()
  .openapi("PersonalTaxThresholdsRequest");

const PersonalTaxThresholdsResponseSchema = z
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
      liableAdjustedNetIncomeQuarterPence: z.number().int().nonnegative().nullable(),
      chargePercent: z.number().int().min(0).max(100).nullable(),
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
      incomeLimitPence: z.number().int().positive(),
      individualOverByPence: z.number().int().nonnegative().nullable(),
      partnerOverByPence: z.number().int().nonnegative().nullable(),
      individualOverByQuarterPence: z.number().int().nonnegative().nullable(),
      partnerOverByQuarterPence: z.number().int().nonnegative().nullable(),
      potentialAnnualTopUpPence: z.number().int().nonnegative().nullable(),
      missingFacts: z.array(z.string()),
      fullEligibilityDetermined: z.literal(false),
    }),
    sources: z.record(z.string(), z.url()),
    trust: z.object({
      method: z.literal("deterministic"),
      requestHash: z.string().regex(/^sha256:[0-9a-f]{64}$/),
      evaluatedOn: z.iso.date(),
    }),
    dataUse: z.object({
      stored: z.literal(false),
      retention: z.string(),
      usedForTraining: z.literal(false),
    }),
  })
  .openapi("PersonalTaxThresholdsResponse");

const ErrorSchema = z
  .object({
    error: z.string(),
    message: z.string(),
    requestId: z.string().optional(),
    requiredScope: z.string().optional(),
    pricing: z
      .object({
        currency: z.literal("GBP"),
        sandboxFreeMonthlyLiveCalls: z.number().int().positive(),
        sandboxFreeMonthlyTestCalls: z.number().int().positive(),
        paygUnitPricePence: z.number().int().positive().optional(),
        consoleUrl: z.string().url(),
      })
      .optional(),
    access: z
      .object({
        availability: z.literal("self-service-sandbox-and-paid"),
        publicSelfServiceKeyProvisioning: z.literal(true),
        selfServiceConsoleUrl: z.literal(developerConsoleUrl),
        confidentialAccessRequestIntake: z.literal(false),
        browserAccountProvidesWorkspaceKey: z.literal(false),
        workspaceKeyIdentifiesCallingWorkspace: z.literal(true),
        requestFactsMayBePersonalData: z.literal(true),
      })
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
    issues: z
      .array(z.object({ path: z.string(), code: z.string(), message: z.string() }))
      .optional(),
  })
  .passthrough()
  .openapi("PersonalTaxThresholdsError");

const assessThresholdsRoute = createRoute({
  method: "post",
  path: "/thresholds",
  "x-taxsorted-required-workspace-scopes": ["personal-tax:assess"],
  "x-taxsorted-retry": {
    applicationOrExternalStateChange: false,
    duplicateRequestStateEffect: "none",
    byteStabilityGuaranteedAcrossTime: false,
    compareWhenRepeating: [
      "request hash",
      "server evaluation date",
      "ruleset version",
      "source links",
    ],
  },
  operationId: "assessPersonalTaxThresholds",
  summary: "Assess 2026/27 UK Adjusted Net Income, Personal Allowance, HICBC and Tax-Free Childcare thresholds",
  description:
    "Deterministic quarter-pence assessment of 2026/27 UK Adjusted Net Income, the £100k–£125,140 Personal Allowance taper, the £60k–£80k High Income Child Benefit Charge (including partner comparison) and the £100k Tax-Free Childcare statutory income condition. Missing facts remain needs-facts and are never coerced to zero.",
  tags: ["UK personal tax thresholds"],
  security: [{ WorkspaceKey: [] }],
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: PersonalTaxThresholdsRequestSchema,
          example: personalTaxThresholdsRequestExample,
        },
      },
    },
  },
  responses: {
    200: {
      description: "Deterministic threshold-interaction assessment with quarter-pence precision and GOV.UK/legislation sources.",
      headers: professionalTaskResponseHeaders,
      content: {
        "application/json": { schema: PersonalTaxThresholdsResponseSchema },
      },
    },
    400: {
      description: "Malformed JSON or duplicate object keys.",
      headers: professionalTaskResponseHeaders,
      content: { "application/json": { schema: ErrorSchema } },
    },
    401: {
      description: "Missing, malformed, expired or revoked workspace key.",
      headers: professionalAuthenticationResponseHeaders,
      content: { "application/json": { schema: ErrorSchema } },
    },
    403: {
      description: "The workspace key lacks the personal-tax:assess scope.",
      headers: professionalAuthenticationResponseHeaders,
      content: { "application/json": { schema: ErrorSchema } },
    },
    413: {
      description: "The request body is larger than 16 KiB.",
      headers: professionalTaskResponseHeaders,
      content: { "application/json": { schema: ErrorSchema } },
    },
    415: {
      description: "The request body is not application/json.",
      headers: professionalTaskResponseHeaders,
      content: { "application/json": { schema: ErrorSchema } },
    },
    422: {
      description: "The JSON facts do not match the strict request schema.",
      headers: professionalTaskResponseHeaders,
      content: { "application/json": { schema: ErrorSchema } },
    },
    429: {
      description: "Workspace rate limit, monthly included allowance, credit balance or spend cap exhausted.",
      headers: professionalTaskResponseHeaders,
      content: { "application/json": { schema: ErrorSchema } },
    },
    500: {
      description: "An unexpected server error. Request facts are never echoed.",
      headers: professionalTaskResponseHeaders,
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
      a.localeCompare(b),
    );
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function requestHash(input: ThresholdInteractionInput, rulesetVersion: string): string {
  const body = canonicalJson({ input, rulesetVersion });
  return `sha256:${createHash("sha256").update(body, "utf8").digest("hex")}`;
}

function requestIdFor(c: { get: (key: "requestId") => string }): string {
  return c.get("requestId") ?? "unavailable";
}

function utcToday(): string {
  return new Date().toISOString().slice(0, 10);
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
      'Inspect PersonalTaxThresholdsRequest (integer pence; omit unknown totalTaxableIncomePence and use status "unknown" for unknown partner income).',
  },
  {
    id: "inspect-agent-tool-catalog",
    method: "GET" as const,
    href: "/v1/agent/tools",
    accepts: ["application/json"],
    description:
      "Read the Draft 2020-12 input schema and a validated synthetic request example for taxsorted_uk_personal_tax_thresholds.",
  },
];

export interface PersonalTaxThresholdsRouteOptions {
  today?: () => string;
}

export function createPersonalTaxThresholdsRoutes(
  options: PersonalTaxThresholdsRouteOptions = {},
) {
  const today = options.today ?? utcToday;
  const routes = new OpenAPIHono({
    defaultHook: (result, c) => {
      if (!result.success) {
        return c.json(
          {
            error: "invalid_request",
            message: "Some personal-tax threshold facts need fixing before assessment.",
            requestId: requestIdFor(c),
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
      const hash = requestHash(input, assessment.ruleset.version);
      return c.json(
        {
          ...assessment,
          trust: {
            method: "deterministic" as const,
            requestHash: hash,
            evaluatedOn: today(),
          },
          dataUse: {
            stored: false as const,
            retention:
              "Request facts and generated assessment are not written to application storage.",
            usedForTraining: false as const,
          },
        },
        200,
      );
    } catch (error) {
      if (error instanceof RangeError) {
        return c.json(
          {
            error: "invalid_request",
            message: error.message,
            requestId: requestIdFor(c),
            nextActions: validationRecoveryActions,
          },
          422,
        );
      }
      throw error;
    }
  });

  return routes;
}

export const personalTaxThresholdsRoutes = createPersonalTaxThresholdsRoutes();
