-- 011_api_workspace_billing.sql — workspace-scoped commercial API billing,
-- aggregate usage metering, integer-pence prepaid credit ledger, Stripe webhook
-- idempotency, and key lifecycle audit trail (Agent API Slice 1, G3-A).
--
-- Boundary invariants:
--   - Consumer passkey accounts (`users`) remain PII-free and untouched.
--   - Billing metadata lives strictly on `api_workspaces`.
--   - Usage metering records only aggregate counts and integer-pence ledger
--     entries keyed by opaque request_id UUIDs. Request payloads and answers
--     are never persisted.
--   - `api_key_audit_events` never stores plaintext keys, key hashes, or
--     taxpayer facts.

alter table api_workspaces
  add column if not exists plan_code text not null default 'sandbox'
    check (plan_code in ('sandbox', 'payg', 'builder', 'platform', 'commercial_engine')),
  add column if not exists billing_status text not null default 'free'
    check (billing_status in ('free', 'active', 'past_due', 'canceled')),
  add column if not exists billing_environment text not null default 'test'
    check (billing_environment in ('test', 'live')),
  add column if not exists billing_email text,
  add column if not exists stripe_customer_id text,
  add column if not exists stripe_subscription_id text,
  add column if not exists monthly_live_quota integer not null default 250
    check (monthly_live_quota >= 0),
  add column if not exists credit_balance_pence bigint not null default 0
    check (credit_balance_pence >= 0),
  add column if not exists hard_spend_cap_pence bigint
    check (hard_spend_cap_pence is null or hard_spend_cap_pence >= 0),
  add column if not exists current_period_end timestamptz;

create unique index if not exists api_workspaces_stripe_customer_env_uidx
  on api_workspaces (billing_environment, stripe_customer_id)
  where stripe_customer_id is not null;

create unique index if not exists api_workspaces_stripe_subscription_env_uidx
  on api_workspaces (billing_environment, stripe_subscription_id)
  where stripe_subscription_id is not null;

-- Append-only key and billing lifecycle audit trail (G3-A section 6, gate 2).
create table if not exists api_key_audit_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references api_workspaces(id) on delete cascade,
  key_id uuid references api_keys(id) on delete set null,
  key_prefix text check (
    key_prefix is null or key_prefix ~ '^ts_(test|live)_[A-Za-z0-9_-]{8}$'
  ),
  event_type text not null check (
    event_type in (
      'workspace_created',
      'key_issued',
      'key_rotated',
      'key_revoked',
      'workspace_suspended',
      'workspace_reactivated',
      'plan_changed',
      'credit_topped_up',
      'spend_cap_updated'
    )
  ),
  actor_type text not null check (
    actor_type in ('operator', 'self_service', 'stripe_webhook')
  ),
  actor_ref text not null check (length(btrim(actor_ref)) between 1 and 160),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now()
);

create index if not exists api_key_audit_events_workspace_created_idx
  on api_key_audit_events (workspace_id, created_at desc);

-- Aggregate monthly call metering only — zero taxpayer facts stored.
create table if not exists api_usage_monthly (
  workspace_id uuid not null references api_workspaces(id) on delete cascade,
  period_ym text not null check (period_ym ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  mode text not null check (mode in ('test', 'live')),
  scope text not null check (length(btrim(scope)) between 1 and 64),
  billable_calls integer not null default 0 check (billable_calls >= 0),
  non_billable_calls integer not null default 0 check (non_billable_calls >= 0),
  billed_pence bigint not null default 0 check (billed_pence >= 0),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, period_ym, mode, scope)
);

-- Integer-pence prepaid credit ledger with hard stop at 0p and idempotency keys.
create table if not exists api_credit_ledger (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references api_workspaces(id) on delete cascade,
  entry_type text not null check (
    entry_type in ('topup', 'usage_debit', 'refund', 'adjustment')
  ),
  amount_pence bigint not null check (amount_pence <> 0),
  balance_after_pence bigint not null check (balance_after_pence >= 0),
  request_id text,
  scope text,
  stripe_event_id text,
  note text not null default '',
  created_at timestamptz not null default now(),
  check (
    (entry_type in ('topup', 'refund') and amount_pence > 0)
    or (entry_type = 'usage_debit' and amount_pence < 0)
    or (entry_type = 'adjustment')
  )
);

create unique index if not exists api_credit_ledger_request_uidx
  on api_credit_ledger (workspace_id, request_id)
  where request_id is not null and entry_type = 'usage_debit';

create unique index if not exists api_credit_ledger_stripe_event_uidx
  on api_credit_ledger (stripe_event_id)
  where stripe_event_id is not null;

create index if not exists api_credit_ledger_workspace_created_idx
  on api_credit_ledger (workspace_id, created_at desc);

-- Raw Stripe webhook event idempotency table with strict environment pinning.
create table if not exists stripe_webhook_events (
  event_id text not null,
  environment text not null check (environment in ('test', 'live')),
  livemode boolean not null,
  event_type text not null,
  workspace_id uuid references api_workspaces(id) on delete set null,
  processed_at timestamptz not null default now(),
  primary key (event_id, environment),
  check (livemode = (environment = 'live'))
);
