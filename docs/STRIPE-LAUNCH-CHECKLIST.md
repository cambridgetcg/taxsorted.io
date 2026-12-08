# Stripe Launch & Test-Mode Rehearsal Checklist — Mindicraft Limited

**Operating entity:** Mindicraft Limited (England & Wales, Company No. `13782045`)  
**Primary currency:** GBP (`gbp`)  
**Current runtime state:** **Fail-closed (`503 billing_not_configured`)** until all gates below are completed and `DEVELOPER_BILLING_STRIPE_ENABLED=true` is explicitly set in Fly secrets.

This checklist separates **(A) free self-service sandbox rollout**, **(B) Stripe test-mode rehearsal**, and **(C) live GBP commercial launch**.

---

## Phase A — Safe to deploy immediately (Stripe still closed)

Deploying branch `feat/agent-api-slice-0-20261208` with default environment variables enables **free self-service Developer Sandbox workspaces** (`50 live + 250 test calls/month`) while keeping all Stripe Checkout, Billing Portal and webhook endpoints fail-closed (`503`):

- [ ] Confirm GitHub Actions `Pull request checks` (Node 22) and `Disposable database recovery` (PostgreSQL 16 + PostgreSQL 17, verifying migration `011_api_billing_and_usage.sql` + constraints + dump/restore) are green on the PR.
- [ ] Merge PR to `main`; wait for Fly release command (`npm run migrate --workspace @taxsorted/api`) to apply `011_api_billing_and_usage.sql` cleanly.
- [ ] Verify post-deploy smoke checks (`scripts/release/smoke-api.sh`) pass and `POST https://api.taxsorted.io/v1/webhooks/stripe` returns `503 billing_not_configured`.
- [ ] Sign in with a passkey on `https://taxsorted.io/developers`, create a sandbox workspace, verify the one-time `ts_test_` + `ts_live_` reveal, run `GET /v1/api-workspace`, `POST /v1/uk/personal-tax/thresholds` and `POST /v1/uk/vat/validate`, and confirm `/developers` displays the dashed `STRIPE BILLING NOT LIVE YET` boundary note.

---

## Phase B — Stripe Test Mode end-to-end rehearsal (before live keys)

### 1. Create Stripe Test-Mode products & prices (GBP)

In the Mindicraft Limited Stripe Dashboard (**Test mode**):

| Product | Billing type | GBP Price | Env var |
|---|---|---|---|
| TaxSorted API — Builder / Firm | Recurring monthly | £49.00 / month | `STRIPE_PRICE_BUILDER_MONTHLY` |
| TaxSorted API — Builder / Firm (Annual) | Recurring yearly | £490.00 / year | `STRIPE_PRICE_BUILDER_ANNUAL` |
| TaxSorted API — Platform / Scale | Recurring monthly | £199.00 / month | `STRIPE_PRICE_SCALE_MONTHLY` |
| TaxSorted API — Platform / Scale (Annual) | Recurring yearly | £1,990.00 / year | `STRIPE_PRICE_SCALE_ANNUAL` |
| TaxSorted API — £10 Credit Pack *(optional — inline fallback exists)* | One-time | £10.00 | `STRIPE_PRICE_CREDITS_1000` |
| TaxSorted API — £25 Credit Pack *(optional — inline fallback exists)* | One-time | £25.00 | `STRIPE_PRICE_CREDITS_2500` |
| TaxSorted API — £100 Credit Pack *(optional — inline fallback exists)* | One-time | £100.00 | `STRIPE_PRICE_CREDITS_10000` |

Also enable the **Stripe Customer Billing Portal** in Test mode (allow invoice history, payment method updates, and subscription cancellation at period end).

### 2. Run local webhook rehearsal with Stripe CLI

```bash
# Terminal 1: run API locally against a local Postgres with migration 011 applied
DEVELOPER_BILLING_STRIPE_ENABLED=true \
STRIPE_SECRET_KEY=sk_test_... \
STRIPE_WEBHOOK_SECRET=whsec_... \
STRIPE_PRICE_BUILDER_MONTHLY=price_... \
STRIPE_PRICE_BUILDER_ANNUAL=price_... \
STRIPE_PRICE_SCALE_MONTHLY=price_... \
STRIPE_PRICE_SCALE_ANNUAL=price_... \
npm run dev --workspace @taxsorted/api

# Terminal 2: forward Stripe test events to the webhook endpoint
stripe listen --forward-to http://localhost:8787/v1/webhooks/stripe \
  --events checkout.session.completed,customer.subscription.updated,customer.subscription.deleted,invoice.payment_failed
```

Verify every one of these test-mode journeys:

- [ ] **Credit top-up (£10 pack):** Complete Stripe Checkout with test card `4242 4242 4242 4242`. Confirm `checkout.session.completed` returns `200 { received: true, duplicate: false, handled: true }`, workspace plan shifts `sandbox` → `payg`, `credit_balance_pence` increases by `1000`, `api_credit_ledger` logs `stripe_topup`, and `api_key_audit_events` logs `credits_added`.
- [ ] **Webhook replay idempotency:** Re-send the exact same `checkout.session.completed` event from Stripe CLI (`stripe events resend evt_...`). Confirm `200 { received: true, duplicate: true, handled: false }` and credit balance does **not** double.
- [ ] **Live credit debit & non-billable protection:** Exhaust the 50 free live calls (or set `monthly_live_used = 50` in local DB), run `POST /v1/uk/vat/validate` (`200`) and confirm `X-TaxSorted-Cost-Pence: 2` and balance drops by `2p`. Send a malformed `422` payload and confirm `X-TaxSorted-Cost-Pence: 0` and balance is unchanged.
- [ ] **Hard spend cap:** Set `monthlySpendCapPence` via `/developers`, verify calls stop cleanly at `429 quota_exceeded` (`reason: "spend_cap_reached"`).
- [ ] **Builder subscription + Billing Portal + cancellation:** Subscribe to Builder (£49/mo), confirm workspace plan updates to `builder` (`5,000` live included), open Stripe Billing Portal, cancel subscription, confirm `customer.subscription.deleted` steps workspace down to `payg` (preserving any unused prepaid credits!) or `sandbox` (if balance is `0`).
- [ ] **Emergency stop drill:** Set `DEVELOPER_BILLING_STRIPE_EMERGENCY_STOP=true`, restart API, verify checkout, portal and webhooks return `503 billing_not_configured` while existing active API keys continue executing unaffected.

---

## Phase C — Corporate, legal & production cutover gates (before live GBP payments)

Do **not** set live `sk_live_*` keys or `DEVELOPER_BILLING_STRIPE_ENABLED=true` in production until every gate below is signed off by Yu:

### 1. Corporate, tax & regulatory (Mindicraft Limited, Co. no. `13782045`)
- [ ] **Stripe UK live KYC & bank payout** approved in Mindicraft Limited's name (business bank account verified).
- [ ] **HMRC Corporation Tax active notification:** Notify HMRC within **3 months** of Mindicraft Limited commencing active trading (ends dormant-company status; prepare for active micro-entity Companies House accounts + CT600).
- [ ] **UK VAT threshold tracking:** Confirm rolling 12-month UK taxable turnover is below £90,000 (keep VAT-exempt/no-VAT disclosure accurate). Set an internal alert at £75,000 rolling 12-month revenue to register for VAT and enable Stripe Tax well before crossing £90,000.
- [ ] **ICO data protection fee** paid and Mindicraft Limited's ICO registration number recorded in [API-DPA.md](API-DPA.md).
- [ ] **G1 naming clearance:** Complete formal UKIPO/trademark review (considering `MTDsorted®` UK00003882443, `taxsorted.co.uk` and `Tax-Sorted Ltd`) or record Yu's signed commercial risk acceptance before paid promotion.

### 2. Legal & privacy publication
- [ ] Review and ratify [docs/API-TERMS.md](API-TERMS.md) and [docs/API-DPA.md](API-DPA.md) with qualified UK commercial/privacy counsel; replace every `[TO BE COMPLETED]` field (registered office, ICO number, dedicated `legal@` / `privacy@` contact).
- [ ] Verify current subprocessor DPAs and UK international data transfer mechanisms for **Fly.io**, **Cloudflare**, and **Stripe**, and record evidence in [OPERATING-EVIDENCE.md](OPERATING-EVIDENCE.md).
- [ ] Publish the ratified Terms & DPA URLs on `taxsorted.io` and link them from `/developers` (only then update `publishedProfessionalPrivacyAndRetentionPolicy` in `professional-tools.ts`).

### 3. Production Stripe configuration on Fly (`taxsorted-api`)
- [ ] Recreate the exact GBP Products & Prices in **Stripe Live mode** and enable the Live Customer Billing Portal.
- [ ] Register live webhook endpoint `https://api.taxsorted.io/v1/webhooks/stripe` subscribing strictly to:
  - `checkout.session.completed`
  - `customer.subscription.updated`
  - `customer.subscription.deleted`
  - `invoice.payment_failed`
- [ ] Configure Fly secrets (never commit values to Git or `fly.toml`):

```bash
fly secrets set -a taxsorted-api \
  DEVELOPER_BILLING_STRIPE_ENABLED=true \
  DEVELOPER_BILLING_STRIPE_EMERGENCY_STOP=false \
  STRIPE_SECRET_KEY=sk_live_... \
  STRIPE_WEBHOOK_SECRET=whsec_... \
  STRIPE_PRICE_BUILDER_MONTHLY=price_... \
  STRIPE_PRICE_BUILDER_ANNUAL=price_... \
  STRIPE_PRICE_SCALE_MONTHLY=price_... \
  STRIPE_PRICE_SCALE_ANNUAL=price_... \
  STRIPE_PRICE_CREDITS_1000=price_... \
  STRIPE_PRICE_CREDITS_2500=price_... \
  STRIPE_PRICE_CREDITS_10000=price_...
```

- [ ] Run one live £10 penny/credit purchase on Yu's own workspace, verify Stripe receipt + webhook `200` + ledger row, then refund via Stripe Dashboard if testing only.

### Incident kill switches (independent of tax compute routes)

```bash
# Stop all Stripe checkout, portal and webhook mutations immediately (leaves active API keys working):
fly secrets set -a taxsorted-api DEVELOPER_BILLING_STRIPE_EMERGENCY_STOP=true

# Stop new self-service workspace/key issuance (leaves existing keys and revocation working):
fly secrets set -a taxsorted-api DEVELOPER_SELF_SERVICE_KEYS_ENABLED=false
```
