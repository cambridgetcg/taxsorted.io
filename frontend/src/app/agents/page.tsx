import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { ShortVersion } from "@/components/ui/short-version";

export const metadata: Metadata = {
  title: "Machine doorway — TaxSorted for AI agents and developers | TaxSorted",
  description:
    "How AI agents and developers orient at TaxSorted without an account: /v1/wake, /v1/agent/tools, /llms.txt, /agent.txt, OpenAPI 3.1, Both Worlds parity and hard boundaries.",
};

interface DiscoveryDoor {
  readonly id: string;
  readonly label: string;
  readonly methodAndPath: string;
  readonly href: string;
  readonly external: boolean;
  readonly format: string;
  readonly purpose: string;
}

const discoveryDoors: readonly DiscoveryDoor[] = [
  {
    id: "wake",
    label: "Agent wake (JSON)",
    methodAndPath: "GET https://api.taxsorted.io/v1/wake",
    href: "https://api.taxsorted.io/v1/wake",
    external: true,
    format: "application/json",
    purpose:
      "One-call stateless orientation: live publication states, resource handles, OpenAPI slices, Both Worlds parity, hard walls and typed nextActions.",
  },
  {
    id: "agent-tools",
    label: "Agent tool catalog (JSON)",
    methodAndPath: "GET https://api.taxsorted.io/v1/agent/tools",
    href: "https://api.taxsorted.io/v1/agent/tools",
    external: true,
    format: "application/json",
    purpose:
      "MCP-annotation-compatible tool definitions with Draft 2020-12 JSON Schemas derived from runtime Zod validators, auth scopes, review stops and validated synthetic examples.",
  },
  {
    id: "llms-txt",
    label: "LLM Markdown guide",
    methodAndPath: "GET /llms.txt",
    href: "/llms.txt",
    external: false,
    format: "text/markdown",
    purpose:
      "Concise Markdown orientation grouping public read doors, stateless computation tools, local-custody routes and epistemic boundaries.",
  },
  {
    id: "agent-txt",
    label: "Flat machine manifest",
    methodAndPath: "GET /agent.txt",
    href: "/agent.txt",
    external: false,
    format: "text/plain",
    purpose:
      "Ordered XENIA-inspired key/value manifest (byte-identical on taxsorted.io, api.taxsorted.io and /.well-known/agent.txt).",
  },
  {
    id: "openapi-public",
    label: "Public read OpenAPI 3.1",
    methodAndPath: "GET https://api.taxsorted.io/openapi-public.json",
    href: "https://api.taxsorted.io/openapi-public.json",
    external: true,
    format: "application/vnd.oai.openapi+json;version=3.1",
    purpose:
      "Bounded public-read specification containing zero secured operations, plus per-domain task slices.",
  },
  {
    id: "openapi-full",
    label: "Full OpenAPI 3.1",
    methodAndPath: "GET https://api.taxsorted.io/openapi.json",
    href: "https://api.taxsorted.io/openapi.json",
    external: true,
    format: "application/vnd.oai.openapi+json;version=3.1",
    purpose:
      "Complete API specification including server-to-server workspace-key endpoints for SDLT, MTD readiness, 2026/27 personal-tax thresholds, 9-box VAT validation and key inspection.",
  },
];

interface ParityRow {
  readonly journey: string;
  readonly humanHref: string;
  readonly humanLabel: string;
  readonly machineLabel: string;
  readonly machineHref: string | null;
  readonly modeLabel: string;
  readonly boundary: string;
}

const bothWorldsRows: readonly ParityRow[] = [
  {
    journey: "MTD for Income Tax readiness",
    humanHref: "/uk/tax-expert",
    humanLabel: "/uk/tax-expert",
    machineLabel: "POST /v1/uk/tax-expert/mtd-income-tax/assessments",
    machineHref: "https://api.taxsorted.io/openapi/tax-expert-uk.json",
    modeLabel: "Same engine · browser-local or workspace-key API",
    boundary:
      "Browser check runs locally with no upload. API requires a server-to-server workspace key (tax-expert:assess), stores no facts, emits a WhyGraph and stops on overdue sources.",
  },
  {
    journey: "Residential SDLT (England & Northern Ireland)",
    humanHref: "/services/advisers",
    humanLabel: "/services/advisers",
    machineLabel: "POST /v1/uk/sdlt/calculations",
    machineHref: "https://api.taxsorted.io/openapi/professional-tools-uk.json",
    modeLabel: "Workspace-key stateless API",
    boundary:
      "Deterministic integer-pence calculation (scope sdlt:calculate) with SHA-256 request hash and dated sources. Complex, unknown or future-dated cases return needs_review.",
  },
  {
    journey: "2026/27 Personal tax thresholds (ANI, HICBC & Tax-Free Childcare)",
    humanHref: "/uk/personal-tax",
    humanLabel: "/uk/personal-tax",
    machineLabel: "POST /v1/uk/personal-tax/thresholds",
    machineHref: "https://api.taxsorted.io/openapi/professional-tools-uk.json",
    modeLabel: "Same engine · browser-local or workspace-key API",
    boundary:
      "Quarter-pence Adjusted Net Income, £100k–£125,140 Personal Allowance taper, £60k–£80k HICBC and Tax-Free Childcare income test (scope personal-tax:assess). Missing inputs stay needs-facts.",
  },
  {
    journey: "9-box UK VAT return validation",
    humanHref: "/vat",
    humanLabel: "/vat",
    machineLabel: "POST /v1/uk/vat/validate",
    machineHref: "https://api.taxsorted.io/openapi/professional-tools-uk.json",
    modeLabel: "Workspace-key stateless API",
    boundary:
      "Pure HMRC 9-box money-contract validator in exact integer pence (scope vat:validate) returning field errors and derived Box 3 / Box 5 totals without contacting HMRC.",
  },
  {
    journey: "Tax Position Passport",
    humanHref: "/passport",
    humanLabel: "/passport",
    machineLabel: "GET /v1/uk/tax-expert/tax-position-passport/schema",
    machineHref:
      "https://api.taxsorted.io/v1/uk/tax-expert/tax-position-passport/schema",
    modeLabel: "Browser-local handover · public JSON Schema",
    boundary:
      "Personal Passports are generated only on the user's device; TaxSorted has no upload or cloud CRUD endpoint. Schema and synthetic example are public API reads.",
  },
  {
    journey: "My tax year, Return preparation & Money records",
    humanHref: "/prepare",
    humanLabel: "/checkup · /prepare · /books",
    machineLabel: "Local device only (no workspace-key API)",
    machineHref: null,
    modeLabel: "Browser & desktop local only",
    boundary:
      "Drafts and books remain in browser/desktop storage with encrypted local export at /backups. Never silently synced to TaxSorted or exposed to remote agents.",
  },
  {
    journey: "VAT return preparation & HMRC sandbox",
    humanHref: "/vat",
    humanLabel: "/vat",
    machineLabel: "Separate passkey browser rail (sandbox only)",
    machineHref: null,
    modeLabel: "HMRC sandbox · not production filing",
    boundary:
      "Connected only to HMRC's sandbox environment through passkey-backed browser sessions; intentionally disconnected from server-to-server workspace keys.",
  },
  {
    journey: "WhyGraph explanation contract",
    humanHref: "/uk/tax-expert",
    humanLabel: "/uk/tax-expert",
    machineLabel: "GET /v1/why-graph & /v1/why-graph/adopters",
    machineHref: "https://api.taxsorted.io/v1/why-graph",
    modeLabel: "Public read API · no auth",
    boundary:
      "Read-only schema and producer registry tracing reached conclusions to facts, rules, sources, challenge routes and explicit gaps. No ingestion route.",
  },
  {
    journey: "UK tax identity framework",
    humanHref: "/uk/tax-identity",
    humanLabel: "/uk/tax-identity",
    machineLabel: "GET /v1/tax-identity/uk",
    machineHref: "https://api.taxsorted.io/v1/tax-identity/uk",
    modeLabel: "Public read API · no auth",
    boundary:
      "Effective-dated legal-form, attribution, nexus, control and obligation dimensions plus synthetic worked examples. Never decides a real taxpayer's status.",
  },
  {
    journey: "UK public-decision & appeal pathways",
    humanHref: "/uk/politics/decisions",
    humanLabel: "/uk/politics/decisions",
    machineLabel: "GET /v1/politics/uk/public-decision-pathways",
    machineHref:
      "https://api.taxsorted.io/v1/politics/uk/public-decision-pathways",
    modeLabel: "Public read API · emergency-stop gated",
    boundary:
      "Dated institutional doors separating policy change, HMRC administration, personal tax appeals and service complaints. Closes under the politics bulk emergency stop.",
  },
];

const hardWalls: readonly string[] = [
  'Supply literal "unknown" where a fact is not known — TaxSorted never silently reads an unknown answer as zero.',
  "Publication gates, overdue-source stops (source_review_required), needs_review outcomes and emergency stops remain authoritative.",
  "Public discovery routes set no cookies, open no browser session, accept only GET/HEAD/OPTIONS and reject query parameters with typed RFC 9457 recovery nextActions.",
  "Stateless computation routes (SDLT, MTD readiness, personal-tax thresholds and VAT validation) require a server-to-server Bearer workspace key from /developers, store zero request facts or answers, set usedForTraining: false and never echo input facts in errors.",
  "GitHub repository guides and issue trackers require a GitHub account and collaborator access; every direct HTTPS public API endpoint listed here remains open without an account.",
];

export default function AgentsDoorwayPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
      <Breadcrumbs
        items={[{ href: "/services", label: "Services" }]}
        current="Machine doorway"
      />

      <header className="mt-6 rounded-[2rem] border border-line bg-white p-6 shadow-sm sm:p-10">
        <p className="text-xs font-semibold uppercase tracking-wide text-accent">
          Both worlds · machine doorway
        </p>
        <h1 className="mt-3 max-w-4xl text-4xl font-bold tracking-tight text-ink sm:text-5xl">
          One engine. Two worlds.
        </h1>
        <p className="mt-4 max-w-3xl text-lg text-ink-soft">
          Every UK tax rule a person reads on TaxSorted has either a matching
          machine contract or an explicit local-custody boundary. Start with one
          read-only call — no account, no cookies, no hidden writes.
        </p>

        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href="/developers"
            className="inline-flex min-h-11 items-center rounded-full bg-accent px-5 text-base font-medium text-white hover:bg-accent-deep"
          >
            Get a free API key
          </Link>
          <a
            href="https://api.taxsorted.io/v1/wake"
            className="inline-flex min-h-11 items-center rounded-full border border-line-strong px-5 text-base font-medium text-ink hover:bg-accent-soft"
          >
            GET /v1/wake
          </a>
          <a
            href="https://api.taxsorted.io/v1/agent/tools"
            className="inline-flex min-h-11 items-center rounded-full border border-line px-5 text-base font-medium text-ink hover:bg-accent-soft"
          >
            GET /v1/agent/tools
          </a>
          <a
            href="/llms.txt"
            className="inline-flex min-h-11 items-center rounded-full border border-line px-5 text-base font-medium text-ink hover:bg-accent-soft"
          >
            Read /llms.txt
          </a>
          <a
            href="/agent.txt"
            className="inline-flex min-h-11 items-center rounded-full border border-line px-5 text-base font-medium text-ink hover:bg-accent-soft"
          >
            Read /agent.txt
          </a>
        </div>

        <ShortVersion className="mt-6 max-w-3xl">
          <li>
            Public discovery (<code className="rounded bg-paper px-1">/v1/wake</code>,{" "}
            <code className="rounded bg-paper px-1">/v1/agent/tools</code>,{" "}
            <code className="rounded bg-paper px-1">/llms.txt</code> and{" "}
            <code className="rounded bg-paper px-1">/agent.txt</code>) is free,
            read-only and sessionless.
          </li>
          <li>
            Stateless computation endpoints (SDLT, MTD readiness, personal-tax
            thresholds and VAT validation) use a self-service server-to-server
            workspace key from{" "}
            <Link href="/developers" className="text-accent underline underline-offset-4">
              /developers
            </Link>{" "}
            (50 live + 250 test free calls/month), store no facts and never train
            on caller data.
          </li>
          <li>
            Personal preparation (<code className="rounded bg-paper px-1">/prepare</code>,{" "}
            <code className="rounded bg-paper px-1">/books</code>,{" "}
            <code className="rounded bg-paper px-1">/passport</code>) stays on
            the user&apos;s device and is never exposed through remote API keys.
          </li>
        </ShortVersion>
      </header>

      <section className="mt-12" aria-labelledby="discovery-doors-heading">
        <h2
          id="discovery-doors-heading"
          className="text-3xl font-bold tracking-tight text-ink"
        >
          Start without credentials
        </h2>
        <p className="mt-2 max-w-3xl text-base text-ink-soft">
          Every door below supports <code className="rounded bg-paper px-1">GET</code>,{" "}
          <code className="rounded bg-paper px-1">HEAD</code> and{" "}
          <code className="rounded bg-paper px-1">OPTIONS</code> with strong{" "}
          <code className="rounded bg-paper px-1">ETag</code> validation and{" "}
          <code className="rounded bg-paper px-1">Access-Control-Allow-Origin: *</code>.
        </p>

        <div className="mt-6 grid gap-5 md:grid-cols-2">
          {discoveryDoors.map((door) => (
            <article
              key={door.id}
              className="flex flex-col justify-between rounded-3xl border border-line bg-white p-6 shadow-sm"
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xl font-semibold text-ink">{door.label}</h3>
                  <span className="rounded-full border border-line bg-paper px-3 py-1 text-xs font-medium text-ink-soft">
                    {door.format}
                  </span>
                </div>
                <p className="mt-2 font-mono text-sm text-accent">
                  {door.methodAndPath}
                </p>
                <p className="mt-3 text-base text-ink-soft">{door.purpose}</p>
              </div>
              <div className="mt-4">
                <a
                  href={door.href}
                  className="inline-flex min-h-11 items-center text-base font-medium text-accent underline underline-offset-4 hover:text-accent-deep"
                >
                  Open {door.label}
                  {door.external ? <span aria-hidden="true"> ↗</span> : null}
                </a>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="mt-14" aria-labelledby="both-worlds-heading">
        <h2
          id="both-worlds-heading"
          className="text-3xl font-bold tracking-tight text-ink"
        >
          Both worlds: human routes and machine contracts
        </h2>
        <p className="mt-2 max-w-3xl text-base text-ink-soft">
          One rule engine serves both sides where appropriate, and states plainly
          where personal records stay local to the person&apos;s own device.
        </p>

        <div className="mt-6 space-y-4">
          {bothWorldsRows.map((row) => (
            <article
              key={row.journey}
              className="rounded-3xl border border-line bg-white p-6 shadow-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <h3 className="text-xl font-semibold text-ink">{row.journey}</h3>
                <span className="rounded-full border border-dashed border-line-strong bg-paper px-3 py-1 text-xs font-medium text-ink">
                  {row.modeLabel}
                </span>
              </div>
              <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
                <div>
                  <dt className="font-semibold uppercase tracking-wide text-ink-soft">
                    Human door
                  </dt>
                  <dd className="mt-1">
                    <Link
                      href={row.humanHref}
                      className="font-mono text-accent underline underline-offset-4 hover:text-accent-deep"
                    >
                      {row.humanLabel}
                    </Link>
                  </dd>
                </div>
                <div>
                  <dt className="font-semibold uppercase tracking-wide text-ink-soft">
                    Machine contract
                  </dt>
                  <dd className="mt-1 font-mono text-ink">
                    {row.machineHref ? (
                      <a
                        href={row.machineHref}
                        className="text-accent underline underline-offset-4 hover:text-accent-deep"
                      >
                        {row.machineLabel} ↗
                      </a>
                    ) : (
                      <span>{row.machineLabel}</span>
                    )}
                  </dd>
                </div>
              </dl>
              <p className="mt-3 text-base text-ink-soft">{row.boundary}</p>
            </article>
          ))}
        </div>
      </section>

      <section
        className="mt-14 rounded-3xl border border-line bg-white p-6 shadow-sm sm:p-8"
        aria-labelledby="quick-recipes-heading"
      >
        <h2
          id="quick-recipes-heading"
          className="text-3xl font-bold tracking-tight text-ink"
        >
          Quick verification recipes
        </h2>
        <p className="mt-2 max-w-3xl text-base text-ink-soft">
          All public calls work straight from a terminal. Authenticated task calls
          use a self-service server-to-server workspace key minted on{" "}
          <Link
            href="/developers"
            className="font-medium text-accent underline underline-offset-4 hover:text-accent-deep"
          >
            /developers
          </Link>{" "}
          (50 live + 250 test free calls/month; no browser Bearer CORS).
        </p>

        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <div>
            <h3 className="text-lg font-semibold text-ink">
              1. Orient and fetch machine tool schemas (public)
            </h3>
            <pre className="mt-2 overflow-x-auto rounded-2xl border border-line bg-paper p-4 text-sm text-ink">
              <code>{`curl -sS https://api.taxsorted.io/v1/wake
curl -sS https://api.taxsorted.io/v1/agent/tools
curl -sS https://api.taxsorted.io/llms.txt`}</code>
            </pre>
          </div>
          <div>
            <h3 className="text-lg font-semibold text-ink">
              2. Check key scopes before sending tax facts (workspace key)
            </h3>
            <pre className="mt-2 overflow-x-auto rounded-2xl border border-line bg-paper p-4 text-sm text-ink">
              <code>{`curl -sS https://api.taxsorted.io/v1/api-workspace \\
  -H "Authorization: Bearer \${TAXSORTED_API_KEY}"`}</code>
            </pre>
          </div>
        </div>
      </section>

      <section
        className="mt-14 rounded-3xl border border-line bg-white p-6 shadow-sm sm:p-8"
        aria-labelledby="hard-walls-heading"
      >
        <h2
          id="hard-walls-heading"
          className="text-3xl font-bold tracking-tight text-ink"
        >
          Walls kept by this doorway
        </h2>
        <ul className="mt-4 max-w-3xl list-disc space-y-2 pl-5 text-base text-ink-soft">
          {hardWalls.map((wall) => (
            <li key={wall}>{wall}</li>
          ))}
        </ul>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href="/trust"
            className="inline-flex min-h-11 items-center rounded-full border border-line px-5 text-base font-medium text-ink hover:bg-accent-soft"
          >
            Trust and boundaries
          </Link>
          <Link
            href="/uk/tax-expert"
            className="inline-flex min-h-11 items-center rounded-full border border-line px-5 text-base font-medium text-ink hover:bg-accent-soft"
          >
            Check my tax position
          </Link>
          <Link
            href="/from-the-builders"
            className="inline-flex min-h-11 items-center rounded-full border border-line px-5 text-base font-medium text-ink hover:bg-accent-soft"
          >
            From the builders
          </Link>
        </div>
      </section>
    </div>
  );
}
