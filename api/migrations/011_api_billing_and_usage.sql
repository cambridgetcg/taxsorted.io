-- 011_api_billing_and_usage.sql — self-service developer workspaces, Stripe
-- billing state, prepaid integer-pence credit ledger, aggregate usage metering
-- and key-lifecycle audit trail.
--
-- Privacy & isolation invariants:
--   • Consumer passkey accounts (`users`) retain zero email/PII; commercial
--     billing email lives exclusively on `api_workspaces`.
--   • `api_workspace_members` grants passkey management over a developer
--     workspace, while workspace API keys (`api_keys`) remain strictly unable
--     to authenticate against browser HMRC or taxpayer routes.
--   • Usage metering records aggregate counts and integer-pence ledger rows
--     only; zero taxpayer facts or request payloads are ever stored.

alter table api_workspaces
  add column plan text not null default 'sandbox'
    check (plan in ('sandbox', 'payg', 'builder', 'scale', 'enterprise')),
  add column billing_email text,
  add column stripe_customer_id text unique,
  add column stripe_subscription_id text unique,
  add column subscription_status text
    check (subscription_status in ('active', 'past_due', 'canceled', 'incomplete', 'trialing')),
  add column current_period_start timestamptz,
  add column current_period_end timestamptz,
  add column credit_balance_pence bigint not null default 0
    check (credit_balance_pence >= 0),
  add column allow_credit_fallback boolean not null default false,
  add column monthly_spend_cap_pence bigint
    check (monthly_spend_cap_pence is null or monthly_spend_cap_pence >= 0),
  add column updated_at timestamptz not null default now();

create table api_workspace_members (
  workspace_id uuid not null references api_workspaces(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role text not null default 'owner' check (role in ('owner', 'admin', 'member')),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create index api_workspace_members_user_idx on api_workspace_members(user_id);

create table stripe_webhook_events (
  stripe_event_id text primary key,
  event_type text not null,
  workspace_id uuid references api_workspaces(id) on delete set null,
  processed_at timestamptz not null default now()
);

create table api_credit_ledger (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references api_workspaces(id) on delete cascade,
  delta_pence bigint not null,
  balance_after_pence bigint not null check (balance_after_pence >= 0),
  kind text not null check (kind in (
    'stripe_topup', 'api_call_debit', 'refund', 'promo_grant', 'expiry'
  )),
  scope text,
  request_id uuid unique,
  stripe_event_id text references stripe_webhook_events(stripe_event_id),
  created_at timestamptz not null default now()
);

create index api_credit_ledger_workspace_idx
  on api_credit_ledger(workspace_id, created_at desc);

create table api_usage_monthly (
  workspace_id uuid not null references api_workspaces(id) on delete cascade,
  period_ym text not null check (period_ym ~ '^[0-9]{4}-[0-9]{2}$'),
  mode text not null check (mode in ('test', 'live')),
  scope text not null,
  billable_calls integer not null default 0 check (billable_calls >= 0),
  non_billable_calls integer not null default 0 check (non_billable_calls >= 0),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, period_ym, mode, scope)
);

create table api_key_audit_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references api_workspaces(id) on delete cascade,
  key_id uuid references api_keys(id) on delete set null,
  actor_kind text not null check (actor_kind in ('passkey_user', 'operator', 'stripe_webhook')),
  actor_ref text not null,
  event_type text not null check (event_type in (
    'workspace_created', 'key_issued', 'key_rotated', 'key_revoked',
    'plan_changed', 'credits_added', 'spend_cap_updated'
  )),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index api_key_audit_workspace_idx
  on api_key_audit_events(workspace_id, created_at desc);
