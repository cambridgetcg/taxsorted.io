# UK tax expert — architecture of understanding

**Last Updated:** 2026-12-08 (MTD source ledger; other capability reviews retain their own dates)
**Confidence:** High for the architecture, admitted MTD sources and 2026/27 ANI threshold spine; capability depth varies by row
**Status:** Two deep paths implemented; broader UK coverage mapped

TaxSorted does not call a fluent text generator a tax expert. A professional answer must say:

- which facts it used;
- which facts are still unknown;
- which rule applies to which person, place and period;
- whether the source is law, HMRC's position, an official explanation or commentary;
- how the result was derived;
- what could change it;
- whether TaxSorted can explain, classify, calculate, prepare or file;
- the smallest useful next action when it must stop.

The machine contract is `taxsorted.tax-answer/1`. Its canonical TypeScript shape and semantic
invariants live in `engine/jurisdictions/uk/expert/contract.ts`. Product coverage lives in
`engine/jurisdictions/uk/expert/capabilities.ts`. The public page is `/uk/tax-expert`; the public
machine registry is `GET /v1/uk/tax-expert`.
Successful MTD answers also emit the shared `taxsorted.why-graph/1` at
`/reasoning/whyGraph`. Its public framework, structural schema and task-sized OpenAPI live at
`GET /v1/why-graph`, `GET /v1/why-graph/schema` and `GET /openapi/why-graph.json`.
The graph contains the reached result trace rather than wrapping every possible reasoning step.
It points to fact records without copying financial values, separates binding provisions from
guidance, and keeps action ownership, administration and official decision authority distinct.
An exact enforcement or appeal route needs an actual official decision; absence of one is a named
gap, not an inferred right or proof that no route exists.
The agent doorway also points to the public task contract at
`GET /openapi/tax-expert-uk.json`. That contract keeps the public registry `GET` separate from
the credentialed design-partner assessment `POST`, including its workspace scope, financial-fact
boundary, no-storage promise and no-filing boundary. There is no public self-service key route.

## Why the first deep path is MTD Income Tax

Making Tax Digital for Income Tax is already in force for the first cohort. The first quarterly
deadline is 7 August 2026. The existing ITSA engine already owns the phased threshold table,
periods, records and preparation logic, so the expert layer reuses that spine instead of creating
a fourth personal-tax calculator.

The readiness assessment covers:

- the legal duty to deliver the relevant return and whether one of its activities continued at
  entry, so non-filing and unrelated source churn never create an escape or a false mandate;
- the strictly-over £50,000, £30,000 and £20,000 phased thresholds;
- residence-aware gross self-employment plus UK and foreign property income, before expenses;
- submitted-return facts versus forecasts;
- exact final-entry-activity cessation, including the last update, notice and annual return;
- concrete return-page or claim evidence, NINO status, digital exclusion and other HMRC
  applications based on expected future-return indicators;
- standard and calendar cumulative update periods;
- the honest 2026/27 penalty position;
- explicit stop points for return amendments, annualisation and other special income rules.

It does not guess a per-business submission count. Exact workload needs each source's start,
prior-return and cessation history, especially for a new activity that has not yet entered quarterly
reporting.

It does not collect names, NINOs, UTRs, addresses or HMRC credentials. The browser check runs
locally. The assessment API is stateless and does not write request facts to application storage.
Its repeatability boundary includes the trusted server evaluation date and admitted ruleset and
source ledger; identical request JSON alone is not an idempotency or same-output promise.

## Official source ledger for the first path

The canonical structured records, including source kind, legal force, update date, retrieval date,
review date, supported claims and limits, live beside the rules in
`engine/jurisdictions/uk/expert/mtd-income-tax.ts`.

The [8 December 2026 source review](source-review-2026-12-08.md) records the current
claim-by-claim admission. It re-verified all ten admitted primary sources, recorded four
October–November HMRC guidance updates (the renamed first-time guide URL, quarterly-update period
selection rules, automatic SA104 partner averaging relief with its current schema limit, and the
2027/28 first-year entrant quarterly-penalty waiver), kept every existing stop and null outcome,
and renewed admission through **12 January 2027**; from 13 January 2027 the classifier returns
`source_review_required` until the next review. The accountable review role is
**TaxSorted UK tax rules** and the accountable human owner is **Yu**. Earlier records are
[10 October 2026](source-review-2026-10-10.md) and [12 September 2026](source-review-2026-09-12.md).
Capability-registry review dates describe product coverage reviews, separately from the source
freshness dates in each assessment.

The admitted official sources are:

- [Income Tax (Digital Obligations) Regulations 2026](https://www.legislation.gov.uk/uksi/2026/336/pdfs/uksi_20260336_en.pdf) — regulations 5 to 9, 11 to 15, 18 to 23, 25 to 36 and 38 to 45
- [HMRC: using MTD Income Tax for the first time](https://www.gov.uk/guidance/use-making-tax-digital-for-income-tax/using-making-tax-digital-for-income-tax-for-the-first-time)
- [HMRC: work out qualifying income](https://www.gov.uk/guidance/work-out-your-qualifying-income-for-making-tax-digital-for-income-tax)
- [HMRC: exemptions](https://www.gov.uk/guidance/find-out-if-you-can-get-an-exemption-from-making-tax-digital-for-income-tax)
- [HMRC: quarterly updates](https://www.gov.uk/guidance/use-making-tax-digital-for-income-tax/send-quarterly-updates)
- [HMRC: if your circumstances change](https://www.gov.uk/guidance/use-making-tax-digital-for-income-tax/if-your-circumstances-change)
- [HMRC: add or cease income sources](https://www.gov.uk/guidance/use-making-tax-digital-for-income-tax/add-or-cease-income-sources)
- [HMRC: penalties](https://www.gov.uk/guidance/penalties-for-making-tax-digital-for-income-tax)
- [HMRC: Self Assessment filing framework (SALF202)](https://www.gov.uk/hmrc-internal-manuals/self-assessment-legal-framework/salf202)
- [HMRC: normal Self Assessment deadlines](https://www.gov.uk/self-assessment-tax-returns/deadlines)

HMRC guidance is labelled as an official explanation, not binding law. The regulations are labelled
as secondary legislation. A source URL alone is not treated as proof that a particular person's
facts satisfy a rule.

The first why-graph pass re-read the made instrument and admitted the previously missing operative
authority: regulations 21 and 22 for the 2026/27 threshold exemption; regulations 7 to 9 and 12 to 15
for actual digital obligations and their timing; regulations 18 to 20 for exclusion notices; and
regulations 28 to 36 and 38 to 45 for described, no-NINO, temporary and directed exemptions. A
no-NINO result reaches regulation 35 on its applied path. For a supplied SA109 page, regulation 39
is the shared temporary-exemption provision; regulations 41 and 43 remain considered alternatives
behind an exact-basis gap because the page alone does not select the narrower condition. An
unspecified other HMRC approval likewise leaves regulations 31, 36, 39 and 45 considered, not
simultaneously applied. Every `applies-rule` node must carry its own binding source edge; unrelated
legislation elsewhere in the response cannot satisfy that invariant.

The instrument's official metadata names the King's Printer of Acts of Parliament as publisher,
and its enacting text says the Commissioners for HMRC made it. It was laid before the House of
Commons; the graph does not relabel Parliament as maker or publisher.

## Why the second deep path is adjusted net income

Adjusted net income is one shared fact with several materially different consequences. The
2026/27 threshold engine now computes that fact once from integer-pence inputs, preserving the
exact quarter-pence created by a ×1.25 pension or Gift Aid gross-up, then applies it to:

- the Personal Allowance reduction above £100,000;
- the High Income Child Benefit Charge above £60,000, using its statutory partner definition and
  stopping when partner income or the claimant in an equal-income tie is unknown, with statutory
  whole-number percentages and final whole-pound charge rounding. The payment input is deliberately
  a simplified full-year case: partnership, claimant, award or opt-out changes require
  relevant-period checks;
- Tax-Free Childcare's distinct household-partner rule, where exactly £100,000 passes and any
  positive excess—including a sub-penny excess from gross-up—fails the income condition.

The strict contract is `taxsorted.uk.personal-thresholds/1` in
`engine/jurisdictions/uk/personal/threshold-engine.ts`. Missing total income stays missing;
negative, unsafe and malformed machine inputs are rejected. Known partner ANI can use whole pence
or the explicit scaled quarter-pence output, so piping one assessment into another cannot cross a
boundary through display rounding. The browser-local checker is `/uk/personal-tax#threshold-check`.
It does not send or store the figures.

The older pounds-based planner helpers keep their forgiving public input behaviour for
compatibility. Strict rejection and explicit unknowns belong to the versioned machine contract,
so consolidation does not quietly turn an existing teaching import into a breaking API.

The Tax-Free Childcare result deliberately classifies only the income condition. Child age and
circumstances, minimum earnings, work, immigration status, approved childcare and conflicting
support such as Universal Credit or childcare vouchers remain visible boundaries; a passing
income result is never presented as full eligibility.

The admitted official source doors are:

- [HMRC adjusted net income method](https://www.gov.uk/guidance/adjusted-net-income)
- [HMRC Tax Logic: Personal Allowance calculation](https://developer.service.hmrc.gov.uk/guides/tax-logic-service-guide/documentation/allowances-and-reliefs.html#personal-allowance) — whole-pound taper rounding method
- [HMRC High Income Child Benefit Charge](https://www.gov.uk/child-benefit-tax-charge)
- [HMRC Child Benefit calculator](https://www.gov.uk/child-benefit-tax-calculator) — 2026/27 full-year awards span 53 weekly entitlement points
- [ITEPA 2003 section 681C: amount and rounding](https://www.legislation.gov.uk/ukpga/2003/1/section/681C)
- [GOV.UK Tax-Free Childcare eligibility](https://www.gov.uk/tax-free-childcare/check-if-youre-eligible)
- [HMRC Tax-Free Childcare ANI basis](https://www.gov.uk/hmrc-internal-manuals/tax-free-childcare-technical-manual/tfc11050)
- [HMRC Tax-Free Childcare partner definition](https://www.gov.uk/hmrc-internal-manuals/tax-free-childcare-technical-manual/tfc06400)

Consolidation also removed a duplicated band calculation that started the additional rate at
£112,570 of taxable income. The canonical rest-of-UK engine now keeps the higher-rate band through
£125,140, when the Personal Allowance is already fully tapered, and both the personal-tax teaching
facade and ITSA estimator delegate to it. Regression cases pin £125,140 and £130,000.

## Coverage path

Coverage follows taxpayer journeys rather than a flat list of tax names:

1. become a sole trader or landlord;
2. start or change a job or pension;
3. income or family circumstances change;
4. save, invest or dispose of assets;
5. buy, own or sell land;
6. contribute to or draw a pension;
7. arrive, leave or work across borders;
8. give assets, die, or administer a trust or estate;
9. form and run a company;
10. employ or contract people;
11. sell goods or services;
12. correct, dispute, appeal or cannot pay.

The capability registry marks each path as mapped, explained, classified, calculated, prepared or
filed. Missing stages stay visible. The adjusted-net-income target after MTD readiness is now
implemented as the shared `uk/personal` spine; `uk/personal-tax` remains a compatibility facade for
its older public import and result names.

## Safety walls

- Unknown, invalid, zero and not-applicable are different states.
- A material unknown prevents a determined answer.
- A required but unsubmitted return cannot become an MTD escape.
- A different new source cannot replace the regulation 5 activity-continuation test.
- A UK resident's foreign property income cannot silently disappear from the threshold.
- An exempt or out-of-scope answer cannot carry an in-scope quarterly penalty warning.
- A proposal or stale source cannot silently support an in-force result.
- Guidance cannot be relabelled as law.
- Determinism means repeatability, not certainty.
- A confidence label is a rule-based summary, never a probability or decorative score.
- Duplicate JSON fields are rejected before semantic parsing.
- No LLM may alter rule data, override deterministic output or submit to HMRC.
- Filing, payment and representation always require separate authority and an explicit human act.
- A determined legal classification requires declared coverage, rules, authoritative evidence and
  reasoning whose fact paths resolve.

That is the architecture of love in practical form: the system never abandons a person at a wall.
It names why it stopped, what fact matters next, the official receipt and who can make the decision.
