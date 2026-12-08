import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import Ajv2020 from "ajv/dist/2020.js";
import { apiCors, isPublicCivicPath } from "../cors.js";
import { noSuchDoorProblem } from "../problem-details.js";
import { createAgentInterfaceRoutes } from "../routes/agent-interface.js";
import {
  AgentToolsCatalogSchema,
  agentToolsPath,
  buildAgentToolsCatalog,
  llmsTxtMarkdown,
  llmsTxtPath,
  wellKnownLlmsTxtPath,
} from "../routes/agent-tools.js";

function mount() {
  const app = new Hono();
  let sessionCalls = 0;
  app.use("*", apiCors);
  app.route("/", createAgentInterfaceRoutes());
  app.use("/v1/*", async (c, next) => {
    sessionCalls += 1;
    c.header("Set-Cookie", "ts_session=should-not-exist; HttpOnly");
    await next();
  });
  app.notFound(noSuchDoorProblem);
  return { app, sessionCalls: () => sessionCalls };
}

describe("agent tool catalog and /llms.txt", () => {
  it("admits exact /llms.txt, /.well-known/llms.txt and /v1/agent/tools paths in public CORS", () => {
    for (const path of [llmsTxtPath, wellKnownLlmsTxtPath, agentToolsPath]) {
      expect(isPublicCivicPath(path), path).toBe(true);
    }
    for (const path of [
      "/llms.txt-evil",
      "/.well-known/llms.txt/extra",
      "/v1/agent/tools/extra",
      "/v1/agent/tools-evil",
    ]) {
      expect(isPublicCivicPath(path), path).toBe(false);
    }
  });

  it("serves byte-identical /llms.txt across API, well-known mirror and static public file", async () => {
    const { app, sessionCalls } = mount();
    const primary = await app.request(llmsTxtPath, {
      headers: { Origin: "https://agent.example", Cookie: "existing=1" },
    });
    const mirror = await app.request(wellKnownLlmsTxtPath);
    const body = await primary.text();

    expect(primary.status).toBe(200);
    expect(primary.headers.get("content-type")).toBe(
      "text/markdown; charset=utf-8",
    );
    expect(primary.headers.get("x-schema-version")).toBe("taxsorted.llms-txt/1");
    expect(primary.headers.get("access-control-allow-origin")).toBe("*");
    expect(primary.headers.get("set-cookie")).toBeNull();
    expect(primary.headers.get("etag")).toMatch(/^"sha256-[a-f0-9]{64}"$/);
    expect(primary.headers.get("link")).toContain(
      '</llms.txt>; rel="canonical"; type="text/markdown"',
    );
    expect(body).toBe(llmsTxtMarkdown);
    expect(await mirror.text()).toBe(body);
    expect(mirror.headers.get("etag")).toBe(primary.headers.get("etag"));
    expect(sessionCalls()).toBe(0);

    const staticFile = await readFile(
      new URL("../../../frontend/public/llms.txt", import.meta.url),
      "utf8",
    );
    expect(staticFile).toBe(body);

    const head = await app.request(llmsTxtPath, { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
    expect(head.headers.get("etag")).toBe(primary.headers.get("etag"));

    const unchanged = await app.request(wellKnownLlmsTxtPath, {
      headers: { "If-None-Match": primary.headers.get("etag")! },
    });
    expect(unchanged.status).toBe(304);
    expect(await unchanged.text()).toBe("");

    const badQuery = await app.request(`${llmsTxtPath}?raw=1`);
    expect(badQuery.status).toBe(400);
    expect(await badQuery.json()).toMatchObject({
      error: "unknown_query_parameter",
      nextActions: [{ method: "GET", href: llmsTxtPath, accepts: ["text/markdown"] }],
    });

    const badMethod = await app.request(llmsTxtPath, { method: "POST" });
    expect(badMethod.status).toBe(405);
    expect(badMethod.headers.get("allow")).toBe("GET, HEAD, OPTIONS");
  });

  it("serves a sessionless, cacheable MCP-annotation-compatible tool catalog at /v1/agent/tools", async () => {
    const { app, sessionCalls } = mount();
    const response = await app.request(agentToolsPath, {
      headers: { Origin: "https://agent.example", Cookie: "existing=1" },
    });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(
      "application/json; charset=utf-8",
    );
    expect(response.headers.get("x-schema-version")).toBe(
      "taxsorted.agent-tools/1",
    );
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("etag")).toMatch(/^"sha256-[a-f0-9]{64}"$/);
    expect(response.headers.get("link")).toContain(
      '</v1/agent/tools>; rel="canonical"; type="application/json"',
    );
    expect(sessionCalls()).toBe(0);

    const parsed = AgentToolsCatalogSchema.parse(body);
    expect(parsed).toEqual(buildAgentToolsCatalog());
    expect(parsed.toolCount).toBe(parsed.tools.length);
    expect(parsed.publicToolCount + parsed.credentialedToolCount).toBe(
      parsed.toolCount,
    );
    expect(parsed.boundaries).toMatchObject({
      sessionCreated: false,
      cookiesSet: false,
      storesRequestFacts: false,
      usedForTraining: false,
      filesWithHmrc: false,
      directIdentifiersRequested: false,
      browserBearerAuthSupported: false,
    });

    const head = await app.request(agentToolsPath, { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
    expect(head.headers.get("etag")).toBe(response.headers.get("etag"));

    const unchanged = await app.request(agentToolsPath, {
      headers: { "If-None-Match": response.headers.get("etag")! },
    });
    expect(unchanged.status).toBe(304);
    expect(await unchanged.text()).toBe("");

    const badQuery = await app.request(`${agentToolsPath}?filter=sdlt`);
    expect(badQuery.status).toBe(400);
    expect(await badQuery.json()).toMatchObject({
      error: "unknown_query_parameter",
      nextActions: [
        { method: "GET", href: agentToolsPath, accepts: ["application/json"] },
      ],
    });

    const badMethod = await app.request(agentToolsPath, { method: "POST" });
    expect(badMethod.status).toBe(405);
    expect(badMethod.headers.get("allow")).toBe("GET, HEAD, OPTIONS");
  });

  it("emits Ajv-valid Draft 2020-12 inputSchemas that accept every tool's exampleInput and reject malformed payloads", () => {
    const catalog = buildAgentToolsCatalog();
    const ajv = new Ajv2020({
      allErrors: true,
      strict: true,
      validateFormats: false,
    });

    const names = new Set<string>();
    for (const tool of catalog.tools) {
      expect(names.has(tool.name)).toBe(false);
      names.add(tool.name);

      expect(tool.annotations).toEqual({
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      });

      const validate = ajv.compile(tool.inputSchema);
      expect(validate(tool.exampleInput), `${tool.name} exampleInput`).toBe(true);

      // Every schema must reject unexpected extra top-level properties.
      expect(
        validate({ ...tool.exampleInput, unexpectedSecretField: "nope" }),
        `${tool.name} rejects unknown extra property`,
      ).toBe(false);
    }

    const sdlt = catalog.tools.find(
      (tool) => tool.name === "taxsorted_uk_sdlt_calculate",
    );
    const mtd = catalog.tools.find(
      (tool) => tool.name === "taxsorted_uk_mtd_income_tax_assess",
    );
    expect(sdlt?.auth).toMatchObject({
      mode: "bearer-workspace-key",
      requiredScope: "sdlt:calculate",
      intendedClient: "server-to-server",
    });
    expect(mtd?.auth).toMatchObject({
      mode: "bearer-workspace-key",
      requiredScope: "tax-expert:assess",
      intendedClient: "server-to-server",
    });
  });

  it("maps Both Worlds journeys honestly across public, workspace-key, local-only and sandbox modes", () => {
    const catalog = buildAgentToolsCatalog();
    const byId = new Map(catalog.bothWorlds.map((row) => [row.id, row]));

    expect(byId.get("mtd-income-tax-readiness")).toMatchObject({
      mode: "credentialed-stateless-api",
      sameEngine: true,
      machineMethod: "POST",
    });
    expect(byId.get("my-tax-year-and-preparation")).toMatchObject({
      mode: "browser-local-only",
      machineHref: null,
      machineMethod: null,
    });
    expect(byId.get("money-records-and-books")).toMatchObject({
      mode: "browser-local-only",
      machineHref: null,
    });
    expect(byId.get("vat-return-sandbox")).toMatchObject({
      mode: "browser-hmrc-sandbox",
      machineHref: null,
    });
  });
});
