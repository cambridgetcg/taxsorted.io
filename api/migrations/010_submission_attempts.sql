-- PG-08: Persist submission approval, intents, attempts, and honest outcomes
-- BEFORE external network work.
--
-- Serializes concurrent VAT submissions before calling HMRC, preserves
-- delivery_unknown and accepted_unrecorded states across restarts so no blind
-- automatic resend follows ambiguity, and keeps an immutable revision chain
-- (revision_number + prior_intent_id) for cumulative ITSA quarterly updates.
--
-- Ordinary transactional SQL only; existing submissions and itsa_receipts tables
-- remain compatible and untouched in shape.

create table hmrc_submission_intents (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references entities(id) on delete cascade,
  rail text not null check (rail in ('vat', 'itsa')),
  hmrc_env text not null check (hmrc_env in ('sandbox', 'production')),
  taxpayer_id text not null,
  -- VAT periodKey (e.g. '24A1') or ITSA quarter period_end (ISO YYYY-MM-DD).
  period_key text not null,
  -- ITSA-only scoping (null for VAT).
  tax_year text,
  business_id text,
  type_of_business text check (
    type_of_business is null or type_of_business in ('self-employment', 'uk-property')
  ),
  quarter_index smallint check (
    quarter_index is null or quarter_index between 1 and 4
  ),
  -- Immutable revision linkage (1 for VAT; 1, 2, 3... linked via prior_intent_id for ITSA).
  revision_number integer not null default 1 check (revision_number >= 1),
  prior_intent_id uuid references hmrc_submission_intents(id),
  -- Exact approved payload snapshot + canonical SHA-256 captured before any network call.
  approved_payload jsonb not null,
  payload_sha256 text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  client_review_revision text,
  status text not null default 'pending_send' check (
    status in (
      'pending_send',
      'sending',
      'accepted',
      'rejected',
      'delivery_unknown',
      'accepted_unrecorded'
    )
  ),
  active_operation_id uuid,
  operation_expires_at timestamptz,
  hmrc_correlation_id text,
  authority_response jsonb,
  failure_code text,
  failure_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((active_operation_id is null) = (operation_expires_at is null)),
  check (status <> 'sending' or active_operation_id is not null),
  check (
    (rail = 'vat' and business_id is null and tax_year is null and type_of_business is null and quarter_index is null)
    or
    (rail = 'itsa' and business_id is not null and tax_year is not null and type_of_business is not null and quarter_index is not null)
  )
);

-- Serialize concurrent VAT submissions and block blind resend after ambiguity
-- or acceptance. Only a proven rejection ('rejected') opens the period for a
-- fresh corrected intent without reconciliation.
create unique index hmrc_vat_one_live_or_resolved_intent
  on hmrc_submission_intents(entity_id, hmrc_env, period_key)
  where rail = 'vat'
    and status in ('pending_send', 'sending', 'accepted', 'delivery_unknown', 'accepted_unrecorded');

-- Serialize concurrent ITSA submissions for the same quarter/business and block
-- blind resend while in flight or ambiguous; accepted/rejected revisions allow
-- a new linked correction revision (revision_number + 1).
create unique index hmrc_itsa_one_inflight_or_ambiguous_intent
  on hmrc_submission_intents(entity_id, hmrc_env, tax_year, period_key, business_id)
  where rail = 'itsa'
    and status in ('pending_send', 'sending', 'delivery_unknown', 'accepted_unrecorded');

create unique index hmrc_itsa_intent_revision_unique
  on hmrc_submission_intents(entity_id, hmrc_env, tax_year, period_key, business_id, revision_number)
  where rail = 'itsa';

create index hmrc_submission_intents_entity_rail_idx
  on hmrc_submission_intents(entity_id, rail, created_at desc);

-- Append-only attempt log referencing each durable intent.
create table hmrc_submission_attempts (
  id uuid primary key default gen_random_uuid(),
  intent_id uuid not null references hmrc_submission_intents(id) on delete cascade,
  attempt_number integer not null check (attempt_number >= 1),
  operation_id uuid not null,
  status text not null default 'sending' check (
    status in ('sending', 'accepted', 'rejected', 'delivery_unknown', 'accepted_unrecorded')
  ),
  request_method text not null check (request_method in ('POST', 'PUT')),
  request_path text not null,
  http_status integer,
  hmrc_correlation_id text,
  outcome_category text check (
    outcome_category is null or outcome_category in (
      'accepted',
      'proven_non_delivery',
      'delivery_unknown',
      'accepted_unrecorded'
    )
  ),
  authority_response jsonb,
  error_code text,
  error_message text,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (intent_id, attempt_number)
);

create index hmrc_submission_attempts_intent_idx
  on hmrc_submission_attempts(intent_id, started_at desc);
