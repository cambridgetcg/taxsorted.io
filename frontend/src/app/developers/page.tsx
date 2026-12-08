import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { BoundaryNote } from "@/components/ui/boundary-note";
import { ShortVersion } from "@/components/ui/short-version";
import { DevelopersClient } from "./developers-client";

export const metadata: Metadata = {
  title: "Developer API & self-service keys — TaxSorted.io",
  description:
    "Self-service UK tax computation API keys, transparent GBP pricing, quarter-pence deterministic engines and hard privacy boundaries.",
};

const PRICING_TIERS = [
  {
    name: "Developer Sandbox",
    price: "£0 / month",
    included: "50 live + 250 test calls / month",
    rateLimit: "10 req / min",
    notes: "Self-service with a passkey. No card required. Full WhyGraph and source citations.",
  },
  {
    name: "Pay-As-You-Go Credits",
    price: "From £10 prepaid",
    included: "2p standard · 5p deep assessment",
    rateLimit: "20 req / min",
    notes: "Prepaid GBP credits via Stripe. Hard stop at £0.00 — never auto-bills your card.",
  },
  {
    name: "Builder / Firm",
    price: "£49 / month (£490 / year)",
    included: "5,000 live + 2,500 test calls / month",
    rateLimit: "30 req / min",
    notes: "Multi-key rotation, audit trail, UK GDPR DPA and optional 1p/call credit fallback.",
  },
  {
    name: "Platform / Scale",
    price: "£199 / month (£1,990 / year)",
    included: "35,000 live + 10,000 test calls / month",
    rateLimit: "60 req / min",
    notes: "Higher burst limits, priority Budget and HMRC rule updates and SLA path.",
  },
] as const;

const ENDPOINTS = [
  {
    method: "POST",
    path: "/v1/uk/sdlt/calculations",
    scope: "sdlt:calculate",
    payg: "2p",
    summary:
      "Residential SDLT for one dwelling in England or Northern Ireland. Integer pence, SHA-256 request hash and explicit needs_review stops.",
  },
  {
    method: "POST",
    path: "/v1/uk/vat/validate",
    scope: "vat:validate",
    payg: "2p",
    summary:
      "Pure 9-box HMRC VAT (MTD) v1.0 wire validation and exact integer-pence Box 3 / Box 5 totals verification. No HMRC connection.",
  },
  {
    method: "POST",
    path: "/v1/uk/tax-expert/mtd-income-tax/assessments",
    scope: "tax-expert:assess",
    payg: "5p",
    summary:
      "MTD for Income Tax readiness classification with traversable WhyGraph and dated legislation/HMRC sources. Overdue source stops are never billed.",
  },
  {
    method: "POST",
    path: "/v1/uk/personal-tax/thresholds",
    scope: "personal-tax:assess",
    payg: "5p",
    summary:
      "2026/27 quarter-pence Adjusted Net Income, Personal Allowance taper (£100k–£125,140), HICBC (£60k–£80k) and Tax-Free Childcare income test.",
  },
] as const;

export default function DevelopersPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
      <Breadcrumbs
        items={[
          { href: "/services", label: "Services" },
          { href: "/agents", label: "Machine doorway" },
        ]}
        current="Developer API"
      />

      <header className="mt-6 rounded-[2rem] border border-line bg-surface p-6 shadow-sm sm:p-10">
        <p className="section-label">Developer console · stateless compute API</p>
        <h1 className="mt-3 max-w-4xl text-4xl font-bold tracking-tight text-ink sm:text-5xl">
          Deterministic UK tax API.
        </h1>
        <p className="mt-4 max-w-3xl text-lg text-ink-soft">
          Exact integer-pence and quarter-pence UK tax engines behind server-to-server workspace
          keys. Consumer TaxSorted, local books, TaxSorted Local and public open-data reads remain
          free forever.
        </p>

        <ShortVersion className="mt-6 max-w-3xl">
          <li>
            Start free with a passkey: <strong>50 live + 250 test calls/month</strong>, no card
            required.
          </li>
          <li>
            <code className="rounded bg-paper px-1">4xx</code>/
            <code className="rounded bg-paper px-1">5xx</code> errors,{" "}
            <code className="rounded bg-paper px-1">ts_test_</code> keys and overdue-source stops (
            <code className="rounded bg-paper px-1">source_review_required</code>) are{" "}
            <strong>never billed</strong>.
          </li>
          <li>
            Stateless by contract: request facts and results are never stored in application
            databases and never used for training (
            <code className="rounded bg-paper px-1">usedForTraining: false</code>).
          </li>
        </ShortVersion>
      </header>

      <div className="mt-10">
        <DevelopersClient />
      </div>

      {/* Four endpoints */}
      <section className="mt-14" aria-labelledby="endpoints-heading">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2
            id="endpoints-heading"
            className="text-3xl font-bold tracking-tight text-ink"
          >
            Stateless compute endpoints
          </h2>
          <a
            href="https://api.taxsorted.io/openapi/professional-tools-uk.json"
            className="text-sm font-medium text-accent underline underline-offset-4 hover:text-accent-deep"
          >
            Read OpenAPI 3.1 slice ↗
          </a>
        </div>
        <div className="mt-6 grid gap-5 md:grid-cols-2">
          {ENDPOINTS.map((ep) => (
            <article
              key={ep.path}
              className="rounded-3xl border border-line bg-surface p-6 shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-xs font-bold uppercase tracking-wide text-accent">
                  {ep.method}
                </span>
                <span className="rounded-full border border-line bg-paper px-3 py-1 font-mono text-xs text-ink">
                  {ep.scope} · {ep.payg} PAYG
                </span>
              </div>
              <p className="mt-2 break-all font-mono text-sm font-semibold text-ink">
                https://api.taxsorted.io{ep.path}
              </p>
              <p className="mt-3 text-sm leading-6 text-ink-soft">{ep.summary}</p>
            </article>
          ))}
        </div>
      </section>

      {/* Transparent GBP pricing */}
      <section className="mt-14" aria-labelledby="pricing-heading">
        <h2 id="pricing-heading" className="text-3xl font-bold tracking-tight text-ink">
          Transparent GBP pricing
        </h2>
        <p className="mt-2 max-w-3xl text-base text-ink-soft">
          Revenue from hosted developer compute sustains the free UK tax commons without turning
          personal tools into paywalls, ads or data brokering.
        </p>

        <div className="mt-6 grid gap-5 md:grid-cols-2">
          {PRICING_TIERS.map((tier) => (
            <article
              key={tier.name}
              className="rounded-3xl border border-line bg-surface p-6 shadow-sm"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-xl font-semibold text-ink">{tier.name}</h3>
                <span className="font-mono text-base font-bold text-ink">{tier.price}</span>
              </div>
              <p className="mt-2 font-mono text-xs text-ink-soft">
                {tier.included} · {tier.rateLimit}
              </p>
              <p className="mt-3 text-sm leading-6 text-ink-soft">{tier.notes}</p>
            </article>
          ))}
        </div>

        <BoundaryNote label="BILLING & LEGAL ENTITY DISCLOSURE" className="mt-6">
          <p>
            Hosted API billing is operated by <strong>Mindicraft Limited</strong> (England &amp;
            Wales, Co. no. 13782045) in GBP via Stripe. Mindicraft Limited is currently below the UK
            VAT registration threshold, so no VAT is added to invoices. Valid{" "}
            <code className="rounded bg-surface px-1">needs_review</code> outcomes on live keys are
            billed as completed determinations;{" "}
            <code className="rounded bg-surface px-1">source_review_required</code> stops and{" "}
            <code className="rounded bg-surface px-1">4xx</code>/
            <code className="rounded bg-surface px-1">5xx</code> responses are never billed.
            TaxSorted.io is not connected to taxsorted.co.uk or to Tax-Sorted Ltd.
          </p>
        </BoundaryNote>

        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href="/agents"
            className="inline-flex min-h-11 items-center rounded-full border border-line-strong px-5 text-base font-medium text-ink hover:bg-accent-soft"
          >
            Machine doorway (/agents)
          </Link>
          <Link
            href="/philosophy"
            className="inline-flex min-h-11 items-center rounded-full border border-line-strong px-5 text-base font-medium text-ink hover:bg-accent-soft"
          >
            Philosophy &amp; money boundary
          </Link>
          <Link
            href="/trust"
            className="inline-flex min-h-11 items-center rounded-full border border-line-strong px-5 text-base font-medium text-ink hover:bg-accent-soft"
          >
            Trust and boundaries
          </Link>
        </div>
      </section>
    </div>
  );
}
