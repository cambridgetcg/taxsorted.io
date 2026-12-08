// Public reference data is meant to be reusable by anyone. Tax routes keep their
// narrower credentialed browser policy; the two policies never overlap.

import type { Context, Next } from "hono";
import { cors } from "hono/cors";
import { config } from "./config.js";
import {
  professionalToolsOpenApiPath,
  professionalToolsPath,
} from "./professional-tools-contract.js";
import { apiPlansPath } from "./routes/api-plans.js";

const publicCivicCors = cors({
  origin: "*",
  allowMethods: ["GET", "HEAD", "OPTIONS"],
  allowHeaders: ["Content-Type", "If-None-Match"],
  exposeHeaders: [
    "ETag",
    "X-Corpus-Version",
    "X-Corpus-Reviewed-On",
    "X-Corpus-Retrieved-On",
    "Link",
    "Content-Disposition",
    "Content-Location",
    "Last-Modified",
    "X-Dataset-Id",
    "X-Dataset-Version",
    "X-Schema-Version",
    "X-TaxSorted-Why-Graph-Adopter",
    "X-Record-Count",
    "X-Checksum-SHA256",
  ],
  maxAge: 86_400,
});

const publicCivicBases = [
  "/v1/open-data",
  "/v1/politics/uk",
  "/v1/tax-system/uk",
  "/v1/tax-identity/uk",
  "/v1/tax-industry/uk",
  "/v1/charities/uk",
  "/v1/public-funding/uk",
  "/v1/accountability/uk",
  "/v1/case-commons/uk",
  "/v1/professional-opportunities/uk",
  "/v1/why-graph",
];

const publicAgentPaths = new Set([
  "/",
  "/agent.txt",
  "/.well-known/agent.txt",
  "/llms.txt",
  "/.well-known/llms.txt",
  "/v1/wake",
  "/v1/agent/tools",
  "/v1/health",
  "/v1/uk/tax-expert",
  "/v1/uk/tax-expert/tax-position-passport/schema",
  "/v1/uk/tax-expert/tax-position-passport/examples/mtd-income-tax",
  professionalToolsPath,
  apiPlansPath,
]);

const publicOpenApiPaths = new Set([
  "/openapi.json",
  "/openapi-public.json",
  "/openapi/tax-system-uk.json",
  "/openapi/tax-identity-uk.json",
  "/openapi/tax-industry-uk.json",
  "/openapi/charities-uk.json",
  "/openapi/public-funding-uk.json",
  "/openapi/politics-uk.json",
  "/openapi/accountability-uk.json",
  "/openapi/case-commons-uk.json",
  "/openapi/professional-opportunities-uk.json",
  "/openapi/tax-expert-uk.json",
  professionalToolsOpenApiPath,
  "/openapi/why-graph.json",
]);

export function isPublicCivicPath(path: string) {
  return (
    publicAgentPaths.has(path) ||
    publicOpenApiPaths.has(path) ||
    publicCivicBases.some(
      (base) => path === base || path.startsWith(`${base}/`),
    )
  );
}

const taxCors = cors({
  origin: config.corsOrigins,
  credentials: true,
  allowHeaders: [
    "Content-Type",
    "Gov-Test-Scenario",
    // Mirrors CLIENT_ALLOWLIST in fraud.ts — only the browser-observable
    // headers WEB_APP_VIA_SERVER actually names (research §1). Plugins and
    // Do-Not-Track were dropped from the required list (research lines
    // 76-82) and are not collected or forwarded.
    "Gov-Client-Timezone",
    "Gov-Client-Screens",
    "Gov-Client-Window-Size",
    "Gov-Client-Browser-JS-User-Agent",
  ],
});

export function apiCors(c: Context, next: Next) {
  return isPublicCivicPath(c.req.path)
    ? publicCivicCors(c, next)
    : taxCors(c, next);
}
