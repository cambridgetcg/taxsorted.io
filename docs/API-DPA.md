# TaxSorted.io Developer & Agent API — UK GDPR Data Processing Addendum (DPA)

**Status:** Pre-launch review draft (authored 2026-12-08). Live Stripe paid checkout is closed until Mindicraft Limited completes ICO registration, international-transfer verification (UK IDTA / UK Addendum to EU SCCs for US-headquartered subprocessors), and qualified UK privacy review, replacing all `[TO BE COMPLETED]` fields below.  
**Processor:** Mindicraft Limited (England & Wales, Company No. `13782045`), registered office: `[TO BE COMPLETED]`, ICO registration number: `[TO BE COMPLETED BEFORE LIVE PAID LAUNCH]` ("**Mindicraft**").  
**Controller:** The business customer accepting the [TaxSorted.io API Terms of Service](API-TERMS.md) ("**Customer**").

---

## 1. Purpose and role boundary

1.1 **Why this DPA exists even for a stateless API.** TaxSorted's compute endpoints (`POST /v1/uk/*`) request no direct identifiers (no name, address, NINO, UTR or VRN) and write **zero** request payloads or generated results to application storage (`storesRequestFacts: false`). Nonetheless, under UK GDPR (Article 4(1)), minimised financial or property transaction facts transmitted over HTTPS alongside a workspace identifier can still constitute personal data where the Customer can link them to an identifiable natural person. Where the Customer transmits such data to the API Service, the Customer acts as **Controller** and Mindicraft acts as **Processor** under UK GDPR Article 28.

1.2 **Separate controller activities (workspace account & billing).** Mindicraft acts as an independent **Controller** solely for:
- WebAuthn passkey credentials and session tokens needed to authenticate a Developer Console operator (`users`, `passkeys`, `sessions` — zero email/PII stored on `users`);
- optional workspace `billing_email`, Stripe customer/subscription IDs, aggregate monthly call counters (`api_usage_monthly`), integer-pence credit ledger rows (`api_credit_ledger`) and key-lifecycle audit logs (`api_key_audit_events`).

---

## 2. Details of Processing (UK GDPR Article 28(3))

| Element | Specification |
|---|---|
| **Subject matter** | Transient, in-memory execution of deterministic UK tax calculation, classification and 9-box VAT validation endpoints (`POST /v1/uk/sdlt/calculations`, `POST /v1/uk/vat/validate`, `POST /v1/uk/tax-expert/mtd-income-tax/assessments`, `POST /v1/uk/personal-tax/thresholds`). |
| **Duration** | Milliseconds per HTTPS request. No compute request body or response body is written to PostgreSQL, object storage, analytics or training pipelines. |
| **Nature and purpose** | Receiving structured JSON inputs over TLS, validating schemas, executing deterministic TypeScript rules in memory, returning the structured JSON response, and incrementing aggregate workspace usage counters. |
| **Categories of data subjects** | Natural persons whose minimised tax or transaction facts are evaluated by the Customer (e.g. residential property buyers, sole traders, landlords, parents claiming Child Benefit or Tax-Free Childcare). |
| **Types of personal data** | Minimised monetary figures, dates, residency/filing flags and legal classifications supplied by the Customer. **Prohibited by contract:** direct identifiers (names, NINOs, UTRs, VRNs, addresses) and Special Category Data (Article 9) or criminal-offence data (Article 10). |
| **Retention** | **0 seconds in application storage** for request/response payloads. Aggregate billing/usage counters and key-lifecycle audit logs are retained for the active workspace lifetime and up to 6 years for UK statutory accounting/tax records (Companies Act 2006 / Finance Act 1998). |

---

## 3. Processor obligations

Mindicraft shall:

1. **Documented instructions:** Process Customer personal data strictly to execute the requested stateless API call in accordance with these Terms and this DPA, unless required otherwise by UK law.
2. **Confidentiality:** Ensure all personnel or contractors with access to production infrastructure are bound by enforceable confidentiality obligations.
3. **Zero payload storage & no AI training:** Never persist compute request facts or results in application databases, never echo request fact values in validation/server error payloads, send `Cache-Control: no-store` on every compute response, and never use Customer inputs or outputs for model training (`usedForTraining: false`).
4. **Technical and organisational security measures (Article 32):**
   - TLS 1.2+/HTTPS encryption in transit across Cloudflare edge and Fly.io ingress;
   - SHA-256 hashing of all API keys at rest (plaintext never stored);
   - WebAuthn user-verifying passkeys for Developer Console workspace administration (recovery-code sessions excluded);
   - strict separation between machine compute routes and browser-session routes, with no browser Bearer CORS;
   - strict 16 KiB body limits, duplicate-JSON-key rejection, and constant-time HMAC-SHA256 verification on Stripe webhooks;
   - automated CI dependency auditing (`npm audit --omit=dev --audit-level=high`) and disposable PostgreSQL dump/restore testing.
   - *Honest boundary:* No ISO 27001, SOC 2 or third-party penetration-test certification is claimed at this stage (`publishedSecurityAssessment: false`).
5. **Data subject rights assistance:** Because compute payloads are not retained after the HTTP response completes, Mindicraft holds no stored end-taxpayer records to retrieve, rectify or erase. Mindicraft will promptly assist the Customer with any workspace-level deletion or metadata enquiry sent to `[TO BE COMPLETED: PRIVACY CONTACT EMAIL]`.
6. **Personal data breach notification:** Mindicraft will notify the Customer without undue delay (and no later than 48 hours after becoming aware) of any confirmed personal data breach affecting the Customer's workspace or API traffic, describing the nature of the incident, affected scope and mitigation steps.
7. **Deletion on termination:** Because compute payloads are ephemeral, nothing persists post-request. Upon workspace closure, Mindicraft revokes all workspace keys and deletes non-statutory workspace metadata within 30 days, retaining only invoice/ledger records required by UK company and tax law.

---

## 4. Subprocessors and international transfers

4.1 **Authorised subprocessors.** The Customer grants general written authorisation for Mindicraft to engage the subprocessors listed below. Mindicraft will give at least 30 days' notice (via workspace `billing_email` and `/developers`) before adding or replacing a subprocessor.

| Subprocessor | Role | Data handled | Region / Transfer status |
|---|---|---|---|
| **Fly.io, Inc.** | API compute hosting and managed PostgreSQL | Transient in-memory HTTPS compute traffic; workspace metadata, key hashes, usage counters and credit ledger in Postgres | London (`lhr`) primary region; US parent company — `[TO BE COMPLETED BEFORE LIVE PAID LAUNCH: VERIFY FLY.IO DPA & UK INTERNATIONAL DATA TRANSFER ADDENDUM / UK-US DATA BRIDGE STATUS]` |
| **Cloudflare, Inc.** | Static frontend hosting (`taxsorted.io`), DNS and edge TLS | Static web pages, Developer Console assets, DNS/edge transport metadata | Global edge; US parent company — `[TO BE COMPLETED BEFORE LIVE PAID LAUNCH: VERIFY CLOUDFLARE DPA & UK ADDENDUM]` |
| **Stripe Payments UK Limited / Stripe, Inc.** | Payment processing, Checkout, Billing Portal and invoicing (paid workspaces only; never receives compute payloads) | Workspace `billing_email`, company/billing details and payment method entered directly on Stripe Checkout | UK/EEA/US — governed by Stripe Services Agreement & Stripe DPA (UK Addendum / UK-US Data Bridge). Never receives UK tax calculation facts. |

4.2 **Pre-launch transfer gate.** Before turning on live paid onboarding (`DEVELOPER_BILLING_STRIPE_ENABLED=true`), Mindicraft Limited must execute/verify current UK GDPR DPAs and valid UK transfer mechanisms (UK-US Data Bridge / UK IDTA / UK Addendum to EU SCCs) with Fly.io, Cloudflare and Stripe, and record them in [OPERATING-EVIDENCE.md](OPERATING-EVIDENCE.md).

---

## 5. Audit and verification

Mindicraft publishes its open-source architecture, schema contracts, OpenAPI specifications and automated test suites so Customers can verify the stateless, zero-payload-storage design directly. Formal on-site audits are available only under signed Enterprise contracts; for Sandbox, PAYG, Builder and Scale workspaces, Mindicraft will respond in writing within 15 business days to reasonable annual security/privacy questionnaires.

---

## 6. Governing law

This DPA is governed by the laws of **England and Wales** and forms part of the [TaxSorted.io API Terms of Service](API-TERMS.md) once ratified and published for live paid use.
