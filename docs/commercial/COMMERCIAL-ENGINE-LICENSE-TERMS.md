# Commercial Dual-License Term Sheet — `@taxsorted/engine`

**Status:** Draft commercial term sheet (aligned with Decision G3-A in [MONEY-BOUNDARY-ADDENDUM-2026-12-08.md](../MONEY-BOUNDARY-ADDENDUM-2026-12-08.md); formal solicitor review required before executing live contracts).  
**Licensor:** Mindicraft Limited (company no. `13782045`, England & Wales).  
**Date:** 2026-12-08.

---

## 1. Purpose: Why Dual-Licensing Exists

TaxSorted's core codebase is licensed under **AGPL-3.0** so hosted consumer forks remain open and honest, while TaxSorted's consumer tools, guides, `TaxSorted Local`, and public open-data endpoints remain **£0 forever**.

Commercial organisations building proprietary software (conveyancing platforms, mortgage CRMs, wealth/pension apps, HR/salary-sacrifice tools, landlord software, enterprise finance copilots) often want to bundle `@taxsorted/engine` directly inside their own closed-source backend, VPC, or browser runtime without triggering AGPL-3.0 network-copyleft reciprocity.

This Commercial Dual License gives proprietary teams that right on clear annual terms — funding the statutory maintenance, automated freshness checks, and security infrastructure that keep the public commons free.

---

## 2. Included Software Scope (`@taxsorted/engine`)

`@taxsorted/engine` is pure TypeScript with a single runtime dependency (`date-fns`), integer-pence / quarter-pence arithmetic, zero network side effects, and a deterministic Vitest conformance suite:

| Subpath | Scope | Current maturity |
|---|---|---|
| `@taxsorted/engine/uk/sdlt` | England & Northern Ireland residential SDLT (2025-04-01 rates, £40k cliff, Schedule 4ZA higher rates, Schedule 9A non-resident surcharge, FTB £500k cap, protected-contract stops) | Implemented & API-exposed |
| `@taxsorted/engine/uk/personal` | 2026/27 Adjusted Net Income, £100k Personal Allowance taper, HICBC (£60k–£80k), Tax-Free Childcare £100k per-partner income condition, pension allowance warnings | Implemented & API-exposed |
| `@taxsorted/engine/uk/expert` | MTD for Income Tax cohort readiness (`taxsorted.tax-answer/1`), `WhyGraph` provenance, Tax Position Passport schema | Implemented & API-exposed |
| `@taxsorted/engine/uk/vat` | Pure PG-05 9-box MTD VAT validation, exact integer-pence Box 3 / Box 5 derivation, VAT scheme helpers | Implemented & API-exposed |
| `@taxsorted/engine/uk/itsa` | ITSA eligibility, cumulative quarter periods, simplified expenses, trading-allowance vs ordinary-deduction comparison | Implemented |
| `@taxsorted/engine/why-graph` | Shared traversable explanation graph contract linking conclusions to facts, rules, official sources, and gaps | Implemented |

*Honest boundary:* Rulesets not yet built (for example Scotland LBTT, Wales LTT, Scottish earned-income tax bands, Corporation Tax CT600) are not included unless expressly scheduled by written amendment.

---

## 3. Commercial Editions & Indicative Annual Pricing (GBP)

| Edition | Target Licensee | Indicative Annual Fee | Included Rights |
|---|---|---|---|
| **UK Single Module** | Proprietary product embedding 1 UK module (e.g. SDLT or Personal Tax) | **£6,000/yr** (SME <£5m ARR) · **£15,000/yr** (Growth ≥£5m ARR) | Non-AGPL right to embed and distribute 1 module in 1 named commercial product; full TypeScript source + Vitest conformance suite; statutory updates |
| **UK Full Suite** | Proprietary product embedding all UK engine modules + `WhyGraph` | **£15,000/yr** (SME) · **£36,000/yr** (Enterprise) | Non-AGPL right to embed all current UK modules across internal services and named customer-facing products; advance pre-6-April tax-year beta releases; statutory update SLA |
| **Multi-Jurisdiction / OEM** | Platforms redistributing white-label SDKs or commissioning additional jurisdictions | **Custom (£50,000+/yr)** | OEM redistribution schedule, custom jurisdiction plugin collaboration, procurement/security review pack |

*VAT note:* While Mindicraft Limited's rolling 12-month taxable turnover remains below the £90,000 UK VAT registration threshold (and unless voluntarily registered), no VAT is charged and invoices state this explicitly.

---

## 4. Key Commercial Terms

1. **Grant of License (Non-Exclusive, Non-Transferable, Term-Based):**
   - For the paid annual term, Licensor grants Licensee a non-exclusive, worldwide right to reproduce, modify for internal integration, compile, and embed the licensed `@taxsorted/engine` modules in proprietary software without AGPL-3.0 source-disclosure obligations for Licensee's surrounding proprietary code.
   - Upon non-renewal, Licensee must either cease distributing new versions containing the commercial updates or comply with AGPL-3.0 for public-release versions.
2. **Statutory Maintenance & Conformance SLA (The Renewal Anchor):**
   - Licensor maintains primary-source ledgers (`research/` and `regs/`) monitored by automated 14-day pre-expiry freshness CI (`scripts/check-source-freshness.mjs`).
   - Enacted UK Budget / Finance Act / Statutory Instrument rate-table changes within licensed modules are targeted for release with updated Vitest conformance fixtures within **10 business days** of enactment (or ahead of the 6 April effective date where enacted earlier).
   - Advance pre-release branches are shared with UK Full Suite licensees before major tax-year transitions.
3. **Calculation-Only & Fail-Closed Boundary (`needs_review` Is a Feature, Not a Defect):**
   - `@taxsorted/engine` executes documented statutory rules within explicitly stated boundaries. It does **not** supply regulated legal, financial, or tax advice and does not create a tax-adviser relationship (HMRC MMTAR / MLR 2017 / FCA perimeter).
   - Returning `needs_review`, `needs-facts`, `needs_professional_review`, `unsupported`, or `source_review_required` for out-of-scope, missing, future-dated, or overdue-source inputs is intended safety behaviour and never constitutes a warranty breach.
   - Licensee retains sole responsibility for client-fact verification, professional review, regulatory compliance, and matter-file archiving.
4. **Anti-Capture & Neutrality Wall (G3-A):**
   - Commercial licensees cannot purchase custom suppression of statutory caveats or bespoke alterations to TaxSorted's public commons outputs.
   - TaxSorted's public guides, consumer tools, and open-data corpus remain £0 regardless of any commercial contract.
5. **Liability Cap & Insurance:**
   - Standard B2B cap of **100% of fees paid in the preceding 12 months** (excluding non-excludable UK statutory liabilities such as fraud or death/personal injury caused by negligence).
   - Subject to Mindicraft Limited holding active UK Tech E&O / Professional Indemnity & Cyber Insurance prior to executing commercial enterprise contracts.
6. **IP Cleanliness / Contributor License Agreement (CLA):**
   - Mindicraft Limited / Yu retains clean ownership of the repository today. Prior to accepting external open-source pull requests once the repository is published publicly, a lightweight CLA is required for any contributor wishing their contribution to enter the dual-licensed `@taxsorted/engine` package.
7. **Pre-Contract Gate (G1 Naming Clearance):**
   - Formal UKIPO clearance across Classes 9 and 42 (or explicit written commercial risk acceptance by Yu) must be recorded before commercial promotion or contract execution under the TaxSorted brand ([naming-clearance.md](../../regs/research/naming-clearance.md)).
