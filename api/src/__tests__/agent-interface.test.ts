import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import { TAX_DISPUTE_FRAMEWORK } from "@taxsorted/engine/uk/disputes";
import { apiCors, isPublicCivicPath } from "../cors.js";
import { canonicalJson } from "../open-data.js";
import { noSuchDoorProblem } from "../problem-details.js";
import {
  agentManifestText,
  buildAgentWakePayload,
  createAgentInterfaceRoutes,
} from "../routes/agent-interface.js";
import { buildOpenDataCatalog } from "../routes/open-data.js";
import { ukTaxIdentity } from "../uk-tax-identity.js";
import { ukCaseCommons } from "../uk-case-commons.js";

const options = {
  taxSystemPublic: true,
  taxIndustryPublic: false,
  charitiesPublic: true,
  publicFundingPublic: false,
  publicFundingEmergencyStop: true,
  politicsBulkDataAvailable: false,
};

function mount() {
  const app = new Hono();
  let sessionCalls = 0;
  app.use("*", apiCors);
  app.route("/", createAgentInterfaceRoutes(options));
  app.use("/v1/*", async (c, next) => {
    sessionCalls += 1;
    c.header("Set-Cookie", "ts_session=should-not-exist; HttpOnly");
    await next();
  });
  app.get("/v1/probe", (c) => c.json({ reachable: true }));
  app.notFound(noSuchDoorProblem);
  return { app, sessionCalls: () => sessionCalls };
}

describe("agent interface", () => {
  it("recognises only the exact public machine doors", () => {
    for (const path of [
      "/",
      "/agent.txt",
      "/.well-known/agent.txt",
      "/v1/wake",
      "/v1/health",
      "/v1/uk/professional-tools",
      "/openapi/professional-tools-uk.json",
      "/v1/tax-identity/uk",
      "/v1/tax-identity/uk/examples/example-trading-llp",
      "/openapi/tax-identity-uk.json",
    ]) {
      expect(isPublicCivicPath(path), path).toBe(true);
    }
    for (const path of [
      "/agent.txt-evil",
      "/.well-known/agent.txt/extra",
      "/v1/wake-up",
      "/v1/healthcheck",
      "/v1/uk/professional-tools/extra",
      "/openapi/professional-tools-uk.json/extra",
      "/v1/tax-identity/uk-evil",
      "/openapi/tax-identity-uk.json/extra",
    ]) {
      expect(isPublicCivicPath(path), path).toBe(false);
    }
  });

  it("serves byte-identical API and static manifests with HEAD and ETags", async () => {
    const { app } = mount();
    const primary = await app.request("/agent.txt", {
      headers: { Origin: "https://builder.example", Cookie: "existing=1" },
    });
    const mirror = await app.request("/.well-known/agent.txt");
    const body = await primary.text();

    expect(primary.status).toBe(200);
    expect(primary.headers.get("content-type")).toBe(
      "text/plain; charset=utf-8",
    );
    expect(primary.headers.get("x-schema-version")).toBe(
      "taxsorted.agent-manifest/1",
    );
    expect(primary.headers.get("link")).toContain(
      '</agent.txt>; rel="canonical"; type="text/plain"',
    );
    expect(primary.headers.get("link")).toContain(
      '<https://github.com/cambridgetcg/xenia>; rel="related"; title="XENIA"',
    );
    expect(primary.headers.get("link")).toContain(
      '<https://creativecommons.org/licenses/by-sa/4.0/>; rel="license"; title="Agent doorway content licence"',
    );
    expect(primary.headers.get("access-control-allow-origin")).toBe("*");
    expect(primary.headers.get("set-cookie")).toBeNull();
    expect(primary.headers.get("etag")).toMatch(/^"sha256-/);
    expect(body).toBe(agentManifestText);
    expect(body).toContain(
      "charity-accountability: GET https://api.taxsorted.io/v1/charities/uk/accountability",
    );
    expect(body).toContain(
      "charity-accountability-status: schema-only-not-admitted",
    );
    expect(body).toContain("charity-accountability-records: none");
    expect(body).toContain(
      "case-commons-interpretation: GET https://api.taxsorted.io/v1/case-commons/uk/interpretation",
    );
    expect(body).toContain(
      "case-commons-interpretation-schema: GET https://api.taxsorted.io/v1/case-commons/uk/interpretation/schema",
    );
    expect(body).toContain(
      "case-commons-agent: GET https://api.taxsorted.io/v1/case-commons/uk/agent",
    );
    expect(body).toContain(
      "case-commons-case-interpretation: GET https://api.taxsorted.io/v1/case-commons/uk/cases/{caseId}/interpretation",
    );
    expect(body).toContain(
      "case-commons-case-why-graph: GET https://api.taxsorted.io/v1/case-commons/uk/cases/{caseId}/why-graph",
    );
    expect(body).toContain(
      "case-commons-training-examples-ndjson: GET https://api.taxsorted.io/v1/case-commons/uk/training/examples.ndjson",
    );
    expect(body).toContain(
      "case-commons-reasoning-boundary: TaxSorted-labelled concise public reasons, not hidden chain-of-thought; official judicial propositions remain source-linked",
    );
    expect(body).toContain(
      "case-commons-training-source: approved public packets plus clearly marked TaxSorted-derived labels",
    );
    expect(body).toContain(
      "case-commons-training-qualified-legal-review-asserted: false",
    );
    expect(body).toContain(
      "case-commons-training-runtime-assessments: usedForTraining=false",
    );
    expect(body).toContain(
      "case-commons-training-private-assessments: usedForTraining=false",
    );
    expect(body).toContain(
      "case-commons-training-corpus: one current case is a format and evaluation seed, not a sufficient training corpus",
    );
    expect(body).toContain(
      "case-commons-effects: read-only research; no outcome prediction, writes",
    );
    expect(body).toContain(
      "politics-public-office-pathways: GET https://api.taxsorted.io/v1/politics/uk/public-office-pathways",
    );
    expect(body).toContain(
      "politics-public-office-pathways-effects: read-only guidance; no eligibility decision, application, nomination, account, tracking or political recommendation",
    );
    expect(body).toContain(
      "politics-public-decision-pathways: GET https://api.taxsorted.io/v1/politics/uk/public-decision-pathways",
    );
    expect(body).toContain(
      "politics-public-decision-pathways-decisions: GET https://api.taxsorted.io/v1/politics/uk/public-decision-pathways/decisions",
    );
    expect(body).toContain(
      "politics-public-decision-pathways-effects: read-only general guidance; no political profile; no personalised, ideological or ranked recommendation; no effectiveness score, account, tracking, message, submission, appeal decision or legal representation",
    );
    expect(body).toContain(
      "tax-expert-manifest: GET https://api.taxsorted.io/v1/uk/tax-expert",
    );
    expect(body).toContain(
      "tax-expert-openapi: GET https://api.taxsorted.io/openapi/tax-expert-uk.json",
    );
    expect(body).toContain(
      "tax-position-passport-schema: GET https://api.taxsorted.io/v1/uk/tax-expert/tax-position-passport/schema",
    );
    expect(body).toContain(
      "tax-position-passport-example: GET https://api.taxsorted.io/v1/uk/tax-expert/tax-position-passport/examples/mtd-income-tax",
    );
    expect(body).toContain(
      "tax-position-passport-generation: browser-local only; no upload, cloud Passport, share link or server CRUD endpoint",
    );
    expect(body).toContain(
      "tax-expert-assessment: POST https://api.taxsorted.io/v1/uk/tax-expert/mtd-income-tax/assessments",
    );
    expect(body).toContain(
      "tax-expert-assessment-required-scope: tax-expert:assess",
    );
    expect(body).toContain(
      "tax-expert-assessment-availability: self-service sandbox and paid at https://taxsorted.io/developers",
    );
    expect(body).toContain(
      "tax-expert-assessment-request-fact-storage: not written to application storage",
    );
    expect(body).toContain(
      "tax-expert-assessment-retry-effects: none; no application state write or external submission",
    );
    expect(body).toContain(
      "tax-expert-assessment-result-stability: not byte-stable across trusted evaluation date or admitted ruleset/source ledger changes",
    );
    expect(body).toContain(
      "professional-tools: GET https://api.taxsorted.io/v1/uk/professional-tools",
    );
    expect(body).toContain(
      "professional-tools-access-gap: browser session cookies are never accepted as workspace keys and no confidential access-request intake is live",
    );
    expect(body).toContain(
      "professional-workspace-key: GET https://api.taxsorted.io/v1/api-workspace",
    );
    expect(body).toContain(
      "professional-workspace-key-authentication: Bearer TaxSorted workspace key; no task scope required",
    );
    expect(body).toContain(
      "professional-workspace-key-cors: server-to-server; browser bearer calls are not supported",
    );
    expect(body).toContain(
      "professional-workspace-key-input: no query string and no declared request body; either is rejected with 400 before authentication; no client or tax facts",
    );
    expect(body).toContain(
      "professional-key-lifecycle: self-service passkey console (https://taxsorted.io/developers) and operator CLI: inspect, finite-expiry issue, overlapping rotate, explicit revoke and workspace key audit trail",
    );
    expect(body).toContain(
      "sdlt-calculation: POST https://api.taxsorted.io/v1/uk/sdlt/calculations",
    );
    expect(body).toContain(
      "personal-tax-thresholds: POST https://api.taxsorted.io/v1/uk/personal-tax/thresholds",
    );
    expect(body).toContain(
      "vat-validate: POST https://api.taxsorted.io/v1/uk/vat/validate",
    );
    expect(body).toContain("methods: GET, HEAD, OPTIONS\n");
    expect(body).toContain("methods-scope: this doorway only");
    expect(body).toContain(
      "openapi-public: GET https://api.taxsorted.io/openapi-public.json",
    );
    expect(body).toContain(
      "why-graph-framework: GET https://api.taxsorted.io/v1/why-graph",
    );
    expect(body).toContain(
      "why-graph-adopters: GET https://api.taxsorted.io/v1/why-graph/adopters",
    );
    expect(body).toContain(
      "charity-tax-treatment-why-graph: GET https://api.taxsorted.io/v1/charities/uk/tax-treatments/{id}/why-graph",
    );
    expect(body).toContain(
      "why-graph-schema: GET https://api.taxsorted.io/v1/why-graph/schema",
    );
    expect(body).toContain(
      "why-graph-openapi: GET https://api.taxsorted.io/openapi/why-graph.json",
    );
    expect(body).toContain(
      "why-graph-writes: none; read-only framework with no ingestion route",
    );
    expect(body).toContain(
      "tax-identity: GET https://api.taxsorted.io/v1/tax-identity/uk",
    );
    expect(body).toContain(
      "tax-identity-openapi: GET https://api.taxsorted.io/openapi/tax-identity-uk.json",
    );
    expect(body).toContain(
      "tax-identity-scope: dated legal-existence, tax-attribution, capacity/activity, residence/nexus, registration/grouping, ownership/control, reporting-classification and obligation-role dimensions; UK-first classifications",
    );
    expect(body).toContain(
      "tax-identity-effects: read-only reviewed framework and synthetic examples; no personal fact intake, identity decision, advice, filing or external state change",
    );
    expect(body).toContain(
      "release-ledger: GET https://api.taxsorted.io/v1/open-data/releases",
    );
    expect(body).toContain(
      "window-tax-story: GET https://taxsorted.io/learn/history/window-tax/",
    );
    expect(body).toContain(
      "window-tax-media-manifest: GET https://taxsorted.io/media/window-tax/manifest.json",
    );
    expect(body).toContain(
      "window-tax-effects: read-only; no account, session, tracking or writes",
    );
    expect(body).toContain(
      "format-selection: follow each export index's explicit representation URLs",
    );
    expect(body).toContain("xenia-credit: XENIA by Yu and Fable");
    expect(body).toContain("xenia-conformance-claim: none");
    expect(body).toContain("agent-guide: GET https://taxsorted.io/agents/");
    expect(body).toContain(
      "agent-tools: GET https://api.taxsorted.io/v1/agent/tools",
    );
    expect(body).toContain("llms-txt: GET https://api.taxsorted.io/llms.txt");
    expect(body).toContain(
      "case-commons-agenttool-local-mirror-access: a GitHub account and repository access are required; direct HTTPS API endpoints remain public",
    );
    expect(body).toContain(
      "professional-opportunities-agenttool-guide-access: a GitHub account and repository access are required; direct HTTPS API endpoints remain public",
    );
    expect(body).toContain(
      "corrections-account: a GitHub account and repository access are required; issues are visible to repository collaborators",
    );
    expect(body).toContain(
      "wishes-account: a GitHub account and repository access are required; wishes are visible to repository collaborators",
    );
    expect(body).toContain(
      "feedback-availability: public feedback route not yet available",
    );
    expect(await mirror.text()).toBe(body);
    expect(mirror.headers.get("etag")).toBe(primary.headers.get("etag"));
    expect(mirror.headers.get("link")).toContain(
      '</agent.txt>; rel="canonical"; type="text/plain"',
    );

    for (const relativePath of [
      "../../../frontend/public/agent.txt",
      "../../../frontend/public/.well-known/agent.txt",
    ]) {
      expect(
        await readFile(new URL(relativePath, import.meta.url), "utf8"),
      ).toBe(body);
    }

    const head = await app.request("/agent.txt", { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
    expect(head.headers.get("etag")).toBe(primary.headers.get("etag"));

    const unchanged = await app.request("/.well-known/agent.txt", {
      headers: { "If-None-Match": `W/${primary.headers.get("etag")}` },
    });
    expect(unchanged.status).toBe(304);
    expect(await unchanged.text()).toBe("");
  });

  it("builds one truthful wake projection from the open-data catalog", async () => {
    const { app, sessionCalls } = mount();
    const response = await app.request("/v1/wake", {
      headers: { Origin: "https://builder.example", Cookie: "existing=1" },
    });
    const body = await response.json();
    const catalog = buildOpenDataCatalog(options);

    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("etag")).toMatch(/^"sha256-/);
    expect(response.headers.get("x-schema-version")).toBe(
      "taxsorted.agent-wake/1",
    );
    expect(sessionCalls()).toBe(0);
    expect(body).toEqual(buildAgentWakePayload(options));
    expect(body.wallScope).toMatchObject({
      appliesTo: ["/", "/agent.txt", "/.well-known/agent.txt", "/v1/wake"],
      doesNotCertify: expect.stringMatching(/not a service-wide/i),
    });
    expect(body.walls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "publication-controls-hold" }),
        expect.objectContaining({ id: "public-evidence-only" }),
        expect.objectContaining({ id: "no-session-on-doorway" }),
        expect.objectContaining({ id: "no-charity-people-or-belief-graph" }),
        expect.objectContaining({ id: "words-actions-and-analysis-stay-labelled" }),
        expect.objectContaining({ id: "tax-identity-is-not-one-label" }),
      ]),
    );
    expect(body.publicationStates).toEqual(
      catalog.datasets.map((dataset) =>
        expect.objectContaining({
          datasetId: dataset.id,
          version: dataset.version,
          status: dataset.publication.status,
          fullDatasetAvailable: dataset.publication.fullDatasetAvailable,
        }),
      ),
    );
    expect(body.publicationStates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          datasetId: "uk-public-funding",
          status: "emergency-stopped",
          fullDatasetAvailable: false,
        }),
      ]),
    );
    expect(body.resources.catalog).toMatchObject({
      href: "/v1/open-data",
      schema: catalog.schema,
      etag: expect.stringMatching(/^"sha256-/),
    });
    expect(body.resources.openApi).toEqual({
      publicHref: "/openapi-public.json",
      fullHref: "/openapi.json",
      datasetSlices: {
        taxSystem: "/openapi/tax-system-uk.json",
        taxIndustry: "/openapi/tax-industry-uk.json",
        charities: "/openapi/charities-uk.json",
        publicFunding: "/openapi/public-funding-uk.json",
        politics: "/openapi/politics-uk.json",
      },
      frameworkSlices: {
        accountability: "/openapi/accountability-uk.json",
        caseCommons: "/openapi/case-commons-uk.json",
        professionalOpportunities:
          "/openapi/professional-opportunities-uk.json",
        taxIdentity: "/openapi/tax-identity-uk.json",
        whyGraph: "/openapi/why-graph.json",
      },
      taskSlices: {
        taxExpert: "/openapi/tax-expert-uk.json",
        professionalTools: "/openapi/professional-tools-uk.json",
      },
    });
    expect(body.resources.releases).toEqual({
      ledger: "/v1/open-data/releases",
      jsonFeed: "/v1/open-data/releases/feed.json",
      atom: "/v1/open-data/releases/feed.atom",
    });
    expect(body.resources.charityAccountability).toEqual({
      framework: "/v1/charities/uk/accountability",
      schema: "/v1/charities/uk/accountability/schema",
      status: "schema-only-not-admitted",
      recordsAvailable: false,
    });
    expect(body.resources.observerAccountability).toEqual({
      framework: "/v1/accountability/uk",
      schema: "/v1/accountability/uk/schema",
      status: "schema-only-not-admitted",
      recordsAvailable: false,
    });
    expect(body.resources.taxIdentity).toEqual({
      availability: "open",
      version: ukTaxIdentity.meta.version,
      reviewedOn: ukTaxIdentity.meta.reviewedOn,
      lawAsAt: ukTaxIdentity.meta.lawAsAt,
      schema: ukTaxIdentity.schema,
      href: "/v1/tax-identity/uk",
      graph: "/v1/tax-identity/uk/graph",
      dimensions: "/v1/tax-identity/uk/dimensions",
      archetypes: "/v1/tax-identity/uk/archetypes",
      overlaps: "/v1/tax-identity/uk/overlaps",
      timeline: "/v1/tax-identity/uk/timeline",
      examples: "/v1/tax-identity/uk/examples",
      sources: "/v1/tax-identity/uk/sources",
      gaps: "/v1/tax-identity/uk/gaps",
      schemaHref: "/v1/tax-identity/uk/schema",
      rights: "/v1/tax-identity/uk/rights",
      openApi: "/openapi/tax-identity-uk.json",
      humanGuide: "https://taxsorted.io/uk/tax-identity/",
      model: "effective-dated-multi-dimensional-vector",
      access: {
        methods: ["GET", "HEAD", "OPTIONS"],
        authentication: "none",
        session: "none",
        cookies: "none",
        writes: "none",
        cors: "*",
      },
      boundaries: {
        personalFactsAccepted: false,
        realTaxpayerDecision: false,
        legalAdvice: false,
        filingOrSubmission: false,
        externalStateChange: false,
        syntheticExamplesOnly: true,
      },
    });
    expect(body.resources.caseCommons).toEqual({
      href: "/v1/case-commons/uk",
      cases: "/v1/case-commons/uk/cases",
      schema: "/v1/case-commons/uk/schema",
      packetSchema: "/v1/case-commons/uk/packet-schema",
      assessmentTemplate: "/v1/case-commons/uk/assessment-template",
      interpretation: "/v1/case-commons/uk/interpretation",
      interpretationSchema:
        "/v1/case-commons/uk/interpretation/schema",
      agent: "/v1/case-commons/uk/agent",
      caseInterpretationTemplate:
        "/v1/case-commons/uk/cases/{caseId}/interpretation",
      caseWhyGraphTemplate:
        "/v1/case-commons/uk/cases/{caseId}/why-graph",
      training: "/v1/case-commons/uk/training",
      trainingExamples: "/v1/case-commons/uk/training/examples",
      trainingExamplesNdjson:
        "/v1/case-commons/uk/training/examples.ndjson",
      trainingSchema: "/v1/case-commons/uk/training/schema",
      trainingBoundary: {
        sourcePolicy: TAX_DISPUTE_FRAMEWORK.training.sourcePolicy,
        sourceBoundary:
          "Approved public packets plus clearly marked TaxSorted-derived labels.",
        currentUse: TAX_DISPUTE_FRAMEWORK.training.currentUse,
        currentCaseCount: 1,
        sufficientCorpus: false,
        currentCorpusSufficiency:
          "One current case is a format and evaluation seed, not a sufficient training corpus.",
        runtimeAssessments: { usedForTraining: false },
        privateAssessments: { usedForTraining: false },
      },
      openApi: "/openapi/case-commons-uk.json",
      humanGuide: "https://taxsorted.io/uk/cases/",
      availability: "publication-review",
      interpretationAvailability: "derived-release-review",
      stoppedCaseCount: 0,
      writes: false,
      personalIntake: false,
      privateUploads: false,
      professionalMarketplace: false,
      probabilityOrExpectedValue: false,
      outcomePrediction: false,
      reasoningBoundary:
        "Interpretations expose concise, TaxSorted-labelled public reasons, not hidden chain-of-thought; case-specific labels need a separate exact-release approval.",
      optionalAgentToolBridge: {
        required: false,
        sdk: "@agenttool/sdk",
        version: "0.16.3",
        client: "DataClient",
        custody: "caller-operated-loopback-agent-data-node",
        guide:
          "https://github.com/cambridgetcg/taxsorted.io/blob/main/research/uk/case-commons/AGENTTOOL.md",
        guideAccess: {
          accountRequired: true,
          repositoryAccessRequired: true,
          visibility: "repository-collaborators",
          directHttpsApiPublic: true,
        },
        defaultEffect: "dry-run-verification-only",
        writeEffect:
          "One explicit caller-directed local collect operation containing only the verified public packet.",
        hostedAgentToolWrite: false,
        privateCaseFacts: false,
      },
      effects:
        "Read-only decided-case research and blank local assessment; no outcome prediction, matching, ranking, outreach, recommendation, representation, write or external state change.",
    });
    expect(body.resources.publicOfficePathways).toEqual({
      href: "/v1/politics/uk/public-office-pathways",
      schema: "/v1/politics/uk/public-office-pathways/schema",
      humanGuide: "https://taxsorted.io/uk/politics/stand/",
      availability: "conditional-public",
      unavailableWhen: "politics-bulk-data-emergency-stop",
      rights: "/v1/politics/uk/public-office-pathways/rights",
      corrections: "/v1/politics/uk/integrity/corrections",
      effects:
        "Read-only guidance; no eligibility decision, application, nomination, account, tracking or political recommendation.",
    });
    expect(body.resources.publicDecisionPathways).toEqual({
      href: "/v1/politics/uk/public-decision-pathways",
      decisions: "/v1/politics/uk/public-decision-pathways/decisions",
      doors: "/v1/politics/uk/public-decision-pathways/doors",
      schema: "/v1/politics/uk/public-decision-pathways/schema",
      openApi: "/openapi/politics-uk.json",
      humanGuide: "https://taxsorted.io/uk/politics/decisions/",
      availability: "conditional-public",
      unavailableWhen: "politics-bulk-data-emergency-stop",
      rights: "/v1/politics/uk/public-decision-pathways/rights",
      corrections: "/v1/politics/uk/integrity/corrections",
      effects:
        "Read-only general institutional guidance; no political profile; no personalised, ideological or ranked recommendation; no effectiveness score, account, tracking, message, submission, appeal decision or legal representation.",
      eventStatus:
        "Every event window is dated; compare checkedOn and closesOn, then verify the official source before acting.",
    });
    expect(body.resources.whyGraph).toEqual({
      framework: "/v1/why-graph",
      adopters: "/v1/why-graph/adopters",
      schema: "/v1/why-graph/schema",
      openApi: "/openapi/why-graph.json",
      graphSchema: "taxsorted.why-graph/1",
      status: "first-adopter",
      adopterCount: 3,
      legacyStatusMeaning:
        "Compatibility marker that MTD was the first adopter; use the adopter index for all current producers.",
      firstAdopter: {
        endpoint: "/v1/uk/tax-expert/mtd-income-tax/assessments",
        responsePath: "/reasoning/whyGraph",
        capabilityVersion: "2026-07-11.5",
        runtimeEmitted: true,
        wireSchemaOptionalForForwardCompatibleV1Readers: true,
      },
      secondAdopter: {
        endpointTemplate:
          "/v1/charities/uk/tax-treatments/{id}/why-graph",
        subjectVersion: "2026-07-13.2",
        runtimeEmitted: true,
        standaloneResource: true,
        publicationControlledBy: "/v1/charities/uk",
        organisationOrCaseFacts: false,
      },
      thirdAdopter: {
        endpointTemplate:
          "/v1/case-commons/uk/cases/{caseId}/why-graph",
        subjectVersion: ukCaseCommons.meta.version,
        runtimeEmitted: false,
        standaloneResource: true,
        publicationControlledBy:
          "/v1/case-commons/uk plus the exact tax-dispute derived-release approval",
        sourceScope:
          "approved-public-packets-plus-taxsorted-derived-labels",
        concisePublicReasonsOnly: true,
        hiddenChainOfThought: false,
        runtimeOrPrivateAssessmentsUsedForTraining: false,
      },
      access: {
        appliesTo: [
          "/v1/why-graph",
          "/v1/why-graph/adopters",
          "/v1/why-graph/schema",
        ],
        methods: ["GET", "HEAD", "OPTIONS"],
        authentication: "none",
        account: "none",
        session: "none",
        cookies: "none",
        writes: "none",
        cors: "*",
      },
      boundaries: {
        createsGraphRecords: false,
        changesExternalState: false,
        infersOfficialAppealRights: false,
        graphIsDerivedNotCanonical: true,
      },
    });
    expect(body.resources.professionalTools).toEqual({
      publicManifest: {
        method: "GET",
        href: "/v1/uk/professional-tools",
        authentication: "none",
      },
      taskContract: {
        method: "GET",
        href: "/openapi/professional-tools-uk.json",
        authentication: "none",
      },
      credentialInspection: {
        method: "GET",
        href: "/v1/api-workspace",
        authentication: "Bearer TaxSorted workspace key",
        requiredWorkspaceScopes: [],
        intendedClient: "server-to-server",
        browserCorsAuthorizationHeaderAllowed: false,
        acceptsQueryParameters: false,
        acceptsRequestBody: false,
        acceptsClientFacts: false,
        changesState: false,
        returnsOtherKeys: false,
      },
      operatorKeyLifecycle: {
        inspect: true,
        issueWithFiniteExpiry: true,
        overlappingRotation: true,
        explicitRevocation: true,
        selfService: true,
        securePublicDelivery: true,
        authenticatedAdminAuditTrail: true,
      },
      status: "self-service-sandbox-and-paid",
      audiences: [
        "solicitors-and-conveyancers",
        "accountants-and-tax-advisers",
      ],
      executableTaskCount: 4,
      access: {
        availability: "self-service-sandbox-and-paid",
        publicSelfServiceKeyProvisioning: true,
        selfServiceConsoleUrl: "https://taxsorted.io/developers",
        confidentialAccessRequestIntake: false,
        browserAccountProvidesWorkspaceKey: false,
        workspaceKeyIdentifiesCallingWorkspace: true,
        requestFactsMayBePersonalData: true,
        authentication: "Bearer TaxSorted workspace key",
        intendedClient: "server-to-server",
      },
      boundaries: {
        clientOrMatterRecords: false,
        portfolioOrBatchOperations: false,
        filingOrSubmission: false,
        immutableEvidenceArchive: false,
        workspaceNameReturnedToCaller: false,
        productionSla: false,
      },
    });
    expect(body.resources.taxExpert).toEqual({
      humanHref: "https://taxsorted.io/uk/tax-expert",
      publicManifest: {
        method: "GET",
        href: "/v1/uk/tax-expert",
        authentication: "none",
      },
      taskContract: {
        method: "GET",
        href: "/openapi/tax-expert-uk.json",
        authentication: "none",
      },
      assessment: {
        operationId: "assessMtdIncomeTaxReadiness",
        method: "POST",
        href: "/v1/uk/tax-expert/mtd-income-tax/assessments",
        kind: "stateless-computation",
        requestContentType: "application/json",
        responseContentType: "application/json",
        authentication: {
          openApiSecurityScheme: "WorkspaceKey",
          type: "http-bearer",
          credential: "TaxSorted workspace key",
          requiredScope: "tax-expert:assess",
        },
        availability: "self-service-sandbox-and-paid",
        publicSelfServiceKeyProvisioning: true,
        inputSensitivity: "financial-facts",
        directIdentifiersRequested: false,
        workspaceKeyIdentifiesWorkspace: true,
        requestFactsStorage: "not-written-to-application-storage",
        generatedAnswerStorage: "not-written-to-application-storage",
        usedForTraining: false,
        applicationStateWrite: false,
        externalSubmission: false,
        sessionCreated: false,
        setsCookies: false,
        cache: "no-store",
        intendedClient: "server-to-server",
        browserCors: "not-supported-for-bearer-assessment",
        browserCorsAuthorizationHeaderAllowed: false,
        maxBodyBytes: 16_384,
        repeatabilityBoundary:
          "same-request-facts-trusted-server-evaluation-date-and-admitted-ruleset-source-ledger",
        idempotency: "not-declared",
        idempotencyMeaning:
          "no-Idempotency-Key-protocol; duplicate-calls-have-no-state-effect",
        retry: {
          applicationOrExternalStateChange: false,
          duplicateRequestStateEffect: "none",
          byteStabilityGuaranteedAcrossTime: false,
          compareWhenRepeating: [
            "capability version",
            "evaluatedOn and knowledgeAsOf",
            "source IDs, retrievedOn and reviewDueOn",
          ],
        },
        errorContract: {
          mediaType: "application/json",
          schema: "TaxExpertApiError",
          requestFactValuesEchoedInErrors: false,
        },
      },
    });
    expect(body.resources.corrections).toEqual({
      href: "https://github.com/cambridgetcg/taxsorted.io/issues",
      accountRequired: true,
      repositoryAccessRequired: true,
      visibility: "repository-collaborators",
      publicFeedbackAvailable: false,
      privateOrSensitiveIntakeAvailable: false,
    });
    expect(body.access).toMatchObject({
      scope: "The four machine doorway representations named by access.appliesTo.",
      appliesTo: ["/", "/agent.txt", "/.well-known/agent.txt", "/v1/wake"],
      linkedTaskAccessDeclaredSeparately: true,
      account: "none",
      session: "none",
      cookies: "none",
      writes: "none",
      methods: ["GET", "HEAD", "OPTIONS"],
    });
    expect(body.access.appliesTo).not.toContain(
      "/v1/uk/tax-expert/mtd-income-tax/assessments",
    );
    expect(body.access.methods).not.toContain("POST");
    expect(body.evidenceLanes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "official-sources" }),
        expect.objectContaining({ id: "known-gaps" }),
        expect.objectContaining({ id: "data-contracts" }),
        expect.objectContaining({
          id: "release-history",
          resources: expect.arrayContaining([
            {
              resource: "releaseLedger",
              href: "/v1/open-data/releases",
            },
          ]),
        }),
      ]),
    );
    expect(body.resources.manifests).toMatchObject({
      primary: "/agent.txt",
      wellKnownMirror: "/.well-known/agent.txt",
      llmsTxt: "/llms.txt",
      wellKnownLlmsTxt: "/.well-known/llms.txt",
      humanGuide: "https://taxsorted.io/agents/",
    });
    expect(body.resources.agentTools).toMatchObject({
      href: "/v1/agent/tools",
      schema: "taxsorted.agent-tools/1",
      annotationVocabulary: "mcp-annotations-compatible",
    });
    expect(body.resources.caseCommons.optionalAgentToolBridge.guideAccess).toEqual({
      accountRequired: true,
      repositoryAccessRequired: true,
      visibility: "repository-collaborators",
      directHttpsApiPublic: true,
    });
    expect(
      body.resources.professionalOpportunities.optionalAgentToolBridge
        .guideAccess,
    ).toEqual({
      accountRequired: true,
      repositoryAccessRequired: true,
      visibility: "repository-collaborators",
      directHttpsApiPublic: true,
    });
    expect(body.bothWorlds).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "agent-doorway", mode: "public-read" }),
        expect.objectContaining({
          id: "mtd-income-tax-readiness",
          mode: "credentialed-stateless-api",
        }),
        expect.objectContaining({
          id: "my-tax-year-and-preparation",
          mode: "browser-local-only",
        }),
      ]),
    );
    expect(body.nextActions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "inspect-agent-tool-catalog",
          method: "GET",
          href: "/v1/agent/tools",
          accepts: ["application/json"],
        }),
        expect.objectContaining({
          id: "read-llms-orientation",
          method: "GET",
          href: "/llms.txt",
          accepts: ["text/markdown"],
        }),
        expect.objectContaining({
          id: "read-open-data-catalog",
          method: "GET",
          href: "/v1/open-data",
          accepts: ["application/json"],
        }),
        expect.objectContaining({
          id: "inspect-charity-accountability-contract",
          href: "/v1/charities/uk/accountability",
        }),
        expect.objectContaining({
          id: "inspect-observer-accountability-contract",
          href: "/v1/accountability/uk",
        }),
        expect.objectContaining({
          id: "inspect-case-dispute-agent-guide",
          method: "GET",
          href: "/v1/case-commons/uk/agent",
        }),
        expect.objectContaining({
          id: "watch-release-checkpoints",
          href: "/v1/open-data/releases",
        }),
        expect.objectContaining({
          id: "inspect-why-graph-contract",
          method: "GET",
          href: "/v1/why-graph",
        }),
        expect.objectContaining({
          id: "inspect-why-graph-adopters",
          method: "GET",
          href: "/v1/why-graph/adopters",
        }),
        expect.objectContaining({
          id: "inspect-tax-identity-framework",
          method: "GET",
          href: "/v1/tax-identity/uk",
        }),
        expect.objectContaining({
          id: "inspect-professional-tools",
          method: "GET",
          href: "/v1/uk/professional-tools",
        }),
        expect.objectContaining({
          id: "inspect-tax-expert-task-contract",
          method: "GET",
          href: "/openapi/tax-expert-uk.json",
        }),
      ]),
    );
    expect(body.attribution).toMatchObject({
      name: "XENIA",
      creators: ["Yu", "Fable"],
      source: "https://github.com/cambridgetcg/xenia",
      licence: { id: "CC-BY-SA-4.0" },
      conformanceClaim: "none",
    });
  });

  it("negotiates the same wake bytes at the API root without replacing its default 404", async () => {
    const { app } = mount();
    const wake = await app.request("/v1/wake");
    const root = await app.request("/", {
      headers: { Accept: "text/html, application/json;q=0.8" },
    });

    expect(root.status).toBe(200);
    expect(await root.text()).toBe(await wake.text());
    expect(root.headers.get("etag")).toBe(wake.headers.get("etag"));
    expect(root.headers.get("content-location")).toBe("/v1/wake");

    const ordinary = await app.request("/", {
      headers: { Accept: "text/html" },
    });
    expect(ordinary.status).toBe(404);
    expect(ordinary.headers.get("content-type")).toContain(
      "application/problem+json",
    );
    expect(await ordinary.json()).toMatchObject({
      type: "https://api.taxsorted.io/problems/no_such_door",
      title: "Resource not found",
      status: 404,
      detail: "No public API route matches this request.",
      instance: "/",
      error: "no_such_door",
      nextActions: [
        expect.objectContaining({ method: "GET", href: "/agent.txt" }),
        expect.objectContaining({ method: "GET", href: "/v1/wake" }),
        expect.objectContaining({ method: "GET", href: "/v1/agent/tools" }),
        expect.objectContaining({ method: "GET", href: "/llms.txt" }),
      ],
    });

    const rejectedJson = await app.request("/", {
      headers: { Accept: "application/json;q=0, text/html" },
    });
    expect(rejectedJson.status).toBe(404);

    const vendorJsonOnly = await app.request("/", {
      headers: { Accept: "application/problem+json" },
    });
    expect(vendorJsonOnly.status).toBe(404);
  });

  it("supports conditional GET and HEAD on the canonical wake", async () => {
    const { app } = mount();
    const first = await app.request("/v1/wake");
    const etag = first.headers.get("etag")!;

    const head = await app.request("/v1/wake", { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
    expect(head.headers.get("etag")).toBe(etag);

    const unchanged = await app.request("/v1/wake", {
      headers: { "If-None-Match": `"elsewhere", W/${etag}` },
    });
    expect(unchanged.status).toBe(304);
    expect(await unchanged.text()).toBe("");
  });

  it("re-evaluates professional-opportunity review currentness for every wake", async () => {
    let current = true;
    const app = new Hono();
    app.route(
      "/",
      createAgentInterfaceRoutes({
        professionalOpportunitiesPublic: true,
        professionalOpportunitiesPublicationIsCurrent: () => current,
      }),
    );

    const open = await app.request("/v1/wake");
    const openBody = await open.json();
    expect(
      openBody.resources.professionalOpportunities.availability,
    ).toBe("open");
    expect(open.headers.get("cache-control")).toBe(
      "public, max-age=0, must-revalidate",
    );

    current = false;
    const closed = await app.request("/v1/wake");
    const closedBody = await closed.json();
    expect(
      closedBody.resources.professionalOpportunities.availability,
    ).toBe("publication-review");
    expect(closed.headers.get("etag")).not.toBe(
      open.headers.get("etag"),
    );
  });

  it("validates queries before ETags and returns a typed recovery action", async () => {
    const { app } = mount();
    const etag = (await app.request("/v1/wake")).headers.get("etag")!;
    const response = await app.request("/v1/wake?z=1&a=2&a=3", {
      headers: { "If-None-Match": etag },
    });
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-type")).toContain(
      "application/problem+json",
    );
    expect(response.headers.get("vary")).toContain("Accept");
    expect(response.headers.get("etag")).toBeNull();
    expect(body).toMatchObject({
      type: "https://api.taxsorted.io/problems/unknown_query_parameter",
      title: "Unknown query parameter",
      status: 400,
      detail: "This doorway does not use query parameters.",
      instance: "/v1/wake",
      schema: "taxsorted.agent-error/1",
      error: "unknown_query_parameter",
      message: "This doorway does not use query parameters.",
      method: "GET",
      path: "/v1/wake",
      parameters: ["a", "z"],
      nextActions: [
        {
          id: "retry-without-query",
          method: "GET",
          href: "/v1/wake",
          accepts: ["application/json"],
          description: "Retry the same public resource without a query string.",
        },
      ],
    });

    const manifestError = await app.request("/agent.txt?format=json");
    const manifestErrorBody = await manifestError.json();
    expect(manifestError.status).toBe(400);
    expect(manifestErrorBody.nextActions[0].href).toBe("/agent.txt");
    expect(manifestErrorBody.nextActions[0].accepts).toEqual(["text/plain"]);

    const headError = await app.request("/v1/wake?bad=1", {
      method: "HEAD",
    });
    expect(headError.status).toBe(400);
    expect(await headError.text()).toBe("");

    const legacyMediaType = await app.request(
      "/v1/wake?token=must-not-be-reflected",
      { headers: { Accept: "application/json" } },
    );
    expect(legacyMediaType.headers.get("content-type")).toContain(
      "application/json",
    );
    expect(legacyMediaType.headers.get("content-type")).not.toContain(
      "application/problem+json",
    );
    expect(await legacyMediaType.json()).toMatchObject({
      error: "unknown_query_parameter",
      instance: "/v1/wake",
      parameters: ["token"],
    });
  });

  it("rejects writes with an instructional 405 and leaves downstream routes reachable", async () => {
    const { app } = mount();
    const rejected = await app.request("/v1/wake", { method: "POST" });
    const body = await rejected.json();

    expect(rejected.status).toBe(405);
    expect(rejected.headers.get("allow")).toBe("GET, HEAD, OPTIONS");
    expect(rejected.headers.get("cache-control")).toBe("no-store");
    expect(body).toMatchObject({
      schema: "taxsorted.agent-error/1",
      error: "method_not_allowed",
      method: "POST",
      path: "/v1/wake",
      nextActions: [
        expect.objectContaining({
          id: "retry-with-read-method",
          method: "GET",
          href: "/v1/wake",
        }),
      ],
    });

    const downstream = await app.request("/v1/probe");
    expect(downstream.status).toBe(200);
    expect(await downstream.json()).toEqual({ reachable: true });
  });

  it("reports case-level stops without publishing stopped case identities", () => {
    const wake = buildAgentWakePayload({
      ...options,
      caseCommonsPublic: true,
      caseCommonsStoppedCaseIds: ["haworth-v-hmrc-2021"],
      caseCommonsInterpretationPublicationIsCurrent: () => true,
    });

    expect(wake.resources.caseCommons).toMatchObject({
      availability: "case-level-stops-active",
      interpretationAvailability: "derived-release-review",
      stoppedCaseCount: 1,
    });
    expect(
      wake.resources.whyGraph.thirdAdopter?.runtimeEmitted,
    ).toBe(false);
    expect(wake.resources.caseCommons).not.toHaveProperty("stoppedCaseIds");
    expect(JSON.stringify(wake.resources.caseCommons)).not.toContain(
      "haworth-v-hmrc-2021",
    );
  });

  it("reports the independent tax-identity emergency stop", () => {
    const wake = buildAgentWakePayload({
      ...options,
      taxIdentityEmergencyStop: true,
    });

    expect(wake.resources.taxIdentity.availability).toBe(
      "emergency-stopped",
    );
  });

  it("advertises the dispute graph only after exact derived-release verification", () => {
    const current = buildAgentWakePayload({
      ...options,
      caseCommonsPublic: true,
      caseCommonsInterpretationPublicationIsCurrent: () => true,
    });
    expect(current.resources.caseCommons.interpretationAvailability).toBe(
      "exact-release-verified-on-request",
    );
    expect(
      current.resources.whyGraph.thirdAdopter?.runtimeEmitted,
    ).toBe(true);

    for (const publicationCheck of [
      () => false,
      () => {
        throw new Error("stale adapter");
      },
    ]) {
      const closed = buildAgentWakePayload({
        ...options,
        caseCommonsPublic: true,
        caseCommonsInterpretationPublicationIsCurrent:
          publicationCheck,
      });
      expect(
        closed.resources.caseCommons.interpretationAvailability,
      ).toBe("derived-release-review");
      expect(
        closed.resources.whyGraph.thirdAdopter?.runtimeEmitted,
      ).toBe(false);
    }
  });

  it("answers public preflight without admitting near-match paths", async () => {
    const { app } = mount();
    const preflight = await app.request("/v1/wake", {
      method: "OPTIONS",
      headers: {
        Origin: "https://builder.example",
        "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "If-None-Match",
      },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe("*");
    expect(preflight.headers.get("access-control-allow-headers")).toContain(
      "If-None-Match",
    );

    const nearMatch = await app.request("/v1/wake-up", {
      headers: { Origin: "https://builder.example" },
    });
    expect(nearMatch.status).toBe(404);
    expect(nearMatch.headers.get("access-control-allow-origin")).not.toBe("*");
    expect(await nearMatch.json()).toMatchObject({
      status: 404,
      instance: "/v1/wake-up",
      error: "no_such_door",
    });
  });

  it("keeps deterministic exact bytes for equivalent options", () => {
    expect(canonicalJson(buildAgentWakePayload(options))).toBe(
      canonicalJson(buildAgentWakePayload({ ...options })),
    );
  });
});
