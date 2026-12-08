import { createHash } from "node:crypto";
import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import {
  VAT_MONEY_CONTRACT,
  calculateVATReturnTotals,
  validateVATReturnData,
  type VATReturnData,
} from "@taxsorted/engine/uk/vat";
import {
  professionalAuthenticationResponseHeaders,
  professionalTaskResponseHeaders,
} from "../professional-tools-contract.js";
import { vatValidationRequestExample } from "../professional-tools-examples.js";

export const VatValidationRequestSchema = z
  .object({
    periodKey: z.string().min(1).max(8).openapi({
      description: "HMRC VAT obligation periodKey (1 to 8 characters).",
      example: "24A1",
    }),
    vatDueSales: z.number().finite().openapi({
      description: "Box 1: VAT due in the period on sales and other outputs (GBP, max 2dp).",
      example: 1250.4,
    }),
    vatDueAcquisitions: z.number().finite().openapi({
      description:
        "Box 2: VAT due in the period on acquisitions of goods made in Northern Ireland from EU Member States (GBP, max 2dp).",
      example: 0,
    }),
    totalVatDue: z.number().finite().openapi({
      description: "Box 3: Total VAT due (must equal Box 1 + Box 2 in exact integer pence).",
      example: 1250.4,
    }),
    vatReclaimedCurrPeriod: z.number().finite().openapi({
      description: "Box 4: VAT reclaimed in the period on purchases and other inputs (GBP, max 2dp).",
      example: 420.15,
    }),
    netVatDue: z.number().finite().openapi({
      description:
        "Box 5: Net VAT to pay to HMRC or reclaim (must equal |Box 3 - Box 4| in exact integer pence).",
      example: 830.25,
    }),
    totalValueSalesExVAT: z.number().finite().openapi({
      description: "Box 6: Total value of sales and all other outputs excluding any VAT (whole GBP).",
      example: 6252,
    }),
    totalValuePurchasesExVAT: z.number().finite().openapi({
      description: "Box 7: Total value of purchases and all other inputs excluding any VAT (whole GBP).",
      example: 2101,
    }),
    totalValueGoodsSuppliedExVAT: z.number().finite().openapi({
      description:
        "Box 8: Total value of dispatches of goods and related costs excluding VAT from Northern Ireland to EU Member States (whole GBP).",
      example: 0,
    }),
    totalAcquisitionsExVAT: z.number().finite().openapi({
      description:
        "Box 9: Total value of acquisitions of goods and related costs excluding VAT in Northern Ireland from EU Member States (whole GBP).",
      example: 0,
    }),
    finalised: z.boolean().openapi({
      description: "Whether the taxpayer has confirmed the HMRC declaration.",
      example: true,
    }),
  })
  .strict()
  .openapi("VatValidationRequest");

const VatValidationResponseSchema = z
  .object({
    schema: z.literal("taxsorted.uk.vat-validation/1"),
    status: z.enum(["valid", "invalid"]),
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
    contract: z.object({
      currency: z.literal("GBP"),
      decimalBoxesAllowsNegative: z.literal(false),
      wholePoundBoxesAllowsNegative: z.literal(false),
    }),
    trust: z.object({
      method: z.literal("deterministic"),
      requestHash: z.string().regex(/^sha256:[0-9a-f]{64}$/),
      evaluatedOn: z.iso.date(),
      storesRequestFacts: z.literal(false),
      usedForTraining: z.literal(false),
      submitsToHmrc: z.literal(false),
      scopeCaveat: z.string(),
    }),
  })
  .openapi("VatValidationResponse");

const VatValidationErrorSchema = z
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
  .openapi("VatValidationError");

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

function requestHash(input: VATReturnData): string {
  const body = canonicalJson({ input, contract: "uk.vat.return-validation/1" });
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
      "Inspect VatValidationRequest (HMRC MTD VAT v1.0 9-box contract; non-negative integer-pence arithmetic).",
  },
  {
    id: "inspect-agent-tool-catalog",
    method: "GET" as const,
    href: "/v1/agent/tools",
    accepts: ["application/json"],
    description:
      "Read the Draft 2020-12 input schema and validated example for taxsorted_uk_vat_return_validate.",
  },
];

const validateVatRoute = createRoute({
  method: "post",
  path: "/validations",
  "x-taxsorted-required-workspace-scopes": ["vat:validate"],
  "x-taxsorted-retry": {
    applicationOrExternalStateChange: false,
    duplicateRequestStateEffect: "none",
    byteStabilityGuaranteedAcrossTime: false,
    compareWhenRepeating: ["request hash", "evaluatedOn"],
  },
  operationId: "validateUkVatReturn",
  summary: "Validate a UK 9-box MTD VAT return payload",
  description:
    "Stateless exact-integer-pence validation of a UK MTD VAT return payload (Boxes 1–9 and periodKey), verifying cross-box arithmetic (Box 3 = Box 1 + Box 2, Box 5 = |Box 3 - Box 4|), HMRC precision limits, and declaration state. Does not submit to HMRC or store figures.",
  tags: ["UK VAT"],
  security: [{ WorkspaceKey: [] }],
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: VatValidationRequestSchema,
          example: vatValidationRequestExample,
        },
      },
    },
  },
  responses: {
    200: {
      description:
        "Deterministic 9-box validation outcome and exact derived Box 3 / Box 5 totals.",
      headers: professionalTaskResponseHeaders,
      content: {
        "application/json": { schema: VatValidationResponseSchema },
      },
    },
    400: {
      description: "The request body is not valid JSON.",
      headers: professionalTaskResponseHeaders,
      content: { "application/json": { schema: VatValidationErrorSchema } },
    },
    401: {
      description: "The workspace key is missing, malformed, expired or revoked.",
      headers: professionalAuthenticationResponseHeaders,
      content: { "application/json": { schema: VatValidationErrorSchema } },
    },
    403: {
      description: "The workspace key lacks the vat:validate scope.",
      headers: professionalAuthenticationResponseHeaders,
      content: { "application/json": { schema: VatValidationErrorSchema } },
    },
    413: {
      description: "The request body is larger than 16 KiB.",
      headers: professionalTaskResponseHeaders,
      content: { "application/json": { schema: VatValidationErrorSchema } },
    },
    415: {
      description: "The request body is not application/json.",
      headers: professionalTaskResponseHeaders,
      content: { "application/json": { schema: VatValidationErrorSchema } },
    },
    422: {
      description: "The JSON shape does not match VatValidationRequest.",
      headers: professionalTaskResponseHeaders,
      content: { "application/json": { schema: VatValidationErrorSchema } },
    },
    500: {
      description: "An unexpected server error. Request facts are never echoed.",
      headers: professionalTaskResponseHeaders,
      content: { "application/json": { schema: VatValidationErrorSchema } },
    },
  },
});

export interface VatValidationRouteOptions {
  today?: () => string;
}

export function createVatValidationRoutes(
  options: VatValidationRouteOptions = {},
) {
  const today = options.today ?? (() => new Date().toISOString().slice(0, 10));
  const routes = new OpenAPIHono({
    defaultHook: (result, c) => {
      if (!result.success) {
        return c.json(
          {
            error: "invalid_request",
            message: "Some VAT return fields need fixing before validation.",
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

  routes.openapi(validateVatRoute, (c) => {
    const input = c.req.valid("json") as VATReturnData;
    const validation = validateVATReturnData(input);
    const derivedTotals = calculateVATReturnTotals(input);

    return c.json(
      {
        schema: "taxsorted.uk.vat-validation/1" as const,
        status: validation.valid ? ("valid" as const) : ("invalid" as const),
        valid: validation.valid,
        errors: validation.errors,
        derivedTotals,
        contract: {
          currency: VAT_MONEY_CONTRACT.currency,
          decimalBoxesAllowsNegative:
            VAT_MONEY_CONTRACT.decimalBoxes.allowsNegative,
          wholePoundBoxesAllowsNegative:
            VAT_MONEY_CONTRACT.wholePoundBoxes.allowsNegative,
        },
        trust: {
          method: "deterministic" as const,
          requestHash: requestHash(input),
          evaluatedOn: today(),
          storesRequestFacts: false as const,
          usedForTraining: false as const,
          submitsToHmrc: false as const,
          scopeCaveat:
            "Validates HMRC VAT (MTD) v1.0 box arithmetic, precision limits, non-negative bounds, and declaration state. Does not verify underlying bookkeeping accuracy, VAT registration status, or transmit figures to HMRC.",
        },
      },
      200,
    );
  });

  return routes;
}

export const vatValidationRoutes = createVatValidationRoutes();
