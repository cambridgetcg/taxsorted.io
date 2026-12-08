// Read-only, sessionless machine tool catalog and /llms.txt orientation.
// Projects TaxSorted's existing public-read and stateless-compute endpoints
// into self-describing tool contracts derived from the live Zod schemas.

import { z } from "@hono/zod-openapi";
import { publishedJsonSchema } from "../json-schema.js";
import {
  apiWorkspacePath,
  professionalToolsOpenApiPath,
  professionalToolsPath,
} from "../professional-tools-contract.js";
import {
  mtdIncomeTaxAssessmentRequestExample,
  personalTaxThresholdRequestExample,
  sdltCalculationRequestExample,
  vatValidationRequestExample,
} from "../professional-tools-examples.js";
import { SdltCalculationRequestSchema } from "./sdlt.js";
import { MtdIncomeTaxAssessmentRequestSchema } from "./tax-expert.js";
import { PersonalTaxThresholdRequestSchema } from "./personal-tax.js";
import { VatValidationRequestSchema } from "./vat-validation.js";
import { apiPlansPath } from "./api-plans.js";

export const agentToolsPath = "/v1/agent/tools";
export const llmsTxtPath = "/llms.txt";
export const wellKnownLlmsTxtPath = "/.well-known/llms.txt";

const apiOriginDefault = "https://api.taxsorted.io";
const humanOrigin = "https://taxsorted.io";

// Validate examples against the live Zod request schemas at module load so
// tool examples can never silently drift from the runtime validators.
SdltCalculationRequestSchema.parse(sdltCalculationRequestExample);
MtdIncomeTaxAssessmentRequestSchema.parse(mtdIncomeTaxAssessmentRequestExample);
PersonalTaxThresholdRequestSchema.parse(personalTaxThresholdRequestExample);
VatValidationRequestSchema.parse(vatValidationRequestExample);

const emptyObjectJsonSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  type: "object",
  properties: {},
  additionalProperties: false,
} as const;

const sdltInputJsonSchema = publishedJsonSchema(SdltCalculationRequestSchema);
const mtdInputJsonSchema = publishedJsonSchema(
  MtdIncomeTaxAssessmentRequestSchema,
);
const personalTaxThresholdInputJsonSchema = publishedJsonSchema(
  PersonalTaxThresholdRequestSchema,
);
const vatValidationInputJsonSchema = publishedJsonSchema(
  VatValidationRequestSchema,
);

export const BothWorldsJourneySchema = z
  .object({
    id: z.string(),
    title: z.string(),
    humanHref: z.string().url(),
    machineHref: z.string().nullable(),
    machineMethod: z.enum(["GET", "POST"]).nullable(),
    mode: z.enum([
      "public-read",
      "credentialed-stateless-api",
      "browser-local-only",
      "browser-hmrc-sandbox",
    ]),
    sameEngine: z.boolean(),
    openApiSlice: z.string().nullable(),
    custodyBoundary: z.string(),
  })
  .openapi("BothWorldsJourney");

export type BothWorldsJourney = z.infer<typeof BothWorldsJourneySchema>;

export const bothWorldsJourneys: readonly BothWorldsJourney[] = [
  {
    id: "agent-doorway",
    title: "Machine doorway & tool discovery",
    humanHref: `${humanOrigin}/agents/`,
    machineHref: "/v1/wake",
    machineMethod: "GET",
    mode: "public-read",
    sameEngine: true,
    openApiSlice: "/openapi-public.json",
    custodyBoundary:
      "Public read-only orientation (/v1/wake, /v1/agent/tools, /agent.txt, /llms.txt). No account, session, cookies or writes.",
  },
  {
    id: "mtd-income-tax-readiness",
    title: "Making Tax Digital (MTD) for Income Tax readiness",
    humanHref: `${humanOrigin}/uk/tax-expert/`,
    machineHref: "/v1/uk/tax-expert/mtd-income-tax/assessments",
    machineMethod: "POST",
    mode: "credentialed-stateless-api",
    sameEngine: true,
    openApiSlice: "/openapi/tax-expert-uk.json",
    custodyBoundary:
      "Same TypeScript rule engine in browser and API. Browser runs locally with no upload; API requires a server-to-server workspace key (tax-expert:assess), stores no facts and stops on overdue sources.",
  },
  {
    id: "residential-sdlt-calculation",
    title: "Residential Stamp Duty Land Tax (England & Northern Ireland)",
    humanHref: `${humanOrigin}/services/advisers/`,
    machineHref: "/v1/uk/sdlt/calculations",
    machineMethod: "POST",
    mode: "credentialed-stateless-api",
    sameEngine: true,
    openApiSlice: professionalToolsOpenApiPath,
    custodyBoundary:
      "Stateless deterministic calculation using a server-to-server workspace key (sdlt:calculate). Stores no client records; complex, unknown or future-dated cases return needs_review.",
  },
  {
    id: "personal-tax-thresholds",
    title: "UK 2026/27 Adjusted Net Income, £100k taper, HICBC & Tax-Free Childcare income condition",
    humanHref: `${humanOrigin}/uk/personal-tax/`,
    machineHref: "/v1/uk/personal-tax/thresholds",
    machineMethod: "POST",
    mode: "credentialed-stateless-api",
    sameEngine: true,
    openApiSlice: professionalToolsOpenApiPath,
    custodyBoundary:
      "Same quarter-pence TypeScript engine in browser and API. Browser runs locally with no upload; API requires a server-to-server workspace key (personal-tax:assess), stores no facts and keeps missing income as needs-facts.",
  },
  {
    id: "uk-vat-return-validation",
    title: "UK 9-box MTD VAT return validation",
    humanHref: `${humanOrigin}/vat/`,
    machineHref: "/v1/uk/vat/validations",
    machineMethod: "POST",
    mode: "credentialed-stateless-api",
    sameEngine: true,
    openApiSlice: professionalToolsOpenApiPath,
    custodyBoundary:
      "Pure PG-05 integer-pence VAT return validation using a server-to-server workspace key (vat:validate). Stores no payload and never connects to or submits to HMRC.",
  },
  {
    id: "tax-position-passport",
    title: "Tax Position Passport (portable handover)",
    humanHref: `${humanOrigin}/passport/`,
    machineHref: "/v1/uk/tax-expert/tax-position-passport/schema",
    machineMethod: "GET",
    mode: "browser-local-only",
    sameEngine: true,
    openApiSlice: "/openapi/tax-expert-uk.json",
    custodyBoundary:
      "Generated and saved only in the user's browser; never uploaded to TaxSorted. Its JSON Schema and synthetic example are public read-only API resources.",
  },
  {
    id: "my-tax-year-and-preparation",
    title: "My tax year & annual return preparation",
    humanHref: `${humanOrigin}/prepare/`,
    machineHref: null,
    machineMethod: null,
    mode: "browser-local-only",
    sameEngine: true,
    openApiSlice: null,
    custodyBoundary:
      "Browser/desktop-local drafts for 2025-26 and 2026-27 with explicit save and encrypted backup at /backups. No server CRUD or cloud sync.",
  },
  {
    id: "money-records-and-books",
    title: "Money records & quarterly books",
    humanHref: `${humanOrigin}/books/`,
    machineHref: null,
    machineMethod: null,
    mode: "browser-local-only",
    sameEngine: true,
    openApiSlice: null,
    custodyBoundary:
      "Browser/desktop-local IndexedDB cash records and CSV intake, backed up as encrypted local files. Not exposed over workspace-key APIs.",
  },
  {
    id: "vat-return-sandbox",
    title: "VAT return preparation & HMRC sandbox rail",
    humanHref: `${humanOrigin}/vat/`,
    machineHref: null,
    machineMethod: null,
    mode: "browser-hmrc-sandbox",
    sameEngine: true,
    openApiSlice: null,
    custodyBoundary:
      "Separate passkey-authenticated browser HMRC sandbox rail; not connected to server-to-server workspace-key agent tools and not approved for production filing.",
  },
  {
    id: "why-graph-explanations",
    title: "Traversable WhyGraph explanations",
    humanHref: `${humanOrigin}/uk/tax-expert/`,
    machineHref: "/v1/why-graph",
    machineMethod: "GET",
    mode: "public-read",
    sameEngine: true,
    openApiSlice: "/openapi/why-graph.json",
    custodyBoundary:
      "Read-only structural explanation contract linking reached conclusions to facts, rules, official sources, challenge doors and explicit gaps.",
  },
  {
    id: "uk-tax-identity",
    title: "UK multi-dimensional tax identity framework",
    humanHref: `${humanOrigin}/uk/tax-identity/`,
    machineHref: "/v1/tax-identity/uk",
    machineMethod: "GET",
    mode: "public-read",
    sameEngine: true,
    openApiSlice: "/openapi/tax-identity-uk.json",
    custodyBoundary:
      "Effective-dated legal-existence, attribution, nexus, control and obligation dimensions plus synthetic worked examples. No real taxpayer intake.",
  },
  {
    id: "uk-public-decision-pathways",
    title: "UK public-decision & civic accountability pathways",
    humanHref: `${humanOrigin}/uk/politics/decisions/`,
    machineHref: "/v1/politics/uk/public-decision-pathways",
    machineMethod: "GET",
    mode: "public-read",
    sameEngine: true,
    openApiSlice: "/openapi/politics-uk.json",
    custodyBoundary:
      "Read-only general institutional pathways with dated event windows; closes under the politics bulk emergency stop. No personal profiles or rankings.",
  },
];

const ToolAnnotationsSchema = z.object({
  readOnlyHint: z.literal(true),
  destructiveHint: z.literal(false),
  idempotentHint: z.literal(true),
  openWorldHint: z.literal(false),
});

export const AgentToolDescriptorSchema = z
  .object({
    name: z.string().regex(/^[a-z][a-z0-9_]*$/u),
    title: z.string(),
    description: z.string(),
    category: z.enum([
      "discovery",
      "tax-computation",
      "tax-classification",
      "explanation",
      "reference-data",
      "credential-inspection",
    ]),
    stage: z.enum([
      "oriented",
      "mapped",
      "explained",
      "classified",
      "calculated",
    ]),
    http: z.object({
      method: z.enum(["GET", "POST"]),
      href: z.string(),
      absoluteUrl: z.string().url(),
      contentType: z.string().nullable(),
      accepts: z.array(z.string()).min(1),
      maxBodyBytes: z.number().int().positive().optional(),
    }),
    auth: z.object({
      mode: z.enum(["none", "bearer-workspace-key"]),
      requiredScope: z.string().nullable(),
      intendedClient: z.enum(["any", "server-to-server"]),
      publicSelfServiceKeyProvisioning: z.literal(false),
    }),
    annotations: ToolAnnotationsSchema,
    boundaries: z.object({
      storesInputFacts: z.literal(false),
      usedForTraining: z.literal(false),
      changesExternalState: z.literal(false),
      directIdentifiersRequested: z.literal(false),
      reviewStopsEnforced: z.boolean(),
    }),
    humanEquivalent: z.string().url(),
    openApiSlice: z.string(),
    inputSchema: z.record(z.string(), z.unknown()),
    exampleInput: z.record(z.string(), z.unknown()),
    reviewStops: z.array(z.string()),
  })
  .openapi("AgentToolDescriptor");

export const AgentToolsCatalogSchema = z
  .object({
    schema: z.literal("taxsorted.agent-tools/1"),
    service: z.object({
      name: z.literal("TaxSorted"),
      humanDoor: z.string().url(),
      wake: z.literal("/v1/wake"),
      manifest: z.literal("/agent.txt"),
      llmsTxt: z.literal("/llms.txt"),
      openApiPublic: z.literal("/openapi-public.json"),
      openApiFull: z.literal("/openapi.json"),
    }),
    conventions: z.object({
      toolAnnotationVocabulary: z.literal("mcp-annotations-compatible"),
      unknownValues: z.string(),
      moneyUnits: z.string(),
      errorRecovery: z.string(),
    }),
    boundaries: z.object({
      sessionCreated: z.literal(false),
      cookiesSet: z.literal(false),
      storesRequestFacts: z.literal(false),
      usedForTraining: z.literal(false),
      filesWithHmrc: z.literal(false),
      directIdentifiersRequested: z.literal(false),
      browserBearerAuthSupported: z.literal(false),
      statement: z.string(),
    }),
    toolCount: z.number().int().positive(),
    publicToolCount: z.number().int().nonnegative(),
    credentialedToolCount: z.number().int().nonnegative(),
    tools: z.array(AgentToolDescriptorSchema).min(1),
    bothWorlds: z.array(BothWorldsJourneySchema).min(1),
  })
  .openapi("AgentToolsCatalog");

export type AgentToolsCatalog = z.infer<typeof AgentToolsCatalogSchema>;

export function buildAgentToolsCatalog(
  apiOrigin = apiOriginDefault,
): AgentToolsCatalog {
  const origin = apiOrigin.replace(/\/+$/u, "");
  const readAnnotations = {
    readOnlyHint: true as const,
    destructiveHint: false as const,
    idempotentHint: true as const,
    openWorldHint: false as const,
  };
  const publicAuth = {
    mode: "none" as const,
    requiredScope: null,
    intendedClient: "any" as const,
    publicSelfServiceKeyProvisioning: false as const,
  };

  const tools: z.infer<typeof AgentToolDescriptorSchema>[] = [
    {
      name: "taxsorted_agent_wake",
      title: "Orient at TaxSorted (/v1/wake)",
      description:
        "One-call stateless orientation returning dataset publication states, resource handles, OpenAPI slices, safety walls, Both Worlds parity and typed next actions.",
      category: "discovery",
      stage: "oriented",
      http: {
        method: "GET",
        href: "/v1/wake",
        absoluteUrl: `${origin}/v1/wake`,
        contentType: null,
        accepts: ["application/json"],
      },
      auth: publicAuth,
      annotations: readAnnotations,
      boundaries: {
        storesInputFacts: false,
        usedForTraining: false,
        changesExternalState: false,
        directIdentifiersRequested: false,
        reviewStopsEnforced: true,
      },
      humanEquivalent: `${humanOrigin}/agents/`,
      openApiSlice: "/openapi-public.json",
      inputSchema: { ...emptyObjectJsonSchema },
      exampleInput: {},
      reviewStops: [
        "Respect dataset publicationStates and emergency stops reported by the payload.",
      ],
    },
    {
      name: "taxsorted_uk_tax_expert_capabilities",
      title: "List UK tax-expert capabilities & boundaries",
      description:
        "Inspect which UK tax journeys are available, limited or planned, and distinguish mapped, explained, classified, calculated, prepared and filed stages.",
      category: "discovery",
      stage: "mapped",
      http: {
        method: "GET",
        href: "/v1/uk/tax-expert",
        absoluteUrl: `${origin}/v1/uk/tax-expert`,
        contentType: null,
        accepts: ["application/json"],
      },
      auth: publicAuth,
      annotations: readAnnotations,
      boundaries: {
        storesInputFacts: false,
        usedForTraining: false,
        changesExternalState: false,
        directIdentifiersRequested: false,
        reviewStopsEnforced: false,
      },
      humanEquivalent: `${humanOrigin}/uk/tax-expert/`,
      openApiSlice: "/openapi/tax-expert-uk.json",
      inputSchema: { ...emptyObjectJsonSchema },
      exampleInput: {},
      reviewStops: [],
    },
    {
      name: "taxsorted_uk_sdlt_calculate",
      title: "Calculate residential SDLT (England & Northern Ireland)",
      description:
        "Stateless deterministic Stamp Duty Land Tax calculation for one ordinary residential dwelling in England or Northern Ireland. Supply explicit legal classifications and integer pence.",
      category: "tax-computation",
      stage: "calculated",
      http: {
        method: "POST",
        href: "/v1/uk/sdlt/calculations",
        absoluteUrl: `${origin}/v1/uk/sdlt/calculations`,
        contentType: "application/json",
        accepts: ["application/json"],
        maxBodyBytes: 16_384,
      },
      auth: {
        mode: "bearer-workspace-key",
        requiredScope: "sdlt:calculate",
        intendedClient: "server-to-server",
        publicSelfServiceKeyProvisioning: false,
      },
      annotations: readAnnotations,
      boundaries: {
        storesInputFacts: false,
        usedForTraining: false,
        changesExternalState: false,
        directIdentifiersRequested: false,
        reviewStopsEnforced: true,
      },
      humanEquivalent: `${humanOrigin}/services/advisers/`,
      openApiSlice: professionalToolsOpenApiPath,
      inputSchema: sdltInputJsonSchema as Record<string, unknown>,
      exampleInput: structuredClone(sdltCalculationRequestExample) as Record<
        string,
        unknown
      >,
      reviewStops: [
        "Jurisdiction outside England or Northern Ireland returns needs_review.",
        "Mixed/non-residential use, multiple dwellings, new leases, non-individual buyers, linked transactions or unknown facts return needs_review without a tax figure.",
        "Future effectiveDate beyond server UTC today returns needs_review.",
      ],
    },
    {
      name: "taxsorted_uk_mtd_income_tax_assess",
      title: "Classify MTD for Income Tax readiness",
      description:
        "Stateless classification of UK Making Tax Digital for Income Tax readiness and obligations, emitting a TaxAnswer envelope with a traversable WhyGraph and dated official sources.",
      category: "tax-classification",
      stage: "classified",
      http: {
        method: "POST",
        href: "/v1/uk/tax-expert/mtd-income-tax/assessments",
        absoluteUrl: `${origin}/v1/uk/tax-expert/mtd-income-tax/assessments`,
        contentType: "application/json",
        accepts: ["application/json"],
        maxBodyBytes: 16_384,
      },
      auth: {
        mode: "bearer-workspace-key",
        requiredScope: "tax-expert:assess",
        intendedClient: "server-to-server",
        publicSelfServiceKeyProvisioning: false,
      },
      annotations: readAnnotations,
      boundaries: {
        storesInputFacts: false,
        usedForTraining: false,
        changesExternalState: false,
        directIdentifiersRequested: false,
        reviewStopsEnforced: true,
      },
      humanEquivalent: `${humanOrigin}/uk/tax-expert/`,
      openApiSlice: "/openapi/tax-expert-uk.json",
      inputSchema: mtdInputJsonSchema as Record<string, unknown>,
      exampleInput: structuredClone(
        mtdIncomeTaxAssessmentRequestExample,
      ) as Record<string, unknown>,
      reviewStops: [
        "Unknown material facts are never treated as zero and return insufficient_facts.",
        "Overdue primary-source ledgers stop cleanly with source_review_required.",
        "Unsupported future dates, pending HMRC decisions and conflicting evidence stop rather than guessing.",
      ],
    },
    {
      name: "taxsorted_uk_personal_tax_thresholds_assess",
      title:
        "Assess UK 2026/27 Adjusted Net Income, £100k taper, HICBC & Tax-Free Childcare income test",
      description:
        "Stateless quarter-pence deterministic calculation of Adjusted Net Income (ANI), £100,000 Personal Allowance taper, single-period HICBC (£60,000–£80,000), and £100,000 Tax-Free Childcare per-partner income condition.",
      category: "tax-computation",
      stage: "calculated",
      http: {
        method: "POST",
        href: "/v1/uk/personal-tax/thresholds",
        absoluteUrl: `${origin}/v1/uk/personal-tax/thresholds`,
        contentType: "application/json",
        accepts: ["application/json"],
        maxBodyBytes: 16_384,
      },
      auth: {
        mode: "bearer-workspace-key",
        requiredScope: "personal-tax:assess",
        intendedClient: "server-to-server",
        publicSelfServiceKeyProvisioning: false,
      },
      annotations: readAnnotations,
      boundaries: {
        storesInputFacts: false,
        usedForTraining: false,
        changesExternalState: false,
        directIdentifiersRequested: false,
        reviewStopsEnforced: true,
      },
      humanEquivalent: `${humanOrigin}/uk/personal-tax/`,
      openApiSlice: professionalToolsOpenApiPath,
      inputSchema: personalTaxThresholdInputJsonSchema as Record<
        string,
        unknown
      >,
      exampleInput: structuredClone(
        personalTaxThresholdRequestExample,
      ) as Record<string, unknown>,
      reviewStops: [
        "Omitted totalTaxableIncomePence stays needs-facts rather than defaulting to zero.",
        "Unknown partner ANI under HICBC or Tax-Free Childcare stays needs-facts; the two statutory partner definitions stay separate.",
        "Tax-Free Childcare returns only the statutory income condition (fullEligibilityDetermined: false).",
      ],
    },
    {
      name: "taxsorted_uk_vat_return_validate",
      title: "Validate UK 9-box MTD VAT return payload",
      description:
        "Stateless exact-integer-pence validation of a UK MTD VAT return payload (Boxes 1–9 and periodKey), verifying cross-box arithmetic (Box 3 = Box 1 + Box 2, Box 5 = |Box 3 - Box 4|), precision limits, and declaration state.",
      category: "tax-computation",
      stage: "calculated",
      http: {
        method: "POST",
        href: "/v1/uk/vat/validations",
        absoluteUrl: `${origin}/v1/uk/vat/validations`,
        contentType: "application/json",
        accepts: ["application/json"],
        maxBodyBytes: 16_384,
      },
      auth: {
        mode: "bearer-workspace-key",
        requiredScope: "vat:validate",
        intendedClient: "server-to-server",
        publicSelfServiceKeyProvisioning: false,
      },
      annotations: readAnnotations,
      boundaries: {
        storesInputFacts: false,
        usedForTraining: false,
        changesExternalState: false,
        directIdentifiersRequested: false,
        reviewStopsEnforced: true,
      },
      humanEquivalent: `${humanOrigin}/vat/`,
      openApiSlice: professionalToolsOpenApiPath,
      inputSchema: vatValidationInputJsonSchema as Record<string, unknown>,
      exampleInput: structuredClone(vatValidationRequestExample) as Record<
        string,
        unknown
      >,
      reviewStops: [
        "Negative credit-note adjustments are rejected explicitly.",
        "Floating-point or >2dp decimal boxes and non-integer whole-pound boxes fail validation.",
        "Validation checks payload arithmetic and contract limits only; it never submits to HMRC.",
      ],
    },
    {
      name: "taxsorted_api_plans",
      title: "Read commercial API plans, non-billable guarantees & dual-licensing",
      description:
        "Inspect TaxSorted's G3-A API plan catalogue (Sandbox, PAYG prepaid credits, Builder, Platform, Commercial Engine dual-licensing), permanent £0 consumer commons guarantees, and honest checkout status.",
      category: "discovery",
      stage: "explained",
      http: {
        method: "GET",
        href: apiPlansPath,
        absoluteUrl: `${origin}${apiPlansPath}`,
        contentType: null,
        accepts: ["application/json"],
      },
      auth: publicAuth,
      annotations: readAnnotations,
      boundaries: {
        storesInputFacts: false,
        usedForTraining: false,
        changesExternalState: false,
        directIdentifiersRequested: false,
        reviewStopsEnforced: false,
      },
      humanEquivalent: `${humanOrigin}/agents/`,
      openApiSlice: professionalToolsOpenApiPath,
      inputSchema: { ...emptyObjectJsonSchema },
      exampleInput: {},
      reviewStops: [
        "Respect runtimeStatus.checkoutIntake; live Stripe checkout stays closed until explicitly activated.",
      ],
    },
    {
      name: "taxsorted_api_workspace_inspect",
      title: "Inspect presented TaxSorted workspace key",
      description:
        "Verify only the presented workspace key's mode, scopes, expiry and authorized task handles without sending client facts or mutating state.",
      category: "credential-inspection",
      stage: "oriented",
      http: {
        method: "GET",
        href: apiWorkspacePath,
        absoluteUrl: `${origin}${apiWorkspacePath}`,
        contentType: null,
        accepts: ["application/json"],
      },
      auth: {
        mode: "bearer-workspace-key",
        requiredScope: null,
        intendedClient: "server-to-server",
        publicSelfServiceKeyProvisioning: false,
      },
      annotations: readAnnotations,
      boundaries: {
        storesInputFacts: false,
        usedForTraining: false,
        changesExternalState: false,
        directIdentifiersRequested: false,
        reviewStopsEnforced: false,
      },
      humanEquivalent: `${humanOrigin}/agents/`,
      openApiSlice: professionalToolsOpenApiPath,
      inputSchema: { ...emptyObjectJsonSchema },
      exampleInput: {},
      reviewStops: [
        "Any query string or declared request body is rejected with 400 before authentication.",
      ],
    },
    {
      name: "taxsorted_uk_professional_tools_manifest",
      title: "Read professional-tools contract & practice boundaries",
      description:
        "Inspect executable professional tasks, required caller evidence retention, key-lifecycle boundaries and unlaunched capabilities.",
      category: "discovery",
      stage: "explained",
      http: {
        method: "GET",
        href: professionalToolsPath,
        absoluteUrl: `${origin}${professionalToolsPath}`,
        contentType: null,
        accepts: ["application/json"],
      },
      auth: publicAuth,
      annotations: readAnnotations,
      boundaries: {
        storesInputFacts: false,
        usedForTraining: false,
        changesExternalState: false,
        directIdentifiersRequested: false,
        reviewStopsEnforced: false,
      },
      humanEquivalent: `${humanOrigin}/services/advisers/`,
      openApiSlice: professionalToolsOpenApiPath,
      inputSchema: { ...emptyObjectJsonSchema },
      exampleInput: {},
      reviewStops: [],
    },
    {
      name: "taxsorted_uk_tax_position_passport_schema",
      title: "Read Tax Position Passport JSON Schema",
      description:
        "Fetch the JSON Schema Draft 2020-12 contract for browser-local Tax Position Passport handovers (taxsorted.uk.tax-position-passport/1).",
      category: "explanation",
      stage: "explained",
      http: {
        method: "GET",
        href: "/v1/uk/tax-expert/tax-position-passport/schema",
        absoluteUrl: `${origin}/v1/uk/tax-expert/tax-position-passport/schema`,
        contentType: null,
        accepts: ["application/schema+json", "application/json"],
      },
      auth: publicAuth,
      annotations: readAnnotations,
      boundaries: {
        storesInputFacts: false,
        usedForTraining: false,
        changesExternalState: false,
        directIdentifiersRequested: false,
        reviewStopsEnforced: false,
      },
      humanEquivalent: `${humanOrigin}/passport/`,
      openApiSlice: "/openapi/tax-expert-uk.json",
      inputSchema: { ...emptyObjectJsonSchema },
      exampleInput: {},
      reviewStops: [
        "Passports are generated locally in the browser; TaxSorted has no Passport upload or cloud CRUD endpoint.",
      ],
    },
    {
      name: "taxsorted_uk_tax_position_passport_example",
      title: "Read synthetic Tax Position Passport example",
      description:
        "Fetch a complete synthetic Tax Position Passport containing invented facts and a replayable MTD request-and-answer pair.",
      category: "explanation",
      stage: "explained",
      http: {
        method: "GET",
        href: "/v1/uk/tax-expert/tax-position-passport/examples/mtd-income-tax",
        absoluteUrl: `${origin}/v1/uk/tax-expert/tax-position-passport/examples/mtd-income-tax`,
        contentType: null,
        accepts: ["application/json"],
      },
      auth: publicAuth,
      annotations: readAnnotations,
      boundaries: {
        storesInputFacts: false,
        usedForTraining: false,
        changesExternalState: false,
        directIdentifiersRequested: false,
        reviewStopsEnforced: false,
      },
      humanEquivalent: `${humanOrigin}/passport/`,
      openApiSlice: "/openapi/tax-expert-uk.json",
      inputSchema: { ...emptyObjectJsonSchema },
      exampleInput: {},
      reviewStops: [],
    },
    {
      name: "taxsorted_why_graph_adopters",
      title: "List WhyGraph explanation producers",
      description:
        "Discover every endpoint emitting traversable taxsorted.why-graph/1 explanation graphs, their subject versions, publication gates and semantic boundaries.",
      category: "explanation",
      stage: "explained",
      http: {
        method: "GET",
        href: "/v1/why-graph/adopters",
        absoluteUrl: `${origin}/v1/why-graph/adopters`,
        contentType: null,
        accepts: ["application/json"],
      },
      auth: publicAuth,
      annotations: readAnnotations,
      boundaries: {
        storesInputFacts: false,
        usedForTraining: false,
        changesExternalState: false,
        directIdentifiersRequested: false,
        reviewStopsEnforced: false,
      },
      humanEquivalent: `${humanOrigin}/uk/tax-expert/`,
      openApiSlice: "/openapi/why-graph.json",
      inputSchema: { ...emptyObjectJsonSchema },
      exampleInput: {},
      reviewStops: [],
    },
    {
      name: "taxsorted_uk_tax_identity_framework",
      title: "Read UK multi-dimensional tax identity framework",
      description:
        "Inspect effective-dated legal-existence, attribution, capacity, nexus, grouping, ownership, reporting and obligation dimensions with synthetic worked examples.",
      category: "reference-data",
      stage: "mapped",
      http: {
        method: "GET",
        href: "/v1/tax-identity/uk",
        absoluteUrl: `${origin}/v1/tax-identity/uk`,
        contentType: null,
        accepts: ["application/json"],
      },
      auth: publicAuth,
      annotations: readAnnotations,
      boundaries: {
        storesInputFacts: false,
        usedForTraining: false,
        changesExternalState: false,
        directIdentifiersRequested: false,
        reviewStopsEnforced: true,
      },
      humanEquivalent: `${humanOrigin}/uk/tax-identity/`,
      openApiSlice: "/openapi/tax-identity-uk.json",
      inputSchema: { ...emptyObjectJsonSchema },
      exampleInput: {},
      reviewStops: [
        "Framework and synthetic examples only; never makes a real-taxpayer determination.",
      ],
    },
    {
      name: "taxsorted_uk_open_data_catalog",
      title: "Read UK open-data catalogue & publication states",
      description:
        "Inspect all public UK tax, industry, charity, public-funding and politics datasets, their reviewedOn dates, licences, bulk exports and publication gates.",
      category: "reference-data",
      stage: "mapped",
      http: {
        method: "GET",
        href: "/v1/open-data",
        absoluteUrl: `${origin}/v1/open-data`,
        contentType: null,
        accepts: ["application/json"],
      },
      auth: publicAuth,
      annotations: readAnnotations,
      boundaries: {
        storesInputFacts: false,
        usedForTraining: false,
        changesExternalState: false,
        directIdentifiersRequested: false,
        reviewStopsEnforced: true,
      },
      humanEquivalent: `${humanOrigin}/uk/`,
      openApiSlice: "/openapi-public.json",
      inputSchema: { ...emptyObjectJsonSchema },
      exampleInput: {},
      reviewStops: [
        "Closed publication gates and emergency stops remain authoritative.",
      ],
    },
    {
      name: "taxsorted_uk_public_decision_pathways",
      title: "Read UK public-decision & appeal pathways",
      description:
        "Inspect where formal authority sits across UK central-tax primary-law, HMRC administration, personal tax appeals and service complaints with dated event windows.",
      category: "reference-data",
      stage: "explained",
      http: {
        method: "GET",
        href: "/v1/politics/uk/public-decision-pathways",
        absoluteUrl: `${origin}/v1/politics/uk/public-decision-pathways`,
        contentType: null,
        accepts: ["application/json"],
      },
      auth: publicAuth,
      annotations: readAnnotations,
      boundaries: {
        storesInputFacts: false,
        usedForTraining: false,
        changesExternalState: false,
        directIdentifiersRequested: false,
        reviewStopsEnforced: true,
      },
      humanEquivalent: `${humanOrigin}/uk/politics/decisions/`,
      openApiSlice: "/openapi/politics-uk.json",
      inputSchema: { ...emptyObjectJsonSchema },
      exampleInput: {},
      reviewStops: [
        "Compare checkedOn and closesOn and verify the official source before acting.",
        "Returns 503 while the politics bulk emergency stop is active.",
      ],
    },
  ];

  const publicToolCount = tools.filter((tool) => tool.auth.mode === "none").length;
  const credentialedToolCount = tools.length - publicToolCount;

  return AgentToolsCatalogSchema.parse({
    schema: "taxsorted.agent-tools/1",
    service: {
      name: "TaxSorted",
      humanDoor: `${humanOrigin}/agents/`,
      wake: "/v1/wake",
      manifest: "/agent.txt",
      llmsTxt: "/llms.txt",
      openApiPublic: "/openapi-public.json",
      openApiFull: "/openapi.json",
    },
    conventions: {
      toolAnnotationVocabulary: "mcp-annotations-compatible",
      unknownValues:
        'Supply literal "unknown" where supported rather than guessing or substituting zero.',
      moneyUnits:
        "Integer pence (GBP minor units) on stateless computation endpoints.",
      errorRecovery:
        "Follow RFC 9457 problem details and typed nextActions; request facts are never echoed in error responses.",
    },
    boundaries: {
      sessionCreated: false,
      cookiesSet: false,
      storesRequestFacts: false,
      usedForTraining: false,
      filesWithHmrc: false,
      directIdentifiersRequested: false,
      browserBearerAuthSupported: false,
      statement:
        "This catalog lists TaxSorted's public read endpoints and server-to-server stateless computation tools. No tool here stores taxpayer facts, trains models, opens a browser session, or submits to HMRC. Browser-local preparation (/prepare, /books, /passport) and the separate HMRC sandbox rail (/vat) are not exposed as workspace-key tools.",
    },
    toolCount: tools.length,
    publicToolCount,
    credentialedToolCount,
    tools,
    bothWorlds: [...bothWorldsJourneys],
  });
}

export const llmsTxtMarkdown = `# TaxSorted

> Sourced UK tax, public-money, charity and civic-accountability data plus bounded deterministic tax tools. One engine, two worlds: every rule a person reads has a clear machine contract or an explicit local-custody boundary.

## Start here (no auth, no cookies, no session)

- [Machine doorway overview (human & agent guide)](https://taxsorted.io/agents/): Side-by-side "Both worlds" parity map, starter curl recipes and hard walls.
- [Agent wake orientation (JSON)](https://api.taxsorted.io/v1/wake): One-call deterministic orientation with live publication states, resource handles, walls and typed nextActions.
- [Agent tool catalog (JSON, MCP-annotation compatible)](https://api.taxsorted.io/v1/agent/tools): Self-describing tool definitions with Draft 2020-12 JSON Schemas, auth scopes, review stops and validated synthetic examples.
- [Flat machine manifest (text/plain)](https://api.taxsorted.io/agent.txt): Ordered XENIA-inspired key/value manifest (also mirrored at https://taxsorted.io/agent.txt and /.well-known/agent.txt).
- [Public read OpenAPI 3.1](https://api.taxsorted.io/openapi-public.json): Bounded public-read contract without secured operations.
- [Full OpenAPI 3.1](https://api.taxsorted.io/openapi.json): Complete API contract including credentialed stateless task slices.

## Public read resources (GET / HEAD, CORS \`*\`, ETag)

- [Open-data catalogue](https://api.taxsorted.io/v1/open-data) and [mixed-rights licence boundary](https://api.taxsorted.io/v1/open-data/rights)
- [UK tax-expert capability registry](https://api.taxsorted.io/v1/uk/tax-expert): Distinguishes mapped, explained, classified, calculated, prepared and filed stages.
- [Tax Position Passport JSON Schema](https://api.taxsorted.io/v1/uk/tax-expert/tax-position-passport/schema) and [synthetic MTD example](https://api.taxsorted.io/v1/uk/tax-expert/tax-position-passport/examples/mtd-income-tax)
- [WhyGraph explanation framework](https://api.taxsorted.io/v1/why-graph) and [adopter index](https://api.taxsorted.io/v1/why-graph/adopters)
- [UK tax identity framework](https://api.taxsorted.io/v1/tax-identity/uk) (human guide: https://taxsorted.io/uk/tax-identity/)
- [UK professional tools contract](https://api.taxsorted.io/v1/uk/professional-tools) and [commercial API plans & dual-licensing](https://api.taxsorted.io/v1/api-plans)
- [UK public-decision pathways](https://api.taxsorted.io/v1/politics/uk/public-decision-pathways) and [UK public-office pathways](https://api.taxsorted.io/v1/politics/uk/public-office-pathways) (close under politics bulk emergency stop)
- [UK public-power case commons](https://api.taxsorted.io/v1/case-commons/uk) and [dispute agent guide](https://api.taxsorted.io/v1/case-commons/uk/agent)
- [Public release ledger](https://api.taxsorted.io/v1/open-data/releases)

## Stateless computation tools (server-to-server Bearer workspace key)

- \`POST https://api.taxsorted.io/v1/uk/sdlt/calculations\` (scope: \`sdlt:calculate\`, OpenAPI: https://api.taxsorted.io/openapi/professional-tools-uk.json): Residential SDLT for one dwelling in England or Northern Ireland. Money in integer pence; complex, unknown or future-dated cases return \`needs_review\`.
- \`POST https://api.taxsorted.io/v1/uk/tax-expert/mtd-income-tax/assessments\` (scope: \`tax-expert:assess\`, OpenAPI: https://api.taxsorted.io/openapi/tax-expert-uk.json): MTD for Income Tax readiness classification with \`WhyGraph\` and dated sources. Overdue source ledgers stop cleanly with \`source_review_required\`.
- \`POST https://api.taxsorted.io/v1/uk/personal-tax/thresholds\` (scope: \`personal-tax:assess\`, OpenAPI: https://api.taxsorted.io/openapi/professional-tools-uk.json): 2026/27 quarter-pence Adjusted Net Income, £100k Personal Allowance taper, HICBC (£60k–£80k) and Tax-Free Childcare income condition.
- \`POST https://api.taxsorted.io/v1/uk/vat/validations\` (scope: \`vat:validate\`, OpenAPI: https://api.taxsorted.io/openapi/professional-tools-uk.json): Pure PG-05 integer-pence validation of a UK 9-box MTD VAT return payload (does not submit to HMRC).
- \`GET https://api.taxsorted.io/v1/api-workspace\` (no task scope): Inspect only the presented key's mode, scopes and expiry. Rejects query strings and request bodies with 400.

Access boundary: operator-issued keys for existing design partners; no public self-service key provisioning, no browser Bearer CORS, no storage of request facts or results, and \`usedForTraining: false\`.

## Browser-local & HMRC sandbox tools (not workspace-key APIs)

- \`/checkup\` (My tax year), \`/prepare\` (2025-26 & 2026-27 return preparation), \`/books\` (money records), \`/passport\` (Tax Position Passport) and \`/backups\` (encrypted local backup/restore) stay on the user's device.
- \`/vat\` connects only to HMRC's sandbox rail via a separate passkey-backed browser session; it is not approved for production filing.

## Epistemic contract & hard walls

- Supply literal \`"unknown"\` rather than guessing or substituting zero.
- Publication gates, overdue-source stops (\`source_review_required\`) and emergency stops remain authoritative.
- Errors use RFC 9457 (\`application/problem+json\`) or task error envelopes with typed \`nextActions\` and never echo request facts or query values.
- Repository guides and issue trackers on GitHub require a GitHub account and repository collaborator access; direct HTTPS API endpoints above remain public.
`;
