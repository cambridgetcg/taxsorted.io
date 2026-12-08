-- PG-07: Fence the HMRC grant lifecycle.
-- Adds monotonic grant generation, explicit lifecycle state, taxpayer identifier
-- binding (VRN for VAT, NINO for ITSA), bounded operation ownership for refresh
-- and disconnect, and an append-only grant lifecycle event ledger so uncertain
-- upstream revocations and fenced refreshes are durably observable.
--
-- Ordinary transactional SQL only: additive columns carry safe defaults so
-- existing rows and synthetic recovery inserts continue to succeed.

create sequence if not exists hmrc_grant_generation_seq start with 2;

alter table hmrc_connections
  add column if not exists taxpayer_id text,
  add column if not exists grant_generation bigint not null default nextval('hmrc_grant_generation_seq') check (grant_generation >= 1),
  add column if not exists lifecycle_state text not null default 'active' check (
    lifecycle_state in ('active', 'disconnecting', 'disconnected', 'revocation_uncertain')
  ),
  add column if not exists operation_id uuid,
  add column if not exists operation_kind text check (
    operation_kind is null or operation_kind in ('refresh', 'disconnect')
  ),
  add column if not exists operation_expires_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

alter table hmrc_connections
  add constraint hmrc_connections_operation_triplet_check check (
    (operation_id is null) = (operation_kind is null)
    and (operation_id is null) = (operation_expires_at is null)
  ),
  add constraint hmrc_connections_disconnecting_op_check check (
    lifecycle_state <> 'disconnecting'
    or (operation_kind = 'disconnect' and operation_id is not null)
  );

-- Backfill taxpayer_id from the owning entity's rail identifier where absent.
update hmrc_connections hc
set taxpayer_id = case
  when hc.rail = 'vat' then e.vrn
  when hc.rail = 'itsa' then e.nino
end
from entities e
where e.id = hc.entity_id
  and hc.taxpayer_id is null;

-- Append-only lifecycle & revocation audit ledger (never stores token bytes).
create table hmrc_grant_events (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references entities(id) on delete cascade,
  rail text not null check (rail in ('vat', 'itsa')),
  hmrc_env text not null check (hmrc_env in ('sandbox', 'production')),
  taxpayer_id text,
  grant_generation bigint not null check (grant_generation >= 1),
  event_type text not null check (
    event_type in (
      'connected',
      'refreshed',
      'refresh_fenced',
      'disconnect_started',
      'disconnected',
      'revocation_uncertain'
    )
  ),
  operation_id uuid,
  revocation_status text check (
    revocation_status is null or revocation_status in ('revoked', 'uncertain', 'skipped')
  ),
  error_summary text,
  occurred_at timestamptz not null default now()
);

create index hmrc_grant_events_entity_rail_idx
  on hmrc_grant_events(entity_id, rail, occurred_at desc);
