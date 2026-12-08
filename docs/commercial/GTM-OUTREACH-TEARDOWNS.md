# Commercial Engine & Agent API — UK Go-To-Market Teardowns & Outreach Pack

**Status:** Internal GTM playbook grounded in implemented Slice 1 endpoints (`feat/agent-api-slice-1-20261208`).  
**Discipline (from `PLAYBOOK.md` & `PRINCIPLES.md`):** Claims over content; price by consequence; zero fear marketing; zero fake checkout claims while `checkoutIntake === "closed"`.

---

## 1. The Wedge: Three Concrete UK Tax Edge-Case Teardowns

Every outreach message leads with **one verifiable statutory cliff edge** and an **exact API response** — never vague "AI tax platform" claims.

### Wedge A — Conveyancing & PropTech (`POST /v1/uk/sdlt/calculations`)
**The consequence:** SDLT miscalculations are among the most frequent Professional Indemnity claims for UK conveyancers. Generic web calculators default omitted or uncertain classifications to `"no"`, producing a silently wrong figure.

**Live demo payload (the £40,000 statutory cliff + missing classification trap):**
```json
{
  "effectiveDate": "2026-07-10",
  "chargeableConsiderationPence": 4000000,
  "land": { "jurisdiction": "england", "use": "residential", "interest": "freehold", "dwellingCount": 1 },
  "buyerKind": "individual",
  "treatment": {
    "firstTimeBuyerRelief": "do-not-claim",
    "higherRates": "unknown",
    "nonResidentSurcharge": "do-not-apply"
  },
  "specialCases": {
    "linkedTransactions": false,
    "sharedOwnership": false,
    "otherReliefClaimed": false,
    "complexConsideration": false,
    "transitionalContractMayApply": false
  }
}
```
- **What ordinary calculators do:** Treat omitted/unchecked higher-rates as standard → return **£0**.
- **What TaxSorted does:** At £39,999.99 (`3999999`p), safely calculates **£0** because neither surcharge applies below £40,000. At £40,000.00 (`4000000`p), refuses to guess and returns `status: "needs_review"` with `Finance Act 2003 Schedule 4ZA` citations, deterministic `requestHash`, and `ruleset.revision`.

**Target buyers (20–30 UK accounts):**
- Conveyancing case-management & onboarding vendors (Hoowla, Osprey, Perfect Portal, LEAP/InfoTrack/SearchFlow integration partners).
- Specialist buy-to-let / bridging mortgage brokers and property investment platforms.

**Outreach email draft (plain, technical, zero hype):**
> Subject: SDLT edge cases where calculators silently return £0 (deterministic API + citations)
>
> Hi [Name],
>
> We built a deterministic, zero-retention TypeScript SDLT calculation engine (`@taxsorted/engine/uk/sdlt` + REST API `POST /v1/uk/sdlt/calculations`) that refuses to guess when a Schedule 4ZA, Schedule 9A, FTB £500k cap, or transitional-contract classification is missing — returning `needs_review` plus exact Finance Act 2003 & HMRC SDLTM citations and a deterministic `requestHash` for the matter file.
>
> It stores zero client data (`Cache-Control: no-store`, no names/addresses/UTRs accepted) and runs either as a hosted API or an embedded 1-dependency TypeScript package under a commercial non-AGPL licence.
>
> We are onboarding 3–5 UK conveyancing/proptech design partners right now. Happy to send a test key and a 5-case SDLT cliff benchmark you can run against your current calculator in 2 minutes. Worth a quick look?
>
> Best,  
> Yu — TaxSorted / Mindicraft Limited

---

### Wedge B — Landlord Platforms, Letting Software & SMB Fintechs (`POST /v1/uk/tax-expert/mtd-income-tax/assessments`)
**The consequence:** On **6 April 2027**, Making Tax Digital for Income Tax drops from £50,000 to **£30,000 gross qualifying income**, bringing roughly **970,000 more UK sole traders and landlords** into quarterly digital reporting (followed by £20,000 in April 2028). Half of landlords misunderstand whether gross income vs profit or having an accountant exempts them.

**What TaxSorted already provides:**
- `POST /v1/uk/tax-expert/mtd-income-tax/assessments` returns a `taxsorted.tax-answer/1` envelope with a traversable `WhyGraph`, exact `SI 2026/336` + GOV.UK citations (renewed 2026-12-08 through 2027-01-12 with automated 14-day pre-expiry freshness CI), and explicit stops (`insufficient_facts`, `hmrc_decision_needed`, `source_review_required`).
- Paired with `GET /v1/uk/tax-expert/tax-position-passport/schema` for portable, browser-local handover to accountants.

**Outreach email draft:**
> Subject: April 2027 £30k MTD Income Tax wave — cited readiness API for [Platform]
>
> Hi [Name],
>
> With the MTD for Income Tax threshold dropping to £30,000 on 6 April 2027, platforms serving UK landlords and sole traders are about to get flooded with "am I mandated?" questions where getting gross-income vs profit, joint property, or exemptions wrong creates real compliance risk.
>
> We built a stateless, source-cited MTD readiness API (`POST /v1/uk/tax-expert/mtd-income-tax/assessments`) backed by `SI 2026/336` and HMRC's live guidance (checked via automated 14-day freshness CI). It returns a deterministic `WhyGraph` explaining *why* a user is in or out of scope, stops cleanly on missing facts, and stores zero taxpayer data.
>
> We're looking for 3 UK landlord/SMB platform design partners ahead of Q1 2027. Want a sandbox key and sample JSON payload to inspect?
>
> Best,  
> Yu — TaxSorted / Mindicraft Limited

---

### Wedge C — Wealth, Pension, Payroll & HR Salary-Sacrifice Platforms (`POST /v1/uk/personal-tax/thresholds`)
**The consequence:** Ahead of every **5 April tax year end**, UK employees earning £60k–£125k hit three interacting cliffs: the **£60k–£80k HICBC taper**, the **£100k–£125,140 Personal Allowance 60% effective band**, and the **all-or-nothing £100k Tax-Free Childcare cliff** (worth £2,000–£4,000/child/year). Basic-rate gross-up (`net × 5/4`) introduces quarter-penny rounding drift in naïve float calculators right on the £100,000 boundary.

**Live demo payload (exact quarter-pence ANI + separate HICBC vs TFC partner definitions):**
```json
{
  "taxYear": "2026-27",
  "individual": {
    "totalTaxableIncomePence": 11200000,
    "netIncomeDeductionsPence": 0,
    "reliefAtSourcePensionContributionsNetPence": 960000,
    "giftAidDonationsNetPence": 0,
    "tradeUnionOrPoliceReliefAddBackPence": 0
  },
  "hicbcPartner": { "status": "none" },
  "taxFreeChildcarePartner": { "status": "none" },
  "annualChildBenefitPence": 225160,
  "childBenefitClaimant": "individual",
  "taxFreeChildcareChildren": { "ordinary": 2, "disabled": 0 }
}
```
- **Why platforms pay:** £112,000 income minus £9,600 net relief-at-source pension (£12,000 grossed up in exact quarter-pence) = **£100,000.00 ANI** → retains full £12,570 Personal Allowance AND passes the £100,000 Tax-Free Childcare income test (`potentialAnnualTopUpPence: 400000`). Plus `hicbcPartner` (ITEPA 2003 s 681G) and `taxFreeChildcarePartner` (Childcare Payments Regs 2015 reg 3) stay strictly separate.

---

### Wedge D — AI Agent Builders & Enterprise Finance Copilots (`GET /v1/agent/tools` + `/llms.txt`)
- Point developers directly to `https://api.taxsorted.io/llms.txt`, `https://api.taxsorted.io/v1/agent/tools`, and `https://api.taxsorted.io/v1/api-plans`.
- Highlight the two things enterprise AI teams need under FCA Consumer Duty and HMRC's Jan 2026 Gen-AI guidelines: **zero hallucinated arithmetic** (`method: "deterministic"`) + **non-billable failure walls** (never billed for `4xx`, `5xx`, `test` keys, or `source_review_required`).

---

## 2. Founding Design Partner Offer (Before Live Self-Serve Stripe Opens)

| Item | Offer |
|---|---|
| **Spots** | 3–5 founding partners across PropTech/SDLT, Landlord/MTD, and Wealth/HR |
| **Access during pilot** | Operator-issued finite-expiry `ts_test_` and `ts_live_` workspace keys via `npm run create:api-key`, recorded in `api_key_audit_events` |
| **Year-1 Commercial Lock** | 50% founding discount on Builder (£245/yr) / Platform (£995/yr) or UK Single Module Engine (£3,000/yr) once live billing gates (G1 naming clearance, legal review, Mindicraft Ltd Stripe & insurance) clear |
| **What we ask in return** | 2 structured feedback calls + permission to quote anonymised benchmark results or logo once in production |

---

## 3. Kill Criteria & Weekly Metrics (Following `PLAYBOOK.md`)

- **Owned metric:** Qualified UK technical conversations & sandbox key activations per week (not social views).
- **30-day check:** Outbound to 40 targeted UK CTOs/Heads of Product across Wedges A–C → target ≥6 technical replies and ≥3 active sandbox integrations. If <2 replies, tighten the specific statutory edge-case benchmark hook rather than building more endpoints.
- **60-day check:** Convert ≥2 design partners into signed Letters of Intent / annual commercial invoices (immediately funding UK Ltd insurance, legal review, and HMRC pen-testing).
