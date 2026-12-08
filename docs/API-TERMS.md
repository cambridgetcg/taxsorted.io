# TaxSorted.io Developer & Agent API — B2B Terms of Service

**Status:** Pre-launch review draft (authored 2026-12-08). Live Stripe paid checkout is closed until Mindicraft Limited completes owner and qualified UK legal review and replaces all `[TO BE COMPLETED]` fields below.  
**Supplier:** Mindicraft Limited, a private company limited by shares incorporated in England and Wales (Company No. `13782045`), registered office: `[TO BE COMPLETED: REGISTERED OFFICE ADDRESS FROM COMPANIES HOUSE]` ("**Mindicraft**", "**we**", "**us**").  
**Service:** The TaxSorted.io hosted stateless compute API (`https://api.taxsorted.io/v1/uk/*`) and self-service Developer Console (`https://taxsorted.io/developers`) (together, the "**API Service**").  
**Notice of independence:** TaxSorted.io is operated by Mindicraft Limited and is not connected to `taxsorted.co.uk` (MABI VF Ltd), `Tax-Sorted Ltd`, `MTDsorted®`, or HM Revenue & Customs (HMRC).

---

## 1. Scope and B2B nature of these Terms

1.1 **Business use only.** These Terms govern commercial, professional, developer and automated-agent access to the API Service. By creating a Developer Workspace, minting an API key, purchasing prepaid GBP credits or subscribing to a paid plan, you confirm that you are acting in the course of a business, trade, profession or software project ("**Customer**", "**you**") and have authority to bind your organisation.

1.2 **Public commons unaffected.** Nothing in these Terms restricts or charges for TaxSorted.io's consumer web tools, `TaxSorted Local`, or sessionless public open-data reads (`/v1/wake`, `/v1/agent/tools`, `/llms.txt`, `/agent.txt`, `/v1/open-data`, `/v1/why-graph`, OpenAPI slices), which remain free under their stated licences (CC BY-SA 4.0 for TaxSorted-authored curation and documentation; upstream source licences preserved; AGPL-3.0 for open-source server code once published).

1.3 **Dual commercial engine licence separate.** These Terms cover hosted API calls only. Embedding `@taxsorted/engine` inside proprietary closed-source software without AGPL-3.0 reciprocity requires a separate written commercial dual licence from Mindicraft.

---

## 2. What the API Service does — and does not do

2.1 **Deterministic technical calculation software.** The API Service exposes bounded, stateless UK tax calculation, classification and validation endpoints:
- `POST /v1/uk/sdlt/calculations` (`sdlt:calculate`)
- `POST /v1/uk/vat/validate` (`vat:validate`)
- `POST /v1/uk/tax-expert/mtd-income-tax/assessments` (`tax-expert:assess`)
- `POST /v1/uk/personal-tax/thresholds` (`personal-tax:assess`)
- `GET /v1/api-workspace` (presented-key inspection)

2.2 **Not tax, legal, accountancy or regulated financial advice.** Mindicraft supplies technical calculation and rule-checking software only. The API Service does **not**:
- provide bespoke tax advice, legal advice, accountancy services, audit assurance or FCA-regulated financial promotions/recommendations;
- act as a tax adviser, HMRC agent or representative for you or your clients;
- register, sign up, prepare or submit any tax return, update or payment to HMRC; or
- verify the accuracy, completeness or legal characterisation of facts you supply.

2.3 **Explicit review stops (`needs_review`, `needs-facts`, `source_review_required`).** Where a fact is missing/unknown, falls outside the documented bounded ruleset, requires HMRC or professional judgement, or rests on an overdue primary-source ledger, the API Service stops explicitly rather than fabricating an estimate. You are solely responsible for heeding those stops and for exercising independent professional judgement before relying on any output.

2.4 **Caller matter-file retention duty.** The API Service is stateless and does **not** store request payloads, generated answers, client records or signed evidence archives. Whenever you rely on an API response in client, compliance or automated workflows, **you must archive**:
1. the exact request JSON sent;
2. the exact response JSON received;
3. the `X-Request-ID` response header and any returned `requestHash`;
4. the capability/ruleset revision and every dated source cited in the response; and
5. your own internal fact classification, reviewer and approval record.

---

## 3. Workspaces, passkeys, API keys and acceptable use

3.1 **Passkey authentication and key isolation.** Developer Workspaces are managed through WebAuthn passkeys on `https://taxsorted.io/developers`. Recovery-code sessions cannot mint, rotate or revoke API keys. Plaintext API keys (`ts_test_*` and `ts_live_*`) are shown once at issuance; Mindicraft stores only SHA-256 digests and cannot recover a lost plaintext key.

3.2 **Server-to-server use only.** Workspace API keys are intended strictly for server-to-server calls. You must not embed workspace API keys in client-side browser bundles, mobile binaries or public repositories. You are responsible for rotating keys before expiry (maximum 400 days) and revoking compromised keys immediately.

3.3 **Data minimisation.** You must **not** include direct taxpayer identifiers (such as client names, postal addresses, National Insurance numbers, Unique Taxpayer References, VAT Registration Numbers, bank account details or privileged matter files) in stateless compute requests. You acknowledge that minimised financial or transaction facts may still constitute personal data under UK GDPR when linked to an individual in your systems; see [API-DPA.md](API-DPA.md).

3.4 **Prohibited uses.** You must not:
- misrepresent TaxSorted.io outputs as HMRC-endorsed, officially filed or professionally certified advice;
- attempt to bypass workspace rate limits, spend caps, key scopes or billing controls;
- use the API Service to run an automated tax-evasion scheme, fraudulent HMRC claim or unlawful scraping/abuse of our infrastructure; or
- resell raw unauthenticated access to your workspace key as an open proxy.

---

## 4. Pricing, billing, non-billable calls and refunds (GBP via Stripe)

4.1 **Plans and unit pricing.** Current GBP prices, monthly included quotas and per-minute burst rate limits are published on `https://taxsorted.io/developers` and `GET /v1/uk/professional-tools`:
- **Developer Sandbox:** £0/month — 50 live calls and 250 test calls per calendar month (10 req/min).
- **Pay-As-You-Go Credits:** prepaid GBP packs (from £10) via Stripe Checkout — 2p per billable standard calculation (`sdlt:calculate`, `vat:validate`), 5p per billable deep assessment (`tax-expert:assess`, `personal-tax:assess`), 20 req/min.
- **Builder / Firm:** £49/month (£490/year) — 5,000 live calls and 2,500 test calls/month, 30 req/min, optional opt-in 1p/call credit fallback.
- **Platform / Scale:** £199/month (£1,990/year) — 35,000 live calls and 10,000 test calls/month, 60 req/min, optional opt-in 1p/call credit fallback.

4.2 **Non-billable calls.** You are **never billed** for:
- `4xx` client/validation/authentication errors or `5xx` server errors;
- calls authenticated with `ts_test_` keys; or
- calls returning `source_review_required` (where TaxSorted's own admitted source ledger is overdue for review).

Completed `200` evaluations on `ts_live_` keys — including valid `needs_review` or `needs-facts` outcomes and `valid: false` VAT validation verdicts — consume included monthly quota or prepaid credits.

4.3 **No surprise overages.** Prepaid credit balances enforce a hard stop at £0.00 (`429 quota_exceeded`) and never auto-charge your payment method. Subscription workspaces stop at included monthly quota unless you explicitly enable `allowCreditFallback` with a positive prepaid balance (and subject to any `monthlySpendCapPence` you configure).

4.4 **VAT status.** All prices are stated in Pounds Sterling (GBP). While Mindicraft Limited remains below the UK VAT registration threshold (and unless voluntarily registered), no UK VAT is charged on invoices. If Mindicraft becomes VAT-registered in future, we will give at least 30 days' notice before adding UK VAT to recurring subscriptions or new credit purchases.

4.5 **Payment processing and cancellation.** Payments, invoices and subscription cancellations are processed by Stripe (`Stripe Payments UK Limited`). You may cancel a monthly or annual subscription at any time via the Stripe Billing Portal in the Developer Console; access to paid quota continues until the end of the current paid billing period, after which the workspace steps down cleanly to `payg` (preserving any remaining prepaid credits) or `sandbox`.

4.6 **Refunds and unused credits.** Prepaid credit packs are non-refundable once consumed, except where a verified Mindicraft billing error over-debited your ledger (in which case we will promptly credit or refund the overcharged amount). Unused prepaid credits do not auto-expire for active workspaces; if we ever retire the API Service, we will give at least 90 days' notice and refund unused prepaid balances on request.

---

## 5. Source freshness, availability and changes

5.1 **No general SLA on Sandbox, PAYG or Builder.** Unless you hold a separate signed Platform/Scale or Enterprise SLA schedule, the API Service is provided on a commercially reasonable endeavours basis without a guaranteed uptime percentage. We publish source review dates on admitted rulesets and operate automated 14-day pre-expiry monitoring.

5.2 **Emergency stops and security suspension.** We may temporarily pause an endpoint, activate a source-review stop or suspend a compromised workspace key without notice where necessary to prevent inaccurate tax outputs after a law change, mitigate abuse or protect system security.

5.3 **Price and API changes.** We will give at least 30 days' written notice (via workspace `billing_email` and `/developers`) before increasing recurring plan prices or making breaking changes to a `/v1/*` contract, except where urgent legislative changes require immediate rule updates.

---

## 6. Intellectual property and data use

6.1 **No training on caller data.** Mindicraft does **not** persist compute request facts or responses and does **not** use caller inputs or outputs to train or fine-tune machine-learning models (`usedForTraining: false`).

6.2 **Your outputs.** You may copy, store, display and include API responses (including `WhyGraph` explanations and source citations) in your internal working papers, client reports and software applications, subject to upstream third-party source licences (such as Open Government Licence v3.0 for Crown copyright material).

---

## 7. Warranties and limitation of liability

7.1 **Statutory exclusions preserved.** Nothing in these Terms excludes or limits either party's liability for death or personal injury caused by negligence, fraud or fraudulent misrepresentation, or any other liability that cannot lawfully be excluded or limited under the laws of England and Wales.

7.2 **Exclusion of indirect loss.** Subject to clause 7.1, neither party is liable for loss of profit, loss of revenue, loss of goodwill, business interruption, HMRC penalties/interest arising from unreviewed automated filings or indirect/consequential loss.

7.3 **Liability cap.** Subject to clause 7.1, Mindicraft's total aggregate liability arising out of or in connection with these Terms or the API Service in any 12-month period is limited to the greater of:
- the total fees actually paid by you to Mindicraft for the API Service in the 12 months immediately preceding the event giving rise to the claim; or
- **£100 GBP** (for free Developer Sandbox workspaces).

---

## 8. Term, termination and governing law

8.1 **Termination.** You may stop using the API Service and revoke your keys at any time. Either party may terminate for material breach not remedied within 14 days of written notice.

8.2 **Governing law and jurisdiction.** These Terms and any dispute or claim (including non-contractual disputes or claims) arising out of or in connection with them are governed by and construed in accordance with the law of **England and Wales**, and the courts of England and Wales have exclusive jurisdiction.

8.3 **Notices.** Operational, legal and privacy notices to Mindicraft Limited: `[TO BE COMPLETED: DEDICATED LEGAL/SUPPORT EMAIL, e.g. legal@taxsorted.io]`.
