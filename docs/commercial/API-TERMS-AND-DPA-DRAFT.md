# TaxSorted B2B API Terms of Service & UK GDPR Data Processing Addendum (Draft)

**Status:** **DRAFT — not yet active.** Published for internal review and legal sign-off to satisfy Gate #3 of [MONEY-BOUNDARY-ADDENDUM-2026-12-08.md](../MONEY-BOUNDARY-ADDENDUM-2026-12-08.md#L77). Live paid API onboarding remains closed until legal review, Mindicraft Limited Stripe activation, ICO registration, and G1 naming clearance are completed.  
**Supplier:** Mindicraft Limited (registered in England & Wales, company no. `13782045`).  
**Date:** 2026-12-08.

---

## Part A — B2B API Terms of Service (Draft)

### 1. Scope & Eligible Callers
- These terms govern server-to-server use of TaxSorted's authenticated workspace-key API endpoints (`GET /v1/api-workspace`, `POST /v1/uk/sdlt/calculations`, `POST /v1/uk/tax-expert/mtd-income-tax/assessments`, `POST /v1/uk/personal-tax/thresholds`, `POST /v1/uk/vat/validations`, and future scoped compute endpoints).
- Public read-only open-data routes (`/v1/open-data`, `/v1/why-graph`, `/v1/tax-system/uk`, etc.) remain free and governed by their published mixed-rights licence boundaries ([PUBLIC-DATA-CHARTER.md](../PUBLIC-DATA-CHARTER.md)).
- Callers must be business, professional, or developer workspaces using keys server-to-server. Browser CORS `Authorization` headers are intentionally blocked.

### 2. Software-Only / Non-Advisory Boundary
- TaxSorted provides deterministic computational software grounded in cited UK legislation and HMRC guidance. Mindicraft Limited is **not** a law firm, accountancy practice, FCA-regulated adviser, or registered HMRC tax agent for the caller's clients.
- API outputs are advisory calculation/classification results (`effect: "advisory"`). They do not determine facts, prepare or submit returns to HMRC, or replace qualified professional judgment.
- Callers must inspect and honour every `needs_review`, `needs-facts`, `needs_professional_review`, `unsupported`, and `source_review_required` response rather than overriding it silently.

### 3. Caller Matter-File Retention Duty
Because TaxSorted compute endpoints are strictly stateless (`Cache-Control: no-store`, zero server persistence of request facts or outputs), **the calling organisation must retain its own compliance record** at the time of reliance ([API.md](../API.md#L636-L639)):
1. Exact JSON request body transmitted;
2. Exact JSON response body received;
3. `X-Request-ID` response header;
4. Returned `requestHash` (where present);
5. Ruleset / capability versions, `evaluatedOn`, and relied-on statutory source dates;
6. The caller's independent fact classification, human reviewer, and sign-off record.

### 4. Plans, Credits, Non-Billable Failures & No Surprise Bills
- Pricing is stated in **GBP** (integer pence internally). While Mindicraft Limited remains below the £90,000 UK VAT registration threshold (unless voluntarily registered), VAT is not charged and invoices state this clearly.
- **Non-billable failures (permanent guarantee):** Callers are **never billed** for:
  - Test-mode workspace keys (`ts_test_*`);
  - Any HTTP `4xx` input/validation/authentication error or `5xx` server error;
  - TaxSorted's own overdue-source stop (`source_review_required` / `SOURCE_REVIEW_OVERDUE`).
- Only completed HTTP `2xx` deterministic evaluations on `live` keys (`ts_live_*`) — including explicit `needs_review` or `needs-facts` evaluations that return missing facts and statutory citations — count as billable calls.
- **No silent runaway overages:** Subscriptions stop cleanly with HTTP `429 quota_exceeded` when monthly included calls are exhausted unless prepaid credits are funded. Prepaid integer-pence credits hard-stop at `0p` (`402 credit_exhausted`) and respect any explicit workspace `hard_spend_cap_pence` (`429 spend_cap_reached`).

### 5. Security, Keys & Audit Trail
- Workspace keys are generated with 256 bits of cryptographic entropy, shown once at issuance, and stored solely as SHA-256 digests (`api_keys.key_hash`).
- Callers must keep keys confidential, rotate via overlapping finite-expiry replacement keys, and revoke compromised keys immediately.
- Lifecycle mutations (workspace creation, key issuance, rotation, revocation, plan changes, credit top-ups, and spend-cap updates) are recorded in `api_key_audit_events` without storing plaintext keys, key hashes, or taxpayer facts.

### 6. Liability Cap & Governing Law
- To the fullest extent permitted by law, Mindicraft Limited's aggregate liability arising under these API Terms in any 12-month period is capped at the total API fees paid by the calling workspace in the 12 months preceding the claim.
- Nothing excludes liability for fraud, fraudulent misrepresentation, or death/personal injury caused by negligence.
- Governed by the laws of **England and Wales**, subject to the exclusive jurisdiction of the courts of England and Wales.

---

## Part B — UK GDPR Data Processing Addendum (Draft)

### 1. Roles & Data Minimisation
- **Direct identifiers must not be sent:** Callers must **not** include client names, addresses, National Insurance numbers (NINOs), Unique Taxpayer References (UTRs), VAT Registration Numbers (VRNs), or matter references in stateless compute requests.
- **Minimised financial facts:** Even without direct identifiers, caller-supplied transaction or income facts may constitute personal data under UK GDPR where the caller can re-identify the individual. To that extent, the caller acts as **Data Controller** and Mindicraft Limited acts as **Data Processor** solely for transient in-memory computation.
- **Workspace billing contacts:** Mindicraft Limited acts as an independent **Data Controller** for workspace billing metadata (`billing_email`, Stripe customer/subscription IDs, invoices) under contract necessity and UK statutory accounting obligations. Consumer passkey accounts (`users`) remain strictly separated and PII-free.

### 2. Zero-Retention Processing Commitment
- Request payloads and computed tax outputs are processed **exclusively in volatile memory** to produce the HTTP response and are **never written to application databases, analytics warehouses, or AI/ML training corpora** (`storesRequestFacts: false`, `usedForTraining: false`).
- Usage metering persists only aggregate monthly counters `(workspace_id, period_ym, mode, scope, billable_calls, non_billable_calls, billed_pence)` and integer-pence ledger rows keyed by opaque `request_id` UUIDs.
- Error responses never echo caller request fields or query parameters.

### 3. Authorised Subprocessors
| Subprocessor | Purpose | Jurisdiction / Transfer Mechanism |
|---|---|---|
| **Fly.io, Inc.** | API compute hosting (primary region `lhr` — London, UK) and managed PostgreSQL | UK/US — UK IDTA / UK Extension to EU–US DPF (verify current DPA prior to live launch) |
| **Cloudflare, Inc.** | Edge DNS, TLS termination, DDoS protection, static site delivery | Global edge / US — UK IDTA / UK Extension to EU–US DPF |
| **Stripe Payments UK, Ltd / Stripe, Inc.** | Workspace payment processing, Checkout, subscriptions, and invoicing (never receives taxpayer compute payloads) | UK / US — Stripe UK GDPR DPA |

### 4. Security Measures & Incident Notification
- TLS 1.2+ in transit; `Cache-Control: no-store` on all compute responses; strict 16 KiB request body limits and duplicate-JSON-key rejection; SHA-256 key hashing at rest; strict middleware isolation between workspace keys and browser taxpayer sessions.
- Mindicraft Limited will notify affected workspace billing contacts without undue delay (and within **48 hours** of confirming a personal-data breach affecting workspace data) with nature of breach, scope, and remediation steps.

### 5. Deletion & Return on Termination
- Because no request payloads or tax outputs are stored, there are no stored taxpayer records to return or purge on termination.
- Workspace API keys are revoked immediately upon closure; aggregate billing and statutory accounting records are retained solely for the statutory UK company/tax retention period (6 years under Companies Act 2006 / HMRC rules).
