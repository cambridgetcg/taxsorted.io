import { createHash } from "node:crypto";
import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import {
  VAT_MONEY_CONTRACT,
  calculateVATReturnTotals,
  validateVATReturnData,
  type VATReturnData,
} from "@taxsorted/engine/uk/vat";
import { vatReturnValidateRequestExample } from "../professional-tools-examples.js";
import {
  developerConsoleUrl,
  professionalAuthenticationResponseHeaders,
  professionalTaskResponseHeaders,
} from "../professional-tools-contract.js";

// Keep wire numbers comfortably above HMRC's £9,999,999,999,999.99 limit so
// domain-range failures return structured 200 { valid: false, errors } while
// preventing IEEE-754 integer-pence overflow during totals derivation.
const WIRE_NUMBER_BOUND = 20_000_000_000_000;

const WireBoxNumber = z
  .number()
  .finite()
  .min(-WIRE_NUMBER_BOUND)
  .max(WIRE_NUMBER_BOUND);

export const VatReturnValidateRequestSchema = z
  .object({
    periodKey: z.string().max(64).openapi({
      description: "HMRC VAT return periodKey (1–8 characters for a valid submission).",
      example: "26A1",
    }),
    vatDueSales: WireBoxNumber.openapi({
      description: "Box 1: VAT due in the period on sales and other outputs (decimal GBP pounds, max 2dp).",
      example: 1200.5,
    }),
    vatDueAcquisitions: WireBoxNumber.openapi({
      description: "Box 2: VAT due in the period on acquisitions of goods from Northern Ireland / EU (decimal GBP pounds, max 2dp).",
      example: 0,
    }),
    totalVatDue: WireBoxNumber.openapi({
      description: "Box 3: Total VAT due (must equal Box 1 + Box 2 in exact integer pence).",
      example: 1200.5,
    }),
    vatReclaimedCurrPeriod: WireBoxNumber.openapi({
      description: "Box 4: VAT reclaimed in the period on purchases and other inputs (decimal GBP pounds, max 2dp).",
      example: 450.25,
    }),
    netVatDue: WireBoxNumber.openapi({
      description: "Box 5: Net VAT to pay to HMRC or reclaim (must equal |Box 3 - Box 4| in exact integer pence).",
      example: 750.25,
    }),
    totalValueSalesExVAT: WireBoxNumber.openapi({
      description: "Box 6: Total value of sales and all other outputs excluding any VAT (whole GBP pounds).",
      example: 6003,
    }),
    totalValuePurchasesExVAT: WireBoxNumber.openapi({
      description: "Box 7: Total value of purchases and all other inputs excluding any VAT (whole GBP pounds).",
      example: 2251,
    }),
    totalValueGoodsSuppliedExVAT: WireBoxNumber.openapi({
      description: "Box 8: Total value of dispatches of goods and related costs excluding VAT (whole GBP pounds).",
      example: 0,
    }),
    totalAcquisitionsExVAT: WireBoxNumber.openapi({
      description: "Box 9: Total value of acquisitions of goods and related costs excluding VAT (whole GBP pounds).",
      example: 0,
    }),
    finalised: z.boolean().openapi({
      description: "Caller's declaration confirming the 9-box VAT return is finalised before HMRC submission.",
      example: true,
    }),
  })
  .strict()
  .openapi("VatReturnValidateRequest");

const VatReturnValidateResponseSchema = z
  .object({
    schema: z.literal("taxsorted.uk.vat-validate/1"),
    valid: z.boolean(),
    errors: z.array(
      z.object({
        field: z.string(),
        message: z.string(),
      }),
    ),
    derivedTotals: z.object({
      totalVatDue: z.number(),
      netVatDue: z.number(),
    }),
    matchesDerivedTotals: z.boolean(),
    moneyContract: z.object({
      currency: z.literal("GBP"),
      decimalBoxes: z.object({
        representation: z.literal("decimal_pounds_max_2dp"),
        minPounds: z.number(),
        maxVatPounds: z.number(),
        maxVatPence: z.number(),
        maxNetVatPounds: z.number(),
        maxNetVatPence: z.number(),
        allowsNegative: z.literal(false),
      }),
      wholePoundBoxes: z.object({
        representation: z.literal("whole_pounds_integer"),
        minPounds: z.number(),
        maxPounds: z.number(),
        allowsNegative: z.literal(false),
      }),
      periodKey: z.object({
        minLength: z.number().int().positive(),
        maxLength: z.number().int().positive(),
      }),
    }),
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
  .openapi("VatReturnValidateResponse");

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
  .openapi("VatValidateError");

const validateRoute = createRoute({
  method: "post",
  path: "/validate",
  "x-taxsorted-required-workspace-scopes": ["vat:validate"],
  "x-taxsorted-retry": {
    applicationOrExternalStateChange: false,
    duplicateRequestStateEffect: "none",
    byteStabilityGuaranteedAcrossTime: false,
    compareWhenRepeating: [
      "request hash",
      "server evaluation date",
      "moneyContract",
    ],
  },
  operationId: "validateUkVatReturn",
  summary: "Validate a 9-box UK VAT return against HMRC's exact integer-pence contract",
  description:
    "Pure, stateless validation of a 9-box HMRC VAT (MTD) v1.0 return payload. Checks decimal bounds (Boxes 1–5), whole-pound integer rules (Boxes 6–9), exact integer-pence cross-box reconciliation (Box 3 = Box 1 + Box 2; Box 5 = |Box 3 - Box 4|), periodKey length and finalised declaration without storing facts or contacting HMRC.",
  tags: ["UK VAT validation"],
  security: [{ WorkspaceKey: [] }],
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: VatReturnValidateRequestSchema,
          example: vatReturnValidateRequestExample,
        },
      },
    },
  },
  responses: {
    200: {
      description: "Validation verdict (`valid: true` or `valid: false` with structured field errors and derived Box 3 / Box 5 totals).",
      headers: professionalTaskResponseHeaders,
      content: {
        "application/json": { schema: VatReturnValidateResponseSchema },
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
      description: "The workspace key lacks the vat:validate scope.",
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
      description: "The JSON payload is missing required fields or contains non-numeric / unexpected properties.",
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

function requestHash(input: VATReturnData): string {
  const body = canonicalJson({ schema: "taxsorted.uk.vat-validate/1", input });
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
      "Inspect VatReturnValidateRequest (HMRC 9-box wire pounds: decimal pounds max 2dp for Boxes 1–5; whole pounds for Boxes 6–9).",
  },
  {
    id: "inspect-agent-tool-catalog",
    method: "GET" as const,
    href: "/v1/agent/tools",
    accepts: ["application/json"],
    description:
      "Read the Draft 2020-12 input schema and a validated synthetic request example for taxsorted_uk_vat_validate.",
  },
];

export interface VatValidateRouteOptions {
  today?: () => string;
}

export function createVatValidateRoutes(options: VatValidateRouteOptions = {}) {
  const today = options.today ?? utcToday;
  const routes = new OpenAPIHono({
    defaultHook: (result, c) => {
      if (!result.success) {
        return c.json(
          {
            error: "invalid_request",
            message: "Send a complete 9-box UK VAT return object to validate.",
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

  routes.openapi(validateRoute, (c) => {
    const input = c.req.valid("json") as VATReturnData;
    const validation = validateVATReturnData(input);
    const derivedTotals = calculateVATReturnTotals(input);
    const matchesDerivedTotals =
      derivedTotals.totalVatDue === input.totalVatDue &&
      derivedTotals.netVatDue === input.netVatDue;

    return c.json(
      {
        schema: "taxsorted.uk.vat-validate/1" as const,
        valid: validation.valid,
        errors: validation.errors,
        derivedTotals,
        matchesDerivedTotals,
        moneyContract: VAT_MONEY_CONTRACT,
        trust: {
          method: "deterministic" as const,
          requestHash: requestHash(input),
          evaluatedOn: today(),
        },
        dataUse: {
          stored: false as const,
          retention:
            "Request facts and validation verdict are not written to application storage and are never sent to HMRC.",
          usedForTraining: false as const,
        },
      },
      200,
    );
  });

  return routes;
}

export const vatValidateRoutes = createVatValidateRoutes();
