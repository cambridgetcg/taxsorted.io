import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import {
  API_PLANS,
  COMMERCIAL_ENGINE_EDITIONS,
  OPERATING_ENTITY,
  PAYG_CALL_PRICE_PENCE,
  processStripeWebhookEvent,
  verifyStripeWebhookSignature,
  type BillingEnvironment,
  type BillingSql,
  type CheckoutIntakeMode,
  type StripeWebhookEventEnvelope,
} from "../api-billing.js";
import {
  canonicalJson,
  ifNoneMatchMatches,
  representationEtag,
} from "../open-data.js";

export const apiPlansPath = "/v1/api-plans";
export const stripeWebhookPath = "/v1/webhooks/stripe";

const ApiPlanSchema = z.object({
  code: z.enum(["sandbox", "payg", "builder", "platform", "commercial_engine"]),
  name: z.string(),
  audience: z.string(),
  monthlyPricePence: z.number().int().nonnegative().nullable(),
  annualPricePence: z.number().int().nonnegative().nullable(),
  monthlyLiveQuota: z.number().int().nonnegative().nullable(),
  testModeUnlimited: z.literal(true),
  overageBehavior: z.enum([
    "hard_stop_429",
    "prepaid_credits_hard_stop_0p",
    "hard_stop_429_unless_prepaid_credits",
    "annual_commercial_invoice",
  ]),
  includedScopes: z.array(z.string()).min(1),
  highlights: z.array(z.string()).min(1),
});

const CommercialEngineEditionSchema = z.object({
  id: z.enum(["uk-single-module", "uk-full-suite", "multi-jurisdiction-oem"]),
  name: z.string(),
  annualPriceGbpRange: z.string(),
  licensingModel: z.literal("non-agpl-commercial-dual-license"),
  includes: z.array(z.string()).min(1),
});

export const ApiPlansResponseSchema = z
  .object({
    schema: z.literal("taxsorted.api-plans/1"),
    decisionId: z.literal("G3-A"),
    reviewedOn: z.literal("2026-12-08"),
    operatingEntity: z.object({
      name: z.literal("Mindicraft Limited"),
      jurisdiction: z.literal("England & Wales"),
      companyNumber: z.literal("13782045"),
      currency: z.literal("GBP"),
      vatStatus: z.string(),
    }),
    runtimeStatus: z.object({
      checkoutIntake: z.enum(["closed", "test", "live"]),
      publicSelfServiceCheckoutLive: z.boolean(),
      billingRail: z.literal("Stripe"),
      statement: z.string(),
    }),
    commonsGuarantee: z.object({
      consumerWebPriceGbp: z.literal(0),
      desktopLocalAppPriceGbp: z.literal(0),
      publicOpenDataApiPriceGbp: z.literal(0),
      statement: z.string(),
    }),
    nonBillableGuarantees: z.array(z.string()).min(1),
    paygPerCallPricePence: z.record(z.string(), z.number().int().positive()),
    plans: z.array(ApiPlanSchema).min(1),
    commercialEngineDualLicenses: z
      .array(CommercialEngineEditionSchema)
      .min(1),
    nextActions: z.array(
      z.object({
        id: z.string(),
        method: z.literal("GET"),
        href: z.string(),
        accepts: z.array(z.string()),
        description: z.string(),
      }),
    ),
  })
  .openapi("ApiPlansCatalog");

const getApiPlansRoute = createRoute({
  method: "get",
  path: "/",
  operationId: "getTaxSortedApiPlans",
  summary:
    "Read TaxSorted commercial API plans, prepaid credit rates, and commercial engine dual-licensing terms",
  description:
    "Public, sessionless plan catalogue governed by the G3-A Money-Boundary Addendum (2026-12-08). Reports honest runtime checkout availability (closed until live activation), permanent £0 consumer commons guarantees, non-billable failure rules, and Mindicraft Limited commercial dual-license tiers.",
  tags: ["UK professional tools"],
  security: [],
  responses: {
    200: {
      description: "The current API plan and commercial licensing catalogue.",
      content: { "application/json": { schema: ApiPlansResponseSchema } },
    },
    304: {
      description: "Not modified (matching ETag in If-None-Match).",
    },
  },
});

export interface ApiPlansRouteOptions {
  checkoutIntake?: CheckoutIntakeMode;
}

export function buildApiPlansCatalog(
  checkoutIntake: CheckoutIntakeMode = "closed",
) {
  const isLive = checkoutIntake === "live";
  return ApiPlansResponseSchema.parse({
    schema: "taxsorted.api-plans/1",
    decisionId: "G3-A",
    reviewedOn: "2026-12-08",
    operatingEntity: OPERATING_ENTITY,
    runtimeStatus: {
      checkoutIntake,
      publicSelfServiceCheckoutLive: isLive,
      billingRail: "Stripe",
      statement:
        checkoutIntake === "closed"
          ? "Paid Stripe checkout and self-service paid key upgrades are currently closed while final G3-A operational gates are verified. Public open-data endpoints and consumer tools remain £0."
          : checkoutIntake === "test"
            ? "Stripe billing is open in test mode only for operator rehearsal. No live charges are accepted."
            : "Live GBP Stripe checkout is open under Mindicraft Limited (company no. 13782045) for workspace API plans and prepaid credits.",
    },
    commonsGuarantee: {
      consumerWebPriceGbp: 0,
      desktopLocalAppPriceGbp: 0,
      publicOpenDataApiPriceGbp: 0,
      statement:
        "Consumer web tools, TaxSorted Local, guides, primary-law citations, and public read/open-data APIs remain £0 forever. Money never steers a tax answer.",
    },
    nonBillableGuarantees: [
      "Test-mode workspace keys (ts_test_*) are never billed.",
      "4xx input/authentication errors and 5xx server errors are never billed.",
      "TaxSorted's own overdue-source stop (source_review_required) is never billed.",
      "Only completed 2xx deterministic evaluations on live keys (including explicit needs_review stops with missing facts and citations) count as billable calls.",
      "Prepaid integer-pence credits hard-stop at 0p; subscriptions default to a clean 429 quota_exceeded stop with zero silent runaway overages.",
    ],
    paygPerCallPricePence: { ...PAYG_CALL_PRICE_PENCE },
    plans: API_PLANS.map((plan) => ({
      ...plan,
      includedScopes: [...plan.includedScopes],
      highlights: [...plan.highlights],
    })),
    commercialEngineDualLicenses: COMMERCIAL_ENGINE_EDITIONS.map((edition) => ({
      ...edition,
      includes: [...edition.includes],
    })),
    nextActions: [
      {
        id: "inspect-agent-tools",
        method: "GET",
        href: "/v1/agent/tools",
        accepts: ["application/json"],
        description:
          "Read the self-describing tool catalog, Draft 2020-12 input schemas, and synthetic request examples.",
      },
      {
        id: "inspect-professional-tools",
        method: "GET",
        href: "/v1/uk/professional-tools",
        accepts: ["application/json"],
        description:
          "Read the bounded professional-tools contract, required scopes, and caller matter-file retention duties.",
      },
      {
        id: "inspect-professional-openapi",
        method: "GET",
        href: "/openapi/professional-tools-uk.json",
        accepts: [
          "application/vnd.oai.openapi+json;version=3.1",
          "application/json",
        ],
        description:
          "Inspect the OpenAPI 3.1 contract for all authenticated UK computation endpoints.",
      },
    ],
  });
}

export function createApiPlansRoutes(options: ApiPlansRouteOptions = {}) {
  const routes = new OpenAPIHono();
  const payload = buildApiPlansCatalog(options.checkoutIntake ?? "closed");
  const bytes = canonicalJson(payload);
  const etag = representationEtag(bytes);

  routes.openapi(getApiPlansRoute, (c) => {
    c.header("Cache-Control", "public, max-age=300");
    c.header("ETag", etag);
    c.header("X-Schema-Version", "taxsorted.api-plans/1");
    c.header(
      "Link",
      '</openapi/professional-tools-uk.json>; rel="service-desc"; type="application/vnd.oai.openapi+json;version=3.1"',
    );
    if (ifNoneMatchMatches(c.req.header("If-None-Match"), etag)) {
      return c.body(null, 304);
    }
    return c.json(payload, 200);
  });

  return routes;
}

export interface StripeWebhookRouteOptions {
  checkoutIntake: CheckoutIntakeMode;
  environment: BillingEnvironment;
  webhookSecret: string;
  database: BillingSql;
  nowSeconds?: () => number;
}

/**
 * Raw-body Stripe webhook endpoint. Mounted strictly outside browser-session
 * middleware so Stripe deliveries never touch sessions or cookies, and fails
 * closed with 503 whenever billing intake is closed or unconfigured.
 */
export function createStripeWebhookRoutes(options: StripeWebhookRouteOptions) {
  const routes = new OpenAPIHono();

  routes.post("/", async (c) => {
    c.header("Cache-Control", "no-store");
    const requestId = c.get("requestId") ?? "unavailable";

    if (options.checkoutIntake === "closed" || !options.webhookSecret) {
      return c.json(
        {
          error: "billing_checkout_closed",
          message:
            "Stripe webhook intake is closed in this environment.",
          requestId,
        },
        503,
      );
    }

    const rawBody = await c.req.text();
    const verification = verifyStripeWebhookSignature({
      rawBody,
      signatureHeader: c.req.header("Stripe-Signature"),
      webhookSecret: options.webhookSecret,
      nowSeconds: options.nowSeconds?.(),
    });
    if (!verification.valid) {
      return c.json(
        {
          error: "invalid_stripe_signature",
          message: "Stripe webhook signature verification failed.",
          reason: verification.reason,
          requestId,
        },
        400,
      );
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      return c.json(
        {
          error: "invalid_json",
          message: "Stripe webhook body must be valid JSON.",
          requestId,
        },
        400,
      );
    }

    const envelope = parsed as Partial<StripeWebhookEventEnvelope>;
    if (
      !envelope ||
      typeof envelope.id !== "string" ||
      typeof envelope.type !== "string" ||
      typeof envelope.livemode !== "boolean" ||
      !envelope.data ||
      typeof envelope.data !== "object" ||
      !envelope.data.object ||
      typeof envelope.data.object !== "object"
    ) {
      return c.json(
        {
          error: "invalid_stripe_event",
          message: "Stripe webhook payload is missing required event fields.",
          requestId,
        },
        400,
      );
    }

    const result = await processStripeWebhookEvent(
      options.database,
      envelope as StripeWebhookEventEnvelope,
      options.environment,
    );

    if (result.status === "environment_mismatch") {
      return c.json(
        {
          error: "stripe_environment_mismatch",
          message:
            "Stripe event livemode does not match the configured billing environment.",
          requestId,
        },
        400,
      );
    }

    return c.json(
      {
        received: true,
        status: result.status,
        eventId: result.eventId,
        eventType: result.eventType,
        requestId,
      },
      200,
    );
  });

  return routes;
}
