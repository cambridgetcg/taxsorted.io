// The HMRC rail, server side: OAuth, generation-fenced token vault, and
// rate-limited requests. Endpoints and contract come from the engine — one truth.
//
// PG-07 grant lifecycle guarantees:
//   - Every grant carries explicit environment (hmrc_env), taxpayer identifier
//     (VRN for vat, NINO for itsa), monotonic grant_generation, lifecycle_state,
//     and bounded operation lease (operation_id + operation_kind + expires_at).
//   - Token refresh claims a bounded lease and writes back ONLY if generation,
//     operation_id, environment, and active lifecycle_state still match — a late
//     refresh can never revive a disconnected grant or overwrite newer tokens.
//   - Disconnect transitions the row to 'disconnecting' and advances generation
//     BEFORE upstream revocation, records 'revocation_uncertain' durably if
//     HMRC revocation fails, and deletes the local row only if still fenced by
//     its own disconnect operation.

import { randomUUID } from "node:crypto";
import {
  HMRC_CONFIG,
  hmrcModuleFor,
  type HmrcRail,
} from "@taxsorted/engine/uk/hmrc";
import { sql } from "./db.js";
import { config } from "./config.js";
import { encrypt, decrypt } from "./crypto.js";

const base = HMRC_CONFIG[config.hmrc.env].api;
const OPERATION_LEASE_MS = 30_000;

export type GrantLifecycleState =
  | "active"
  | "disconnecting"
  | "disconnected"
  | "revocation_uncertain";

export interface HmrcConnectionRow {
  id: string;
  entity_id: string;
  rail: Rail;
  hmrc_env: "sandbox" | "production";
  taxpayer_id?: string | null;
  access_token_enc: string;
  refresh_token_enc: string;
  expires_at: Date | string;
  scope: string;
  connected_at: Date | string;
  grant_generation?: number | string;
  lifecycle_state?: GrantLifecycleState;
  operation_id?: string | null;
  operation_kind?: "refresh" | "disconnect" | null;
  operation_expires_at?: Date | string | null;
}

export interface TokenSet {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  scope: string;
}

export interface DisconnectResult {
  disconnected: true;
  rail: Rail;
  revocation: "revoked" | "uncertain" | "none";
  grantGeneration: number | null;
}

// HMRC allows 3 requests/second; a small queue keeps us honest under bursts.
let lastSlots: number[] = [];
async function rateLimit() {
  const now = Date.now();
  lastSlots = lastSlots.filter((t) => now - t < 1000);
  if (lastSlots.length >= HMRC_CONFIG.rateLimit.requestsPerSecond) {
    await new Promise((r) => setTimeout(r, 1000 - (now - lastSlots[0])));
    return rateLimit();
  }
  lastSlots.push(Date.now());
}

export function redirectUri(): string {
  return `${config.apiOrigin}/v1/hmrc/callback`;
}

export type Rail = HmrcRail;

/** Additive scope selection: VAT keeps its historical two-scope grant; ITSA
    carries both self-assessment scopes now that the quarterly-update write
    path exists — the cumulative period summary PUTs require
    write:self-assessment (per both OAS operation definitions; reads stay on
    read:self-assessment). NOTE: connections consented before the write scope
    landed keep their old read-only grant — a token refresh does NOT upgrade
    scope, so those entities must disconnect and reconnect (see RUNBOOK). */
export function scopeFor(rail: Rail): string {
  return hmrcModuleFor(rail).scopes.join(" ");
}

export function authorizeUrl(state: string, rail: Rail = "vat"): string {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: config.hmrc.clientId,
    scope: scopeFor(rail),
    redirect_uri: redirectUri(),
    state,
  });
  return `${base}${HMRC_CONFIG.oauth.authorize}?${params}`;
}

function apiBaseFor(env: "sandbox" | "production"): string {
  return HMRC_CONFIG[env].api;
}

async function tokenRequest(
  body: Record<string, string>,
  env: "sandbox" | "production" = config.hmrc.env,
): Promise<TokenSet> {
  const res = await fetch(`${apiBaseFor(env)}${HMRC_CONFIG.oauth.token}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: config.hmrc.clientId,
      client_secret: config.hmrc.clientSecret,
      ...body,
    }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new HmrcError(res.status, `token exchange failed: ${detail.slice(0, 200)}`);
  }
  return (await res.json()) as TokenSet;
}

export function exchangeCode(code: string): Promise<TokenSet> {
  return tokenRequest({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri(),
  });
}

function normalizeGeneration(value: number | string | undefined): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^\d+$/.test(value)) return Number(value);
  return 1;
}

async function recordGrantEvent(event: {
  entityId: string;
  rail: Rail;
  hmrcEnv: "sandbox" | "production";
  taxpayerId?: string | null;
  grantGeneration: number;
  eventType:
    | "connected"
    | "refreshed"
    | "refresh_fenced"
    | "disconnect_started"
    | "disconnected"
    | "revocation_uncertain";
  operationId?: string | null;
  revocationStatus?: "revoked" | "uncertain" | "skipped" | null;
  errorSummary?: string | null;
}): Promise<void> {
  await sql`
    insert into hmrc_grant_events
      (entity_id, rail, hmrc_env, taxpayer_id, grant_generation, event_type,
       operation_id, revocation_status, error_summary)
    values
      (${event.entityId}, ${event.rail}, ${event.hmrcEnv}, ${event.taxpayerId ?? null},
       ${event.grantGeneration}, ${event.eventType}, ${event.operationId ?? null},
       ${event.revocationStatus ?? null}, ${event.errorSummary ?? null})
  `;
}

/** Each rail keeps its own row per entity (unique(entity_id, rail) — see
    migration 003) so connecting one rail never clobbers the other's tokens.
    Every connect/reconnect advances grant_generation and binds the grant to
    the active hmrc_env and taxpayer_id (VRN/NINO), fencing any older in-flight
    refresh or disconnect operation. */
export async function storeConnection(
  entityId: string,
  rail: Rail,
  tokens: TokenSet,
  taxpayerId?: string | null,
) {
  const access = encrypt(tokens.access_token, config.tokenKey);
  const refresh = encrypt(tokens.refresh_token, config.tokenKey);
  const expiresAt = new Date(Date.now() + tokens.expires_in * 1000);
  const rows = await sql`
    insert into hmrc_connections
      (entity_id, rail, hmrc_env, taxpayer_id, access_token_enc, refresh_token_enc,
       expires_at, scope, grant_generation, lifecycle_state,
       operation_id, operation_kind, operation_expires_at, updated_at)
    values
      (${entityId}, ${rail}, ${config.hmrc.env}, ${taxpayerId ?? null},
       ${access}, ${refresh}, ${expiresAt}, ${tokens.scope},
       nextval('hmrc_grant_generation_seq'), 'active',
       null, null, null, now())
    on conflict (entity_id, rail) do update set
      hmrc_env = excluded.hmrc_env,
      taxpayer_id = coalesce(excluded.taxpayer_id, hmrc_connections.taxpayer_id),
      access_token_enc = excluded.access_token_enc,
      refresh_token_enc = excluded.refresh_token_enc,
      expires_at = excluded.expires_at,
      scope = excluded.scope,
      connected_at = now(),
      grant_generation = nextval('hmrc_grant_generation_seq'),
      lifecycle_state = 'active',
      operation_id = null,
      operation_kind = null,
      operation_expires_at = null,
      updated_at = now()
    returning grant_generation, taxpayer_id
  `;
  const stored = (rows?.[0] ?? null) as { grant_generation?: number | string; taxpayer_id?: string | null } | null;
  if (stored && stored.grant_generation !== undefined) {
    await recordGrantEvent({
      entityId,
      rail,
      hmrcEnv: config.hmrc.env,
      taxpayerId: stored.taxpayer_id ?? taxpayerId ?? null,
      grantGeneration: normalizeGeneration(stored.grant_generation),
      eventType: "connected",
    }).catch(() => {});
  }
}

export async function getConnection(entityId: string, rail: Rail): Promise<HmrcConnectionRow | null> {
  const [row] = await sql`
    select * from hmrc_connections where entity_id = ${entityId} and rail = ${rail}
  `;
  if (!row) return null;
  const conn = row as unknown as HmrcConnectionRow;
  if (conn.lifecycle_state && conn.lifecycle_state !== "active") {
    return null;
  }
  return conn;
}

async function revokeTokenBlobsUpstream(
  conn: Pick<HmrcConnectionRow, "hmrc_env" | "access_token_enc" | "refresh_token_enc">,
): Promise<{ ok: boolean; errorSummary: string | null }> {
  const targetEnv = conn.hmrc_env ?? config.hmrc.env;
  const errors: string[] = [];
  for (const [label, blob] of [
    ["access", conn.access_token_enc],
    ["refresh", conn.refresh_token_enc],
  ] as const) {
    try {
      const res = await fetch(`${apiBaseFor(targetEnv)}${HMRC_CONFIG.oauth.revoke}`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          token: decrypt(blob, config.tokenKey),
          client_id: config.hmrc.clientId,
          client_secret: config.hmrc.clientSecret,
        }),
      });
      if (!res.ok) {
        errors.push(`${label}:http_${res.status}`);
      }
    } catch (e) {
      errors.push(`${label}:${e instanceof Error ? e.name : "network_error"}`);
    }
  }
  return errors.length === 0
    ? { ok: true, errorSummary: null }
    : { ok: false, errorSummary: errors.join(", ") };
}

/**
 * Generation-fenced disconnect for one HMRC rail:
 *   1. Atomically transitions the row to 'disconnecting', bumps grant_generation,
 *      and claims a bounded disconnect operation lease BEFORE upstream revocation
 *      so any concurrent refresh cannot revive or overwrite the grant.
 *   2. Revokes access + refresh tokens against the grant's own HMRC environment.
 *   3. Durably records 'disconnected' or 'revocation_uncertain' in hmrc_grant_events.
 *   4. Deletes the local token row ONLY if still at our disconnect generation &
 *      operation_id so a concurrent reconnect is never clobbered.
 */
export async function disconnectConnection(
  entityId: string,
  rail: Rail,
): Promise<DisconnectResult> {
  const operationId = randomUUID();
  const leaseExpiresAt = new Date(Date.now() + OPERATION_LEASE_MS);

  const [fencedRow] = await sql`
    update hmrc_connections
    set lifecycle_state = 'disconnecting',
        grant_generation = nextval('hmrc_grant_generation_seq'),
        operation_id = ${operationId},
        operation_kind = 'disconnect',
        operation_expires_at = ${leaseExpiresAt},
        updated_at = now()
    where entity_id = ${entityId}
      and rail = ${rail}
    returning *
  `;
  if (!fencedRow) {
    return { disconnected: true, rail, revocation: "none", grantGeneration: null };
  }

  const fenced = fencedRow as unknown as HmrcConnectionRow;
  const disconnectGen = normalizeGeneration(fenced.grant_generation);
  const targetEnv = fenced.hmrc_env ?? config.hmrc.env;

  const revocation = await revokeTokenBlobsUpstream(fenced);

  await recordGrantEvent({
    entityId,
    rail,
    hmrcEnv: targetEnv,
    taxpayerId: fenced.taxpayer_id ?? null,
    grantGeneration: disconnectGen,
    eventType: revocation.ok ? "disconnected" : "revocation_uncertain",
    operationId,
    revocationStatus: revocation.ok ? "revoked" : "uncertain",
    errorSummary: revocation.errorSummary,
  }).catch(() => {});

  // Delete ONLY the fenced row; if a newer reconnect already bumped generation,
  // this DELETE matches 0 rows and leaves the new grant intact.
  await sql`
    delete from hmrc_connections
    where entity_id = ${entityId}
      and rail = ${rail}
      and grant_generation = ${disconnectGen}
      and operation_id = ${operationId}
  `;

  return {
    disconnected: true,
    rail,
    revocation: revocation.ok ? "revoked" : "uncertain",
    grantGeneration: disconnectGen,
  };
}

/** Compatibility helper: best-effort revocation at HMRC for one connection
    module. New callers should use disconnectConnection() which fences refresh
    races and deletes locally in one lifecycle transition. */
export async function revokeConnection(entityId: string, rail: Rail) {
  const conn = await getConnection(entityId, rail);
  if (!conn) return;
  await revokeTokenBlobsUpstream(conn);
}

function assertGrantContext(
  conn: HmrcConnectionRow,
  expectedTaxpayerId?: string,
): void {
  if (conn.lifecycle_state && conn.lifecycle_state !== "active") {
    throw new HmrcError(428, "not connected to HMRC");
  }
  if (conn.hmrc_env && conn.hmrc_env !== config.hmrc.env) {
    throw new HmrcError(
      428,
      "HMRC connection environment mismatch — reconnect for the active environment",
    );
  }
  if (expectedTaxpayerId && conn.taxpayer_id && conn.taxpayer_id !== expectedTaxpayerId) {
    throw new HmrcError(
      428,
      "HMRC connection taxpayer identifier mismatch — reconnect for the current VRN or NINO",
    );
  }
}

/** A valid access token for the entity's given rail, verifying environment and
    taxpayer identity and fencing token refresh with generation + bounded
    operation ownership so stale refreshes never revive or clobber a grant. */
async function accessToken(
  entityId: string,
  rail: Rail,
  expectedTaxpayerId?: string,
): Promise<string> {
  const [raw] = await sql`
    select * from hmrc_connections where entity_id = ${entityId} and rail = ${rail}
  `;
  if (!raw) throw new HmrcError(428, "not connected to HMRC");
  const conn = raw as unknown as HmrcConnectionRow;
  assertGrantContext(conn, expectedTaxpayerId);

  if (new Date(conn.expires_at).getTime() - Date.now() > 60_000) {
    return decrypt(conn.access_token_enc, config.tokenKey);
  }

  const startGen = normalizeGeneration(conn.grant_generation);
  const operationId = randomUUID();
  const leaseExpiresAt = new Date(Date.now() + OPERATION_LEASE_MS);

  const [claimedRow] = await sql`
    update hmrc_connections
    set operation_id = ${operationId},
        operation_kind = 'refresh',
        operation_expires_at = ${leaseExpiresAt},
        updated_at = now()
    where entity_id = ${entityId}
      and rail = ${rail}
      and hmrc_env = ${config.hmrc.env}
      and lifecycle_state = 'active'
      and grant_generation = ${startGen}
      and (operation_id is null or operation_expires_at <= now())
    returning *
  `;

  if (!claimedRow) {
    // Another worker either holds an active refresh lease, already finished
    // refreshing, or disconnected/reconnected the grant. Re-read to decide
    // honestly instead of firing a duplicate refresh token exchange.
    const [latestRaw] = await sql`
      select * from hmrc_connections where entity_id = ${entityId} and rail = ${rail}
    `;
    if (!latestRaw) throw new HmrcError(428, "not connected to HMRC");
    const latest = latestRaw as unknown as HmrcConnectionRow;
    assertGrantContext(latest, expectedTaxpayerId);
    if (new Date(latest.expires_at).getTime() - Date.now() > 60_000) {
      return decrypt(latest.access_token_enc, config.tokenKey);
    }
    throw new HmrcError(
      409,
      "HMRC token refresh is already in progress — retry shortly",
    );
  }

  const claimed = claimedRow as unknown as HmrcConnectionRow;
  const claimedGen = normalizeGeneration(claimed.grant_generation);
  assertGrantContext(claimed, expectedTaxpayerId);

  let tokens: TokenSet;
  try {
    tokens = await tokenRequest(
      {
        grant_type: "refresh_token",
        refresh_token: decrypt(claimed.refresh_token_enc, config.tokenKey),
      },
      claimed.hmrc_env ?? config.hmrc.env,
    );
  } catch (e) {
    // Release ONLY our own operation lease so the next caller can recover cleanly.
    await sql`
      update hmrc_connections
      set operation_id = null,
          operation_kind = null,
          operation_expires_at = null,
          updated_at = now()
      where entity_id = ${entityId}
        and rail = ${rail}
        and grant_generation = ${claimedGen}
        and operation_id = ${operationId}
    `.catch(() => {});
    throw e;
  }

  const access = encrypt(tokens.access_token, config.tokenKey);
  const refresh = encrypt(tokens.refresh_token, config.tokenKey);
  const expiresAt = new Date(Date.now() + tokens.expires_in * 1000);

  // Generation-fenced write-back: NEVER upsert, NEVER revive a deleted/disconnecting
  // grant, and NEVER overwrite credentials written by a newer reconnect.
  const [updated] = await sql`
    update hmrc_connections
    set access_token_enc = ${access},
        refresh_token_enc = ${refresh},
        expires_at = ${expiresAt},
        scope = ${tokens.scope},
        grant_generation = nextval('hmrc_grant_generation_seq'),
        operation_id = null,
        operation_kind = null,
        operation_expires_at = null,
        updated_at = now()
    where entity_id = ${entityId}
      and rail = ${rail}
      and hmrc_env = ${config.hmrc.env}
      and lifecycle_state = 'active'
      and grant_generation = ${claimedGen}
      and operation_id = ${operationId}
    returning grant_generation
  `;

  if (!updated) {
    await recordGrantEvent({
      entityId,
      rail,
      hmrcEnv: config.hmrc.env,
      taxpayerId: claimed.taxpayer_id ?? expectedTaxpayerId ?? null,
      grantGeneration: claimedGen,
      eventType: "refresh_fenced",
      operationId,
      errorSummary: "grant_changed_or_disconnected_during_refresh",
    }).catch(() => {});
    throw new HmrcError(
      428,
      "HMRC connection changed or disconnected during token refresh — reconnect if needed",
    );
  }

  await recordGrantEvent({
    entityId,
    rail,
    hmrcEnv: config.hmrc.env,
    taxpayerId: claimed.taxpayer_id ?? expectedTaxpayerId ?? null,
    grantGeneration: normalizeGeneration((updated as { grant_generation?: number | string }).grant_generation),
    eventType: "refreshed",
    operationId,
  }).catch(() => {});

  return tokens.access_token;
}

/** Sandbox only: mint a pretend VAT-registered organisation to file as.
    Uses the app's own credentials — no human ever handles a secret. */
export async function createTestOrganisation(): Promise<{
  userId: string;
  password: string;
  vrn: string;
  name: string | null;
}> {
  const tokenRes = await fetch(`${base}${HMRC_CONFIG.oauth.token}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: config.hmrc.clientId,
      client_secret: config.hmrc.clientSecret,
    }),
  });
  if (!tokenRes.ok) {
    const detail = await tokenRes.text().catch(() => "");
    throw new HmrcError(tokenRes.status, `app token failed: ${detail.slice(0, 200)}`);
  }
  const { access_token } = (await tokenRes.json()) as { access_token: string };

  await rateLimit();
  const res = await fetch(`${base}${HMRC_CONFIG.testSupport.createTestOrganisation}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${access_token}`,
      "Content-Type": "application/json",
      Accept: "application/vnd.hmrc.1.0+json",
    },
    body: JSON.stringify({ serviceNames: ["mtd-vat"] }),
  });
  const body = (await res.json().catch(() => undefined)) as
    | {
        userId?: string;
        password?: string;
        vrn?: string;
        vatRegistrationNumber?: string;
        organisationDetails?: { name?: string };
        userFullName?: string;
        message?: string;
      }
    | undefined;
  const vrn = body?.vatRegistrationNumber ?? body?.vrn;
  if (!res.ok || !body?.userId || !body.password || !vrn) {
    // Sandbox door: name the keys we got (never the values) so a shape
    // mismatch diagnoses itself.
    const shape = body ? `got fields: ${Object.keys(body).join(", ")}` : "unparseable body";
    throw new HmrcError(res.status, body?.message || `HMRC ${res.status} — ${shape}`, body);
  }
  return {
    userId: body.userId,
    password: body.password,
    vrn,
    name: body.organisationDetails?.name ?? body.userFullName ?? null,
  };
}

/** Sandbox only: mint a pretend ITSA individual (a National Insurance number,
    not a VRN — ITSA identifies people). Same app-credentials pattern as
    createTestOrganisation — no human ever handles a secret. */
export async function createTestIndividual(): Promise<{
  userId: string;
  password: string;
  nino: string;
  name: string | null;
}> {
  const tokenRes = await fetch(`${base}${HMRC_CONFIG.oauth.token}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: config.hmrc.clientId,
      client_secret: config.hmrc.clientSecret,
    }),
  });
  if (!tokenRes.ok) {
    const detail = await tokenRes.text().catch(() => "");
    throw new HmrcError(tokenRes.status, `app token failed: ${detail.slice(0, 200)}`);
  }
  const { access_token } = (await tokenRes.json()) as { access_token: string };

  await rateLimit();
  const res = await fetch(`${base}/create-test-user/individuals`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${access_token}`,
      "Content-Type": "application/json",
      Accept: "application/vnd.hmrc.1.0+json",
    },
    body: JSON.stringify({ serviceNames: ["mtd-income-tax"] }),
  });
  const body = (await res.json().catch(() => undefined)) as
    | {
        userId?: string;
        password?: string;
        nino?: string;
        userFullName?: string;
        message?: string;
      }
    | undefined;
  if (!res.ok || !body?.userId || !body.password || !body.nino) {
    const shape = body ? `got fields: ${Object.keys(body).join(", ")}` : "unparseable body";
    throw new HmrcError(res.status, body?.message || `HMRC ${res.status} — ${shape}`, body);
  }
  return {
    userId: body.userId,
    password: body.password,
    nino: body.nino,
    name: body.userFullName ?? null,
  };
}

export class HmrcError extends Error {
  constructor(
    public status: number,
    message: string,
    public body?: unknown,
    public correlationId?: string,
  ) {
    super(message);
  }
}

export interface HmrcCall {
  entityId: string;
  /** Which rail's connection to spend a token from. Defaults to "vat" —
      every VAT caller predates rails and stays byte-identical; ITSA callers
      pass "itsa" explicitly. */
  rail?: Rail;
  /** Expected taxpayer identifier (VRN for VAT, NINO for ITSA). When set,
      spending a token bound to a different taxpayer identifier fails closed. */
  taxpayerId?: string;
  path: string;
  method?: "GET" | "POST" | "PUT";
  body?: unknown;
  fraud: Record<string, string>;
  testScenario?: string;
  /** Per-endpoint Accept version (e.g. Obligations v3.0, ITSA status v2.0).
      Defaults to the VAT API's v1.0 — additive, VAT callers untouched. */
  accept?: string;
}

export async function hmrcRequest<T>(call: HmrcCall): Promise<T> {
  await rateLimit();
  const token = await accessToken(call.entityId, call.rail ?? "vat", call.taxpayerId);
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: call.accept ?? "application/vnd.hmrc.1.0+json",
    ...call.fraud,
  };
  if (call.body) headers["Content-Type"] = "application/json";
  if (config.hmrc.env === "sandbox" && call.testScenario) {
    headers["Gov-Test-Scenario"] = call.testScenario;
  }
  const res = await fetch(`${base}${call.path}`, {
    method: call.method || "GET",
    headers,
    body: call.body ? JSON.stringify(call.body) : undefined,
  });
  const correlationId = res.headers.get("x-correlationid") || undefined;
  if (!res.ok) {
    const body = await res.json().catch(() => undefined);
    throw new HmrcError(
      res.status,
      (body as { message?: string })?.message || `HMRC ${res.status}`,
      body,
      correlationId,
    );
  }
  // The MTD ITSA cumulative-update PUTs answer 204 No Content — there is no
  // receipt body the way VAT's return submission has one, so the
  // correlation id (the only trace of the call HMRC gives back) has to be
  // surfaced some other way. Same `_correlationId`-on-the-object convention
  // as the JSON-body case below, just on an otherwise-empty object.
  if (res.status === 204) return (correlationId ? { _correlationId: correlationId } : {}) as T;
  const data = (await res.json()) as T;
  if (data && typeof data === "object" && correlationId) {
    (data as Record<string, unknown>)._correlationId = correlationId;
  }
  return data;
}
