# G3 Money-Boundary Review & Addendum — Paid Agent API Services

**Date:** 2026-12-08  
**Decision ID:** G3-A (narrows standing decision G3 in [2026-07-03-taxsorted-uk-commons-design.md](superpowers/specs/2026-07-03-taxsorted-uk-commons-design.md))  
**Accountable human owner:** Yu  
**Operating entity:** Mindicraft Limited (UK private company limited by shares, company no. `13782045`)  
**Selected billing rail:** Stripe (GBP primary; native path to Stripe Machine Payments Protocol / HTTP `402`)  
**Current runtime status:** **Recorded boundary review — paid checkout and self-service paid keys are NOT live yet.**

---

## 1. Purpose of this review

[PHILOSOPHY.md](../PHILOSOPHY.md), [PRINCIPLES.md](../PRINCIPLES.md) and [PEOPLE-POWER-TAX-FRAMEWORK.md](PEOPLE-POWER-TAX-FRAMEWORK.md) require a fresh written regulatory, privacy and incentive review before any commercial funding route touches TaxSorted.

Operating a reliable, HMRC-aligned, source-verified UK tax engine carries recurring cash costs (hosting, automated CI, penetration testing, desktop code signing, insurance, active-company filings and qualified UK tax source reviews). This addendum records the narrow funding boundary approved by **Yu** on **2026-12-08**:

- **The public & consumer commons stays £0 forever.** Every individual, sole trader, landlord, charity researcher or citizen using TaxSorted's guides, calculators, browser-local Starter Books, Return Preparation, Tax Position Passport, `TaxSorted Local`, public read/open-data APIs or (once recognised) simple-affairs consumer filing pays nothing.
- **Commercial machine/agent compute APIs and commercial AGPL dual-licensing may be funded via Stripe under Mindicraft Limited.** Businesses, software platforms, conveyancers, fintechs, accountancy tools and AI agents that rely on TaxSorted's hosted deterministic compute endpoints (`POST /v1/uk/*`) for volume, SLA, compliance packs or proprietary embedding fund the infrastructure that keeps the commons free.

---

## 2. Permanent non-negotiable walls

No pricing plan, enterprise deal, Stripe integration or agent-payment flow may violate any of these rules:

1. **Never gate public law or a person's understandable record.** Public guides, primary-law citations, open-data endpoints (`/v1/wake`, `/v1/agent/tools`, `/llms.txt`, `/agent.txt`, `/v1/open-data`, `/v1/why-graph`, OpenAPI slices), browser-local preparation/books and encrypted local backup/export remain free without a paywall or trial cliff.
2. **Money never steers the answer.** Paying more never changes a tax calculation, suppresses a `needs_review` stop, hides a caveat, alters option prominence or earns a commission/referral fee from a bank, software vendor or tax firm.
3. **No contingent refund or tax-saving fees.** TaxSorted never charges a percentage of any tax refund, claim or displayed saving, and never sells claimant leads.
4. **Identical accuracy, citations and privacy across free and paid API tiers.** Free Developer Sandbox and paid API plans execute the exact same deterministic engine, emit the same `WhyGraph` and dated sources, store zero taxpayer facts (`storesRequestFacts: false`) and set `usedForTraining: false`.
5. **Non-billable failures.** Callers are never billed for `4xx` input/auth errors, `5xx` server errors, `test`-mode keys or **`source_review_required`** (TaxSorted's own overdue-source stop). Only completed deterministic evaluations on `live` keys (`200`, including explicit `needs_review` stops that return exact missing facts and citations) are billable.
6. **No surprise bills or dark patterns.** Pay-as-you-go agent usage uses prepaid integer-pence credits (hard stop at `0p`) or explicit opt-in spend caps; subscriptions default to a clean `429 quota_exceeded` stop at quota rather than silent runaway overages. Prices are stated plainly in GBP, with VAT status stated honestly.

---

## 3. Approved commercial scope (planned; not live yet)

| Surface | Free / Commons | Commercial (Mindicraft Ltd via Stripe) |
|---|---|---|
| Consumer web & `TaxSorted Local` | **£0 forever** (all guides, calculators, local Books, Prepare, Passport, backups, open data) | None — no consumer paywall or donation ramp inside TaxSorted |
| Public read & discovery APIs | **£0 forever** (sessionless `GET`/`HEAD`, fair-use edge limits) | None |
| Hosted Agent & Developer Compute API (`POST /v1/uk/*`) | **Developer Sandbox: £0** (free monthly `test` + small `live` allowance, no card required) | **Pay-As-You-Go Credits** (prepaid GBP packs via Stripe Checkout, 2p–5p per billable call; Phase 2 opt-in HTTP `402` via Stripe MPP) · **Builder / Firm** (£49/mo or £490/yr) · **Platform / Scale** (£199/mo or £1,990/yr, SLA & rule-change webhooks) |
| Closed-source engine embedding | **AGPL-3.0** open-source terms (once repository is published) | **Commercial Dual Licence** (annual invoice via Mindicraft Limited) for organisations embedding `@taxsorted/engine` inside proprietary software without AGPL reciprocity |

Exact tier numbers and limits may be adjusted before launch without reopening the boundary, provided every wall in §2 stays intact. Adding **consumer paid tiers**, **multi-client adviser hosting with stored client data** or **paid human advice** requires a separate written boundary review.

---

## 4. Regulatory boundary review (checked 2026-12-08; not formal legal advice)

| Regime | Current analysis for stateless B2B/Agent compute APIs | Hard boundary / tripwire |
|---|---|---|
| **HMRC Mandatory Tax Adviser Registration (MMTAR, live May 2026)** | Statutory software-provider exemption excludes providers who solely supply technical tax/accounting software tools rather than interacting with HMRC on behalf of clients or supplying bespoke tax advice. | **Do not** offer paid human tax advice, client representation, HMRC filing-on-behalf-of-third-parties or managed tax bureau services under API plans without registering as a tax adviser first. |
| **MLR 2017 / AML supervision (`ECSH43531`)** | Supplying deterministic rule-computation infrastructure without preparing accounts/returns for clients or analysing client books as an Accountancy Service Provider falls outside ASP supervision. | Keep compute endpoints strictly stateless, advisory (`effect: "advisory"`) and self-operated by the calling firm/developer, who retains all client-matter and professional-review duties. |
| **FCA financial-promotions / regulated advice** | Arithmetic threshold tools (ANI, £100k taper, HICBC, Tax-Free Childcare income condition, SDLT) compute statutory outcomes from caller-supplied facts without recommending a pension, ISA, lender, security or provider. | Never emit personalised product, pension-provider or investment recommendations in API responses. |
| **Corporate, tax & VAT (Mindicraft Limited, `13782045`)** | Charging fees ends dormant-company eligibility. Mindicraft Limited must notify HMRC that it is active for Corporation Tax within 3 months of first trading activity and file active micro-entity accounts + CT600. While rolling 12-month taxable turnover remains below the £90,000 UK VAT registration threshold (and unless voluntarily registered), no VAT is charged and pricing states this explicitly. | Enable Stripe Tax with UK VAT number before crossing the £90,000 threshold (or upon voluntary registration). |
| **Trade mark & naming clearance (G1)** | [BRAND.md](design/brand/BRAND.md#L48-L58) and `regs/research/naming-clearance.md` record `MTDsorted®` (UK00003882443, classes 9/35/42), `taxsorted.co.uk` (CIS refund firm) and `Tax-Sorted Ltd`. Commercial paid software carries higher practical enforcement risk than a free commons. | Obtain formal UKIPO clearance (or record Yu's explicit commercial risk acceptance) **before** paid promotion or turning on live Stripe checkout. |

---

## 5. Privacy, data custody and security boundary

- **Consumer passkey accounts remain PII-free:** `users` ([005_accounts.sql](../api/migrations/005_accounts.sql)) continues to store no email address or personal details.
- **Commercial billing data stays workspace-scoped:** `billing_email`, `stripe_customer_id`, subscription state and credit balances live only on `api_workspaces` and Stripe (as payment processor / subprocessor).
- **Zero taxpayer-fact storage on compute calls:** Usage metering records only aggregate monthly call counts `(workspace_id, period_ym, mode, scope, billable/non-billable)` and integer-pence ledger entries tied to opaque `request_id` UUIDs. Request payloads and answers are never persisted.
- **Strict key isolation:** Server-to-server workspace keys (`ts_test_`/`ts_live_`) cannot access browser-session taxpayer routes (`/v1/entities`, `/v1/hmrc`, `/v1/itsa`, `/v1/account`, `/v1/accounting`).
- **Stripe webhook verification:** `POST /v1/webhooks/stripe` sits outside browser-session middleware, verifies raw-body HMAC-SHA256 signatures using `STRIPE_WEBHOOK_SECRET`, and enforces database-level idempotency so retried webhooks can never double-credit a workspace.

---

## 6. Operational gates before accepting live payment

This addendum authorises building Slices 1–3; **live Stripe checkout must remain closed until all of the following are verified:**

1. **PG-02 source-freshness automation live:** Paid compute endpoints carry current admitted sources (renewed 2026-12-08 through 2027-01-12 in [source-review-2026-12-08.md](../research/uk/tax-expert/source-review-2026-12-08.md)) and 14-day pre-expiry CI alerting (`scripts/check-source-freshness.mjs`, `.github/workflows/source-freshness.yml`).
2. **Self-service lifecycle & key audit trail:** Workspace creation, key rotation/revocation, hard spend caps and `api_key_audit_events` implemented and tested (Slice 1).
3. **B2B API Terms & UK GDPR DPA published:** Pre-launch review drafts are in [API-TERMS.md](API-TERMS.md) and [API-DPA.md](API-DPA.md); counsel review, Mindicraft Limited registration fields and subprocessor transfer verification (Fly.io, Cloudflare, Stripe) must be completed before live paid onboarding (see [STRIPE-LAUNCH-CHECKLIST.md](STRIPE-LAUNCH-CHECKLIST.md)).
4. **Mindicraft Limited Stripe account, ICO registration & HMRC CT activation** configured and verified on test transactions first.
5. **G1 naming clearance** completed or explicitly reaffirmed by Yu for commercial API trade.
