# TaxSorted.io

**Tax, understood. Then sorted.**

The service rebuild starts with **individuals, sole traders and landlords**.
Choose a situation at `/services`, resume work in **My tax year** at `/checkup`,
and open the existing checks, money records, preparation and handover tools.
Choose a preparation year and **Show my saved progress** to read its saved draft
status alongside local Books and Passport progress for this visit. Resume links
preselect that year and wait for an explicit Start or Resume. Resuming saved work
from the overview opens its tasks and questions. Books counts cover
2026–27; Passport and personal checklist reminders remain
general. The overview changes no records and does not establish filing readiness.
Advisers and organisations have separate pages explaining their current scope.
**Prepare my tax return** at `/prepare` keeps separate 2025–26 and 2026–27
drafts. Choose a purpose, map your circumstances, collect evidence and check P60
employment figures before previewing a preparation summary. Review turns missing
answers and evidence into tasks with reasons, places to look and questions to ask.
Tasks update from the draft and are included in the summary. Saving is explicit
and local; this does not calculate or file a complete return.
See [the current roadmap and service map](docs/SERVICE-REBUILD.md) for reviewed
progress, module ownership, the next development slice and release dependencies.
The [infrastructure and data map](infrastructure/README.md) explains the hosted and
desktop stack, where information lives, current accounting/integration capabilities
and the remaining operating evidence. **Released 1 October 2026:** the service rebuild
is live at [taxsorted.io](https://taxsorted.io), deployed as `07941b0` with the same
repository tree as tested candidate `c787af7`. Quality gates, synthetic PostgreSQL
recovery, all four native desktop targets and production API/frontend checks passed. See the
[service release record](docs/testing/2026-10-01-service-release.md) for the exact
tested revisions, deployment status and remaining boundaries.

**TaxSorted Local** reuses these tools in an offline desktop app. Installer-first
packaging covers macOS, Windows and Linux; an existing source checkout includes a
scaffold for customisation. Public source and installer downloads are not available
yet. The app has its own local profile, blocks remote app requests and
needs no account. Encrypted workspace backups cover saved Books, Passport,
preparation drafts and checklists. The live profile is not encrypted by the app,
and online filing is unavailable.
See [local setup, storage and packaging](docs/LOCAL-APP.md) and `/download`.

```sh
# In an existing source checkout, use Node 22 and the recommended full install
npm ci
npm run desktop:install-runtime
npm run desktop:build
npm run desktop:start
# Optional source copy into a new directory:
npm run scaffold:local -- ../my-taxsorted
```

Browser-local books are open now for UK sole traders and landlords: bring in money
movements, review every suggestion, and understand how confirmed records become tax
figures. TaxSorted is growing from that honest base into accounting software for people
and small organisations without an in-house accounting team.

The wider aim remains international tax made simple for everyone — a person, a business,
a charity, a trust: same plain words, same engine. The underlying tools cover six kinds of work:

- **Check** — know what applies, what is known and what remains uncertain.
- **Plan** — compare lawful choices across tax, cash flow, work, risk and wider consequences.
- **Books** — own the evidence and derive every figure from reviewed records.
- **File** — prepare, approve, submit and keep the receipt as different states.
- **Put it right** — correct errors, challenge decisions and reach official payment help.
- **Understand** — follow the rule, source, public money and power, then use the lawful levers.

Underneath sits one engine; every country is rules, dates and words plugged into it —
never a fork of the product. The UK is drawn first and drawn deep: the proof, not the limit.

TaxSorted's consumer tools, public-law reference corpus and base public datasets are a
**commons**: no consumer price, no bait tier, no donations button and no percentage of a refund
or displayed saving. Code and content have the reuse licences described in
[CONTENT-LICENSE](CONTENT-LICENSE); the development repository is currently private and public
source downloads are pending. Separately bounded commercial B2B/agent compute API funding
(via Stripe under Mindicraft Limited; planned, not yet live) is governed by the written
[December 2026 money-boundary addendum](docs/MONEY-BOUNDARY-ADDENDUM-2026-12-08.md) and cannot
become the practical gate to public law or to a person's understandable record. People file their
own taxes; we pave the road.

## The public front doors

The site keeps its depth, but the way in is deliberately small:

- **`/books` — Start my books.** See the live UK scope, play one transaction from
  evidence through accounting and tax, then open the browser-local Starter Books workspace.
- **`/books/connect` — Bring records to tax.** Import a CSV now, inspect the planned Xero,
  QuickBooks, FreeAgent and Sage bridges, or follow neutral links to official software plans.
  Accounting sources and HMRC modules remain separate boundaries.
- **`/checkup` — My tax year.** Choose your situation, optionally show saved local
  preparation for 2025–26 or 2026–27 alongside Books and Passport progress, and open
  up to three useful next tasks. Keep personal
  checkmarks separately. The overview does not calculate tax, change records or file.
- **`/prepare` — Prepare my tax return.** Keep a year-specific evidence checklist,
  record employment sources and check supported P60 figures. Missing answers,
  unsupported documents and unresolved circumstances stay visible. Review a
  plain-text handover with optional figures and notes before downloading it.
- **`/plan` — Compare my choices.** Minimise total lawful burden rather than one tax number.
  The first live module calculates a clearly labelled full-year projection for trading allowance
  and ordinary-deduction profit routes side by side. Year-to-date figures, transition profit,
  unresolved eligibility and possible losses stop safely, and the whole-burden comparison remains
  explicitly incomplete.
- **`/file` — File and pay.** Keep preparation, approval, conclusive delivery, authority receipt,
  acceptance or rejection, settlement and correction as different states. Production HMRC filing
  is not live.
- **`/put-it-right` — Correct or challenge.** Keep local correction, return amendment, appeal,
  complaint, extra support and inability-to-pay routes separate, with official links and no
  confidential case intake.
- **`/passport` — Carry my tax position.** Keep explicit income-source facts, unknowns,
  user-named evidence states and a complete checked MTD request and answer in this browser, then
  export versioned JSON or a printable accountant handoff.
- **`/itsa` — MTD and records.** Eligibility, local records, mileage, quarter figures and the
  visible boundary between preparation, sandbox work and production filing.
- **`/learn` — Play to understand.** Finite accounting and tax rounds with browser-local
  progress, honest worked-example money effects, official sources and the full guide library.
- **`/understanding` — See how an answer is built.** Questions, exact words, bounded
  answers, named sources, visible unknowns and safe next steps in one public map.
- **`/uk` — Understand the system.** Personal-tax paths, public money, politics,
  accountability, charities, the tax industry and the reusable API doors in one map.
- **`/uk/cases` — Examine public-power cases.** Decided facts, official sources, remedy
  routes, money states and a local professional-assessment template. It is research, not
  claimant intake, legal advice, lead sale or a prediction market.
- **`/philosophy` — Why this exists.** Law is a creation; execution is its meaning; this
  product closes the gap between law as written and law as something ordinary people can
  actually do. Canonical text: [`PHILOSOPHY.md`](./PHILOSOPHY.md) (CC0) — the ground under
  [`PRINCIPLES.md`](./PRINCIPLES.md), expressed in every service, not shipped as a module.
- **`/trust` — Inspect the boundary.** See what stays in the browser, what an Account does not
  protect, which permissions remain separate, what is not live and how to leave with your work.

Existing deep URLs remain stable. The hubs organise them; they do not create parallel tax logic
or a second copy of the datasets.

The product model is documented in [`docs/ACCOUNTING-PRODUCT.md`](docs/ACCOUNTING-PRODUCT.md):
evidence → event → books → accounts → tax → filing. The interface may collapse layers; it
must never erase them. The deeper provider architecture and working made-up local proof are in
[`docs/ACCOUNTING-INTEGRATIONS.md`](docs/ACCOUNTING-INTEGRATIONS.md).

The shared doctrine is [`docs/PEOPLE-POWER-TAX-FRAMEWORK.md`](docs/PEOPLE-POWER-TAX-FRAMEWORK.md):
total lawful burden, six powers, separate planning and compliance spines, one module contract,
exact capability states, consent boundaries and release tests.

**Now building:** Making Tax Digital for Income Tax (mandatory since 6 April 2026 for
sole traders & landlords over £50k) — digital records → cumulative quarterly updates →
year-end return, aiming to be the first open-source software on HMRC's recognised list.
2026-27 has no penalty for missing a quarterly-update deadline, but every required update is still
required before the return can be submitted. The annual return and payment rules remain.

**Tax expert foundation:** `/uk/tax-expert` publishes an honest coverage map and two local-only
deep paths: MTD Income Tax readiness, plus one adjusted-net-income calculation shared by the
Personal Allowance, HICBC and Tax-Free Childcare income condition. The API exposes the MTD
understanding as
`taxsorted.tax-answer/1`: explicit facts and unknowns, applicability, reasoning, source kind and
legal force, confidence basis, escalation and data use. Its shared why graph traces the reached
path from conclusion to facts, binding rules, claims, sources, institutions, consequences and
explicit gaps in challenge routing without copying supplied case values into graph text. The
authenticated assessment sits beside
the source-backed SDLT calculator; both use strict bounded requests and never guess zero. See
[`docs/API.md`](docs/API.md), `GET /v1/uk/tax-expert` and `GET /openapi.json`.

**Tax Position Passport:** `/passport` is local by explicit consent. Opening the page creates
no Passport record and stores no tax facts; only **Save this Passport** stores its separate
IndexedDB draft. That draft is ordinary browser site data, not TaxSorted-encrypted storage, and
clearing site data can erase it. The portable
`taxsorted.uk.tax-position-passport/1` envelope asks for no name, address, NINO value or UTR,
labels evidence as named rather than inspected, and states that identity, signature,
professional review and filing are all false. The API publishes only a static schema and
synthetic example — no upload, cloud Passport or share link. See
[`docs/TAX-POSITION-PASSPORT.md`](docs/TAX-POSITION-PASSPORT.md).

The browser HICBC path is a simplified full-year-payment estimate. Relationship, claimant, award
or payment opt-out changes need the Child Benefit amount split into relevant periods and checked
against HMRC's full method. HICBC and Tax-Free Childcare partner definitions stay separate.

See [PRINCIPLES.md](PRINCIPLES.md) for what we believe.

## Project Structure

```
taxsorted.io/           # npm workspaces: engine · frontend · api · desktop
├── PRINCIPLES.md       # The soul
├── engine/             # One engine, countries as plugins — pure TypeScript
│   └── jurisdictions/uk/   # Plugin #1: tax rules plus the expert contract and coverage registry
├── frontend/           # Next.js web application (static export)
│   └── src/app/        # Landing (the map), dashboard, vat/ (real cockpit + demo)
├── desktop/            # Electron app: bundled frontend, isolated local profile, OS packaging
├── api/                # The rails — Hono on Fly.io: browser accounts + workspace API keys
│   ├── migrations/     # Postgres: sessions → entities → connections → submissions
│   └── RUNBOOK.md      # How the HMRC rail switches on
├── regs/               # Our understanding of the law, open and cited — wrong is catchable
├── research/           # The Learn pillar's source of truth
│   ├── _schema/        # Meta-models every country fills in
│   ├── world/          # True everywhere — neutral tax ontology
│   └── uk/             # Country #1: filing, laws, entities, deadlines, …
├── docs/               # Specs, plans, runbooks
└── infrastructure/     # Delivery truth
```

## Getting Started

```bash
cd frontend
npm install
npm run dev    # http://localhost:3000
npm test       # the quality gate — tax math is tested as data-driven cases
```

## Tech Stack

- **Frontend**: Next.js 16 (App Router, static export), React 19, TypeScript, Tailwind CSS 4
- **Desktop**: Electron + Electron Builder, sharing the static frontend and engine.
  Local tools use IndexedDB/localStorage in a separate app profile; online account,
  provider and filing features are unavailable. See [the stack and data map](infrastructure/README.md).
- **Deployment**: Fly API first, then Cloudflare Pages. CI runs tests, typechecks, data
  validators, a high-severity production dependency audit and the static build on every push;
  frontend deployment proceeds only after the API deploy succeeds.
- **Backend**: `api/` — Hono + Postgres on Fly.io (configured London region): device
  sessions, passkey accounts, server-side HMRC OAuth with encrypted token custody,
  engine-validated sandbox submission and stored payloads/receipts. One typed API
  for humans and agents alike. Production filing requires HMRC recognition plus
  the remaining implementation and operating evidence (see [the runbook](api/RUNBOOK.md)).
- **Developer API**: server-to-server workspace keys (SHA-256 digests at rest), OpenAPI 3.1,
  public `GET /v1/uk/professional-tools` integration boundaries and task-sized OpenAPI,
  authenticated no-task-scope `GET /v1/api-workspace` inspection of only the presented key,
  `POST /v1/uk/sdlt/calculations` and
  `POST /v1/uk/tax-expert/mtd-income-tax/assessments`. Tax requests are stateless, reject
  duplicate JSON facts and never create the browser cookies used by the filing cockpit. Operators
  can issue finite-expiry keys, overlap rotation and explicitly revoke; public intake, delivery,
  self-service lifecycle and an authenticated operator audit trail are not live.
- **Portable Passport contract**: public, sessionless
  `GET /v1/uk/tax-expert/tax-position-passport/schema` and the synthetic
  `/examples/mtd-income-tax` resource expose the browser-local handoff contract with
  deterministic bytes and ETags. They accept no personal facts and create no Passport server
  record.
- **Machine doorway**: public, sessionless `/agent.txt`, `/.well-known/agent.txt` and
  `/v1/wake` routes orient agents with current dataset versions, publication states, rights,
  evidence lanes, safety walls and typed next actions. A separate professional-tools descriptor
  names both authenticated tasks, workspace scopes, complete examples, input/storage boundaries,
  practice-record duties and capabilities that are not live, without changing the doorway's
  read-only access claim. The design is inspired by XENIA; no conformance claim or agent
  identity/session is created.
- **Shared why graph**: sessionless `GET /v1/why-graph`, its structural schema at
  `/v1/why-graph/schema`, adopter index at `/v1/why-graph/adopters` and task-sized
  `/openapi/why-graph.json` publish the connective contract used by the MTD expert, charity
  tax-treatment records and separately approved tax-dispute interpretations. The graph is a
  derived traversal index, not a second source of truth or ingestion route. It separates who acts,
  who administers and who makes an official decision; a TaxSorted result is not an HMRC decision
  and missing evidence, authority, enforcement or appeal coverage remains a gap.
- **Tax identity framework**: sessionless `GET /v1/tax-identity/uk` separates legal
  existence, tax attribution, capacity, residence and nexus, registration and grouping,
  ownership and control, reporting, and obligation. Status, sources and effective dates qualify
  every scoped assertion rather than forming a ninth identity category. Its graph has 8
  dimensions, 10 archetypes, 13 lineage milestones, 8 named overlaps, 7 reviewed synthetic
  profiles and 36 official or model-standard sources; it accepts no taxpayer facts. The static
  guide is `/uk/tax-identity/` and the bounded contract is
  `/openapi/tax-identity-uk.json`.
- **Tax-system graph**: implemented sessionless `GET /v1/tax-system/uk` routes, with protected
  bodies behind an explicit production-publication switch, covering the
  authority chain, collection lanes, accounts, infrastructure, private collaborators,
  permissions, enforcement, challenge routes, cases, evidence and known transparency gaps.
- **Tax-industry graph**: implemented sessionless `GET /v1/tax-industry/uk` routes, with protected
  bodies behind an explicit production-publication switch, covering
  roles, qualifications, exams, study materials, costs, pay evidence, origins, legal and
  market gates, lawful entry paths and the mechanics of structural barriers.
- **Charity-sector graph**: sessionless `GET /v1/charities/uk` routes explain official UK
  registers, legal forms, conditional tax treatments, obligations, funding, finance and pay
  disclosures, control structures and safe help routes. Every tax treatment has a deterministic
  `/v1/charities/uk/tax-treatments/{id}/why-graph` trace with exact field evidence and explicit
  law, case-applicability and challenge-route gaps. A schema-only accountability door at
  `/v1/charities/uk/accountability`, with its structural contract at
  `/v1/charities/uk/accountability/schema`, explains how a later words-and-actions ledger would
  keep attributed, human-reviewed paraphrases linked to reviewed source locators, expose source
  permanence, preserve applicable dates, defined scope and exact identifiers, and avoid a trust
  score. Locator meaning is an editorial assertion, not mechanical proof. Version 1
  describes and validates only `candidate-not-admitted` documents; no route accepts or publishes
  them. Its status is `schema-only-not-admitted`, it contains no organisation records, and its
  two immediate blockers do not replace the nine-condition publication test. The first
  release deliberately has no mirrored charity-by-charity records, people directory, personal
  contacts or inferred beliefs.
- **Public-funding graph**: sessionless `GET /v1/public-funding/uk` routes map the pooled-tax
  fiscal spine, health and education funding, all four UK nations, formal offices, boards,
  aggregate allocations, functional contacts, delivery stages, audit and known gaps. It does
  not pretend an ordinary tax pound can be traced to one school or hospital.
  The append-only `/changes` feed lets mirrors resume from caller-held cursors, while
  `/records/{id}` resolves stable IDs without making builders guess their collection.
- **Observer accountability**: sessionless `GET /v1/accountability/uk` publishes the
  “observer is also observed” protocol, official investigation/appeal/oversight source doors and
  a zero-row candidate contract. The schema at `/v1/accountability/uk/schema` separates formal
  institutional relations, investigation engagements, public actions, institutional responses
  and coverage gaps. Every observer needs a sourced accountability route or an explicit gap;
  there are no people dossiers, private networks, live-case records, motive inferences or scores.
- **UK case commons**: sessionless `GET /v1/case-commons/uk` publishes a reviewed method,
  official source ledger and portable, digest-bearing case packets behind an independent
  production switch. The first deep dive is *R (Haworth) v HMRC*: the API keeps the quashed
  notices, affected demand, absence of an established damages recovery, later tax result and
  possible costs as separate facts. A twelve-dimension interpretation, major-challenge records,
  outcome-determinative public-reason branches and a shared WhyGraph give agents a source-linked
  reading path. Case-specific labels, graphs, training records and human-page sections have a
  second exact-release decision; the current release is approved by its exact digest, and any
  later content change closes it until another decision is recorded. Deterministic JSON and NDJSON
  examples distinguish approved source packets from TaxSorted-derived labels. The current one-case
  export is a format and evaluation seed, not a sufficient training corpus, and does not assert
  qualified legal review. Runtime
  requests and private assessments are not used for training. The blank assessment template stays
  local and accepts no upload; there are no claimant records, hidden chain-of-thought, outcome
  predictions, bids, rankings, viability scores or firm recommendations.
- **Shared machine contract**: tax-system, tax-industry, charity-sector and public-funding maps
  expose `/records/{id}`. The separate tax-identity framework exposes named synthetic examples
  but no taxpayer intake. `/v1/open-data/releases` publishes deployment-guarded dataset
  checkpoints with JSON Feed and Atom views. `/openapi-public.json`, five dataset slices,
  separate tax-identity, observer-accountability and why-graph framework slices, a tax-expert task
  slice and a professional-tools slice give agents bounded, cacheable contracts; the full `/openapi.json`
  remains available. Public errors
  carry RFC 9457 fields and recovery actions without reflecting query values.
- **Rails**: HMRC MTD (REST) first; each country's authority lights up as it's proven

Agents can begin at `/agent.txt` or `/.well-known/agent.txt`. Those byte-identical small text
manifests point to the canonical JSON orientation at `/v1/wake`, public/full OpenAPI, the
open-data catalogue and release feeds,
  the charity and observer accountability shapes, the why-graph contract, and the separately
  credentialed professional tasks with their exact gaps and safety walls. The API root returns the same wake bytes
only when a caller explicitly asks for JSON; its ordinary closed-door response is unchanged. The
charity API also turns errors into instructions:
a refusal names the reason, confirms the walls remain intact and gives bounded next actions.
These files are implemented in this workspace; check the public host before treating them as
deployed.

That narrow interaction pattern was inspired by
[XENIA by Yu and Fable](https://github.com/cambridgetcg/xenia), published under CC BY-SA 4.0.
TaxSorted borrows machine discovery, orientation and useful refusal ideas; it does not adopt
XENIA's ratings, decentralised identifiers, identity model, tokens or wider agent-world claims.

## Self-hosting & HMRC credentials

Register YOUR OWN application on HMRC's Developer Hub — client_id/client_secret
are never published or shared (HMRC policy). See `api/RUNBOOK.md`.

## Documentation

- [`docs/MONEY-BOUNDARY-ADDENDUM-2026-12-08.md`](docs/MONEY-BOUNDARY-ADDENDUM-2026-12-08.md) — recorded G3 regulatory, privacy and incentive boundary review for planned paid B2B/agent API services under Mindicraft Limited while keeping consumer TaxSorted free
- [`docs/SERVICE-REBUILD.md`](docs/SERVICE-REBUILD.md) — current roadmap, progress map, user needs, next development and release dependencies
- [`docs/README.md`](docs/README.md) — current contracts, workflow ownership and historical plans
- [`docs/PRODUCTION-GAPS.md`](docs/PRODUCTION-GAPS.md) — prioritized fixes, dependencies and acceptance checks
- [`docs/CONSOLIDATION.md`](docs/CONSOLIDATION.md) — GitHub baseline and preserved local-only commits
- [`docs/ARCHITECTURE-AUDIT.md`](docs/ARCHITECTURE-AUDIT.md) — 2026-09-12 repository map, orphan inventory, first refactors and production gaps
- [`research/README.md`](research/README.md) — the open book's index
- [`docs/ACCOUNTING-INTEGRATIONS.md`](docs/ACCOUNTING-INTEGRATIONS.md) — the provider-neutral
  source → review → reconciliation → tax module → HMRC receipt architecture, current industry
  boundaries and delivery order
- [`research/uk/filing/README.md`](research/uk/filing/README.md) — every UK filing
  obligation: forms, deadline formulas, penalties, API specs, submission workflow
- [`research/uk/personal-tax/README.md`](research/uk/personal-tax/README.md) — UK personal-tax optimisation playbook (玩爆英國個税), source ledger, and safe boundaries
- [`research/uk/tax-expert/README.md`](research/uk/tax-expert/README.md) — the shared evidence contract, capability map, privacy boundary and first deep MTD path
- [`docs/TAX-POSITION-PASSPORT.md`](docs/TAX-POSITION-PASSPORT.md) — the local-storage,
  portable export, assurance, API schema and privacy boundaries of the Tax Position Passport
- [`docs/UNDERSTANDING-METHOD.md`](docs/UNDERSTANDING-METHOD.md) — how the public Castle
  method meets TaxSorted's sources, why graph, visible unknowns and strict privacy boundary
- [`research/uk/tax-types/sdlt.md`](research/uk/tax-types/sdlt.md) — the first SDLT ruleset,
  its primary sources, exclusions, rounding and legacy XML recognition path
- [`research/uk/tax-system/README.md`](research/uk/tax-system/README.md) — who makes,
  feeds, runs, funds, challenges and enforces UK tax, with a machine-readable evidence graph
- [`research/uk/tax-industry/README.md`](research/uk/tax-industry/README.md) — how people
  enter the industry, what each credential or licence really does, who controls it and pays
- [`research/uk/charities/README.md`](research/uk/charities/README.md) — how the UK charity
  sector works: relief conditions, registers, money, stewardship, duties and safe reuse
- [`research/uk/charity-accountability/README.md`](research/uk/charity-accountability/README.md)
  — the zero-row words-and-actions contract, full admission conditions, example and validator
- [`research/uk/public-funding/README.md`](research/uk/public-funding/README.md) — how pooled
  public money becomes authority, allocations, health and education delivery, accounts and audit
- [`research/uk/case-commons/README.md`](research/uk/case-commons/README.md) — the UK
  public-power case method, source ledger, money-language rules, local custody boundary and first
  evidence-bounded Haworth deep dive
- [`research/uk/case-commons/AGENTTOOL.md`](research/uk/case-commons/AGENTTOOL.md) —
  optional, exact-pinned AgentTool SDK 0.16.3 npm artifact for verifying one public
  packet and placing it in a caller-operated loopback `agent-data/v1` node; dry-run by default and
  no hosted write
- `/uk/cases` — public case commons and `/uk/cases/haworth-v-hmrc` — the first deep case
- `/uk/accountability` — public page: who watches, under what authority and method, what they
  publish, who can challenge them, and where the evidence still stops
- [`research/uk/politics/official-events-method.md`](research/uk/politics/official-events-method.md)
  — proposed evidence contract for official words, votes, decisions and actions; named
  attributions remain unimplemented behind a separate legal and human review
- [`docs/PUBLIC-DATA-CHARTER.md`](docs/PUBLIC-DATA-CHARTER.md) — the agent-authored draft
  explaining the public API's distribution, safety and rights choices; awaiting Yu's adoption
- [`research/uk/tax-identity/README.md`](research/uk/tax-identity/README.md) — the
  scoped, effective-dated identity vector, legal-form archetypes, overlapping identities,
  category lineage, synthetic examples, source ledger and named coverage gaps
- `/uk/tax-industry` — public page: roles, exams, lawful routes, pay, origins and barriers
- `/uk/charities` — public page: conditional reliefs, regulators, money, control and help routes
- `/uk/public-funding` — public page: where tax joins public funds and how health and education money moves
- `/uk/personal-tax` — public page: local ANI threshold checker, 7 UK plays, official receipts, ordinary counter-moves
- `/uk/tax-expert` — public page: honest UK coverage stages and two local-only deep assessments
- `regs/research/` — the MTD Income Tax regulatory corpus: mandate, API surface,
  recognition process, fraud-prevention headers, 2026-27 tax substance — every claim cited

## UK personal tax threshold optimiser

The engine now includes a legal UK personal threshold scanner for 2026/27:

```ts
import { planUKPersonalTax } from "@taxsorted/engine/uk/personal";

const plan = planUKPersonalTax({
  employmentIncome: 112_000,
  children: 2,
  reliefAtSourcePensionContributionsNet: 9_600,
});
```

It is deliberately **planning/compliance tooling**, not evasion tooling. It highlights
lawful pressure points and records the caveats instead of inventing fake loopholes:

- adjusted net income and reliefs
- £100,000 Personal Allowance taper / effective 60% band
- High Income Child Benefit Charge around £60,000–£80,000
- Tax-Free Childcare's per-partner £100,000 income condition, without pretending to decide full eligibility
- pension annual allowance, tapered annual allowance and MPAA warnings
- dividend allowance and CGT annual exempt amount reminders
- legal levers such as pension contributions, salary sacrifice, Gift Aid, ISA sheltering,
  disposal timing and spouse/civil-partner planning where real and documented

Scope note: the module covers UK-wide thresholds and England/Wales/Northern Ireland
non-savings income-tax bands. Scottish earned-income bands are flagged as a caveat rather
than silently miscalculated.

## License

Code: AGPL-3.0 (see [LICENSE](LICENSE)) — the MTD VAT precedent showed free tools get
captured and re-priced; AGPL keeps hosted forks honest. Content (Learn pages, `regs/`
research corpus): CC BY-SA 4.0 (see [CONTENT-LICENSE](CONTENT-LICENSE)).

Built in the open by one human and one AI, mapped to HMRC's generative-AI guidelines
(transparency page coming with M2).
