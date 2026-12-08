// The typed client for the taxsorted api — the same surface an agent would call.

import { isLocalApp } from "./local-runtime";
import {
  collectFraudPreventionHeaders,
  headersToRecord,
  type HmrcModuleDefinition,
  type HmrcRail,
} from "@taxsorted/engine/uk/hmrc";
import type { VATObligationsResponse, VATReturnData } from "@taxsorted/engine/uk/vat";
import type { SourceType } from "@taxsorted/engine/uk/itsa";
import type {
  DatasetCheckpoint as AccountingDatasetCheckpoint,
  PageAcknowledgement as AccountingPageAcknowledgement,
  PageManifest as AccountingPageManifest,
  SyncRun as AccountingSyncRun,
  SyncRunKind,
} from "@taxsorted/engine/accounting-sync";
import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
  AuthenticationResponseJSON,
} from "@simplewebauthn/browser";

export function apiBase(): string {
  assertOnlineRuntime();
  if (process.env.NEXT_PUBLIC_API_URL) return process.env.NEXT_PUBLIC_API_URL;
  if (typeof window !== "undefined" && window.location.hostname === "localhost") {
    return "http://localhost:8787";
  }
  return "https://api.taxsorted.io";
}

export interface ApiEntity {
  id: string;
  name: string;
  kind: "person" | "business" | "charity" | "trust";
  vrn: string | null;
  /** National Insurance number — ITSA identifies a taxpayer by NINO, not VRN. */
  nino?: string | null;
  created_at: string;
  /** Legacy compatibility field: true when any HMRC rail is connected.
      User interfaces must use `connections` for rail-specific state. */
  connected: boolean;
  /** Per-rail connection state — a VAT-only connection must never read as
      "connected" on the ITSA panel, and vice versa. */
  connections: { vat: boolean; itsa: boolean };
  hmrc_env?: string | null;
}

/** Which HMRC scope a connection asks for — additive to the VAT-only surface. */
export type Rail = HmrcRail;

/** SA Individual Details v2.0, passed through — HMRC's own status vocabulary. */
export interface ItsaStatusResponse {
  taxYear: string;
  status: string | null;
  source: "hmrc-sandbox";
}

export interface ItsaObligation {
  periodStart: string;
  periodEnd: string;
  dueDate: string;
  status: "open" | "fulfilled";
}

export interface ItsaObligationsResponse {
  obligations: ItsaObligation[];
  source: "hmrc-sandbox";
}

/** Business Details API v2.0's list-businesses, mapped by the api. */
export interface ItsaBusiness {
  businessId: string;
  typeOfBusiness: SourceType;
  tradingName?: string;
}

/** The immutable (but resubmittable) record of one cumulative quarterly
    update PUT to HMRC's sandbox — `supersededCount` counts resubmissions of
    the SAME quarter (the MTD correction model), never a new row per send. */
export interface ItsaReceipt {
  id: string;
  taxYear: string;
  quarterIndex: 1 | 2 | 3 | 4;
  periodEnd: string;
  businessId: string;
  typeOfBusiness: SourceType;
  submittedAt: string;
  supersededCount: number;
  hmrcCorrelationId?: string | null;
}

/** `totals` is PENCE, keyed by the same wire category names cumulativeUpdate
    returns — the api converts to HMRC's decimal pounds exactly once, at the
    boundary; this client never does that conversion itself. */
export interface ItsaQuarterlyUpdateInput {
  taxYear: string;
  businessId: string;
  typeOfBusiness: SourceType;
  quarterIndex: 1 | 2 | 3 | 4;
  election: "standard" | "calendar";
  totals: Record<string, number>;
}

/** Individual Calculations v8.0, mapped down to the two figures M2 shows.
    Both money fields are HMRC's own DECIMAL POUNDS — never pence, never
    divide by 100 (see lib/format.ts's gbpFromPounds). A 404 while HMRC is
    still computing is surfaced by the api as `status: 'computing'`, not an
    error — the same honest distinction the api route itself makes. */
export type ItsaCalculation =
  | { status: "computing"; source: "hmrc-sandbox" }
  | {
      status: "complete";
      incomeTaxAndNicsDuePounds: number | null;
      taxableIncomePounds: number | null;
      source: "hmrc-sandbox";
    };

export interface ApiSubmission {
  id: string;
  period_key: string;
  hmrc_env: string;
  receipt: {
    processingDate?: string;
    formBundleNumber?: string;
    paymentIndicator?: string;
    chargeRefNumber?: string;
  };
  submitted_at: string;
}

export interface RailStatus {
  configured: boolean;
  env: "sandbox" | "production";
  modules: readonly HmrcModuleDefinition[];
}

// ---- Developer Console (/v1/developer/*) ---------------------------------

export type DeveloperPlanId = "sandbox" | "payg" | "builder" | "scale" | "enterprise";

export type DeveloperComputeScope =
  | "sdlt:calculate"
  | "tax-expert:assess"
  | "personal-tax:assess"
  | "vat:validate";

export interface DeveloperPlanSummary {
  id: DeveloperPlanId;
  label: string;
  monthlyPricePence: number | null;
  annualPricePence: number | null;
  monthlyLiveIncluded: number;
  monthlyTestIncluded: number;
  rateLimitPerMinute: number;
  fallbackPerCallPence: number | null;
  summary: string;
}

export interface DeveloperScopePricing {
  scope: DeveloperComputeScope;
  unitPricePence: number;
  tier: "standard" | "deep-assessment";
  description: string;
}

export interface DeveloperCreditPack {
  id: "credits_1000" | "credits_2500" | "credits_10000";
  amountPence: number;
  label: string;
}

export interface DeveloperKeySummary {
  id: string;
  name: string;
  mode: "test" | "live";
  prefix: string;
  scopes: string[];
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface DeveloperIssuedKey {
  id: string;
  name: string;
  mode: "test" | "live";
  prefix: string;
  scopes: string[];
  expiresAt: string;
  plaintextKey: string;
}

export interface DeveloperAuditEvent {
  id: string;
  keyId: string | null;
  actorKind: string;
  eventType: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface DeveloperWorkspace {
  id: string;
  name: string;
  role: string;
  status: string;
  plan: DeveloperPlanId;
  planLabel: string;
  billingEmail: string | null;
  hasBillingCustomer: boolean;
  subscriptionStatus: string | null;
  currentPeriodEnd: string | null;
  creditBalancePence: number;
  allowCreditFallback: boolean;
  monthlySpendCapPence: number | null;
  createdAt: string;
  usage: {
    periodYm: string;
    resetsAt: string;
    liveBillableCalls: number;
    liveMonthlyLimit: number;
    testBillableCalls: number;
    testMonthlyLimit: number;
    rateLimitPerMinute: number;
    byScope: Array<{
      mode: "test" | "live";
      scope: string;
      billableCalls: number;
      nonBillableCalls: number;
    }>;
  };
  keys: DeveloperKeySummary[];
  recentAuditEvents: DeveloperAuditEvent[];
}

export interface DeveloperWorkspacesResponse {
  selfServiceKeysEnabled: boolean;
  stripeBillingEnabled: boolean;
  plans: DeveloperPlanSummary[];
  scopePricing: DeveloperScopePricing[];
  creditPacks: DeveloperCreditPack[];
  workspaces: DeveloperWorkspace[];
}

export interface CreateDeveloperWorkspaceResponse {
  workspace: {
    id: string;
    name: string;
    plan: "sandbox";
    billingEmail: string | null;
    createdAt: string;
  };
  issuedKeys: DeveloperIssuedKey[];
  notice: string;
}

export interface IssueDeveloperKeyResponse {
  key: DeveloperIssuedKey;
  notice: string;
}

export interface RotateDeveloperKeyResponse {
  key: DeveloperIssuedKey;
  replacesKeyId: string;
  notice: string;
}

export interface DeveloperBillingSettingsResponse {
  workspaceId: string;
  billingEmail: string | null;
  allowCreditFallback: boolean;
  monthlySpendCapPence: number | null;
}

// ---- Accounting-source bridge -------------------------------------------
// These are the API's provider-neutral control-plane shapes. Raw accounting
// records are returned only by pullAccountingSyncPage and are committed to the
// browser's local books before their manifest may be acknowledged.

export type AccountingProviderId =
  | "synthetic"
  | "xero"
  | "quickbooks"
  | "freeagent"
  | "sage-accounting-uk";
export type AccountingEnvironment = "sandbox" | "production";

export interface AccountingAuthorisation {
  id: string;
  provider: AccountingProviderId;
  environment: AccountingEnvironment;
  status: "active" | "reauthorisation-required" | "revoked" | "failed";
  grantedScopes: string[];
  createdAt: string;
  updatedAt: string;
  synthetic: boolean;
}

export interface AccountingOrganisation {
  id: string;
  name: string;
  countryCode: string;
  baseCurrency: string;
  datasets: string[];
  synthetic: boolean;
}

export interface AccountingSourceConnection {
  id: string;
  authorisationId: string;
  entityId: string;
  provider: AccountingProviderId;
  environment: AccountingEnvironment;
  organisation: Pick<
    AccountingOrganisation,
    "id" | "name" | "countryCode" | "baseCurrency"
  >;
  status: "active" | "paused" | "disconnected";
  /** Database bigint encoded as decimal text. */
  dirtyGeneration: string;
  createdAt: string;
}

export interface AccountingReplica {
  id: string;
  sourceConnectionId: string;
  /** Stable ID of the IndexedDB installation that owns this API replica. */
  localReplicaId: string;
  status: "active" | "retired";
  createdAt: string;
}

export interface AccountingSyncCompletion {
  run: AccountingSyncRun;
  checkpoint: AccountingDatasetCheckpoint;
  needsAnotherSync: boolean;
}

// ---- Account doors (M2) — plan's "## Endpoints", shapes verbatim ---------
// Ceremony option/response JSON (ArrayBuffers already base64url-encoded) come
// from @simplewebauthn/browser's own types, imported above — never
// redeclared here, so a library bump can't silently drift out of sync.

export interface AccountPasskey {
  id: string;
  nickname: string | null;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface AccountSummary {
  id: string;
  name: string;
  createdAt?: string;
}

/** GET /v1/account — anonymous OK. `mfa` is false on a recovery session (an
    account is visible, just not MFA-asserted); `claimableEntities` counts
    only this browser's still-anonymous entities. */
export type GetAccountResponse =
  | { signedIn: false }
  | {
      signedIn: true;
      account: AccountSummary;
      mfa: boolean;
      passkeys: AccountPasskey[];
      recoveryCodesLeft: number;
      claimableEntities: number;
    };

/** POST /passkey/register/finish's three moods, keyed off which fields ride
    along — new-account carries `adoptedEntities` + `recoveryCodes`;
    add-passkey/recovery-upgrade carry `passkey` (recovery-upgrade adds
    `mfa:true`, since the ceremony itself is a fresh UV assertion). */
export type RegisterFinishResponse =
  | { signedIn: true; account: AccountSummary; adoptedEntities: number; recoveryCodes: string[] }
  | { signedIn: true; passkey: { id: string; nickname: string | null } }
  | { signedIn: true; passkey: { id: string; nickname: string | null }; mfa: true };

/** POST /login/finish — never adopts; anonymous entities merely follow the
    rotated session, still claimable via the explicit adopt door. */
export interface LoginFinishResponse {
  signedIn: true;
  account: AccountSummary;
  claimableEntities: number;
}

export interface AdoptResponse {
  adopted: number;
}

/** POST /recover — success always lands a RESTRICTED session: `mfa:false`,
    `addPasskeyNow:true` is the UI's cue to walk straight into a register
    ceremony (the only way back to a full session from here). */
export interface RecoverResponse {
  signedIn: true;
  mfa: false;
  addPasskeyNow: true;
  recoveryCodesLeft: number;
}

export interface LogoutResponse {
  signedOut: "this-browser" | "everywhere";
}

export interface DeletePasskeyResponse {
  ok: true;
  sessionsSignedOut: number;
}

export interface RegenerateCodesResponse {
  recoveryCodes: string[];
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public detail?: unknown
  ) {
    super(message);
  }
}

function assertOnlineRuntime(): void {
  if (isLocalApp()) {
    throw new ApiError(
      0,
      "local_app_offline",
      "This connection needs an online service and is unavailable in the local app. Your local records are still available. See Local app → Your data for details."
    );
  }
}

/**
 * Thrown instead of the plain ApiError when the api answers 401 `signed_out`
 * — a door that needs a signed-in session was reached (the api IS reachable)
 * but this session isn't signed in. `instanceof SignedOutError` lets a
 * caller tell "not signed in" apart from every other reachable-but-refused
 * answer (still `instanceof ApiError`, so existing generic checks are
 * untouched) and from a raw network/api-unreachable failure (fetch itself
 * throws below and is never wrapped into an ApiError at all). Deliberately
 * NOT wired to any global redirect here — anonymous tools (VAT/ITSA panels,
 * sandbox connect) call doors that never require a session, and must keep
 * working exactly as before; each caller that touches a signed-in-only door
 * decides what "not signed in" means for it.
 */
export class SignedOutError extends ApiError {
  constructor(message: string, detail?: unknown) {
    super(401, "signed_out", message, detail);
  }
}

async function call<T>(path: string, init?: RequestInit & { fraud?: boolean }): Promise<T> {
  // Stop before collecting browser metadata or constructing a remote request.
  assertOnlineRuntime();
  const headers: Record<string, string> = {
    ...(init?.body ? { "Content-Type": "application/json" } : {}),
    ...(init?.headers as Record<string, string>),
  };
  // The browser tells the api what only it can see; the api asserts the
  // rest. Exact set the WEB_APP_VIA_SERVER spec names as browser-observable
  // (regs/research/fraud-headers.md §1) — mirrors api/src/fraud.ts's
  // CLIENT_ALLOWLIST byte-for-byte. Gov-Client-Browser-Plugins and
  // Gov-Client-Browser-Do-Not-Track are never collected upstream (dropped
  // from the required list, research lines 76-82), so an explicit allowlist
  // here — rather than a "Gov-Client-Browser*" prefix match — is the belt to
  // that suspenders: a future browser-collected field can't silently start
  // piggybacking to the api without a deliberate change on both sides.
  const CLIENT_PIGGYBACK_KEYS = [
    "Gov-Client-Timezone",
    "Gov-Client-Screens",
    "Gov-Client-Window-Size",
    "Gov-Client-Browser-JS-User-Agent",
  ] as const;
  if (init?.fraud) {
    const collected = headersToRecord(collectFraudPreventionHeaders());
    for (const k of CLIENT_PIGGYBACK_KEYS) {
      if (collected[k]) headers[k] = collected[k];
    }
  }
  const res = await fetch(`${apiBase()}${path}`, {
    ...init,
    headers,
    credentials: "include",
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const b = body as {
      error?: string;
      message?: string;
      detail?: unknown;
      deliveryOutcome?: unknown;
      intentId?: unknown;
      attemptId?: unknown;
      hmrcCorrelationId?: unknown;
      revisionNumber?: unknown;
      issues?: unknown;
    };
    const message = b.message || `Request failed (${res.status})`;
    const structured: Record<string, unknown> = {};
    for (const key of [
      "deliveryOutcome",
      "intentId",
      "attemptId",
      "hmrcCorrelationId",
      "revisionNumber",
      "issues",
    ] as const) {
      if (b[key] !== undefined) structured[key] = b[key];
    }
    let detail: unknown = b.detail;
    if (Object.keys(structured).length > 0) {
      if (b.detail && typeof b.detail === "object" && !Array.isArray(b.detail)) {
        detail = { ...(b.detail as Record<string, unknown>), ...structured };
      } else if (b.detail !== undefined && b.detail !== null) {
        detail = { rawDetail: b.detail, ...structured };
      } else {
        detail = structured;
      }
    }
    if (b.error === "signed_out") {
      throw new SignedOutError(message, detail);
    }
    throw new ApiError(res.status, b.error || `http_${res.status}`, message, detail);
  }
  return body as T;
}

export const api = {
  health: () =>
    call<{ ok: boolean; hmrc: Pick<RailStatus, "configured" | "env"> }>("/v1/health"),
  railStatus: () => call<RailStatus>("/v1/hmrc/status"),

  listEntities: () => call<{ entities: ApiEntity[] }>("/v1/entities"),
  getEntity: (id: string) => call<{ entity: ApiEntity }>(`/v1/entities/${id}`),
  createEntity: (input: { name: string; kind: ApiEntity["kind"]; vrn?: string; nino?: string }) =>
    call<{ entity: ApiEntity }>("/v1/entities", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  /** The only live accounting provider: deterministic, made-up and sandboxed. */
  startSyntheticAccountingAuthorisation: () =>
    call<{ authorisation: AccountingAuthorisation }>(
      "/v1/accounting/authorisations/synthetic/start",
      { method: "POST", body: JSON.stringify({}) }
    ),

  listAccountingOrganisations: (authorisationId: string) =>
    call<{
      authorisation: AccountingAuthorisation;
      organisations: AccountingOrganisation[];
      persisted: false;
    }>(
      `/v1/accounting/authorisations/${encodeURIComponent(authorisationId)}/organisations`
    ),

  createAccountingSourceConnection: (input: {
    authorisationId: string;
    entityId: string;
    organisationId: string;
  }) =>
    call<{ sourceConnection: AccountingSourceConnection }>("/v1/accounting/source-connections", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  accountingSourceStatus: (sourceConnectionId: string, localReplicaId: string) =>
    call<{
      sourceConnection: AccountingSourceConnection;
      replicas: AccountingReplica[];
      checkpoints: AccountingDatasetCheckpoint[];
    }>(
      `/v1/accounting/source-connections/${encodeURIComponent(sourceConnectionId)}/status?localReplicaId=${encodeURIComponent(localReplicaId)}`
    ),

  createAccountingReplica: (sourceConnectionId: string, input: { localReplicaId: string }) =>
    call<{ replica: AccountingReplica }>(
      `/v1/accounting/source-connections/${encodeURIComponent(sourceConnectionId)}/replicas`,
      { method: "POST", body: JSON.stringify(input) }
    ),

  startAccountingSyncRun: (
    sourceConnectionId: string,
    input: {
      replicaId: string;
      localReplicaId: string;
      expectedCompletedRunId: string | null;
      dataset: "bank-transactions";
      kind: SyncRunKind;
    }
  ) =>
    call<{ run: AccountingSyncRun }>(
      `/v1/accounting/source-connections/${encodeURIComponent(sourceConnectionId)}/sync-runs`,
      { method: "POST", body: JSON.stringify(input) }
    ),

  renewAccountingSyncLease: (runId: string, fence: string, localReplicaId: string) =>
    call<{ run: AccountingSyncRun }>(
      `/v1/accounting/sync-runs/${encodeURIComponent(runId)}/lease`,
      { method: "POST", body: JSON.stringify({ fence, localReplicaId }) }
    ),

  pullAccountingSyncPage: (
    runId: string,
    dataset: "bank-transactions",
    fence: string,
    localReplicaId: string
  ) =>
    call<{ manifest: AccountingPageManifest; records: unknown[] }>(
      `/v1/accounting/sync-runs/${encodeURIComponent(runId)}/pages/${encodeURIComponent(dataset)}`,
      { method: "POST", body: JSON.stringify({ fence, localReplicaId }) }
    ),

  acknowledgeAccountingSyncPage: (
    runId: string,
    input: AccountingPageAcknowledgement & { localReplicaId: string }
  ) =>
    call<{
      acknowledgement: AccountingPageAcknowledgement;
      changed: boolean;
      nextSequence: number;
    }>(`/v1/accounting/sync-runs/${encodeURIComponent(runId)}/acknowledgements`, {
      method: "POST",
      body: JSON.stringify(input),
    }),

  completeAccountingSyncRun: (runId: string, fence: string, localReplicaId: string) =>
    call<AccountingSyncCompletion>(
      `/v1/accounting/sync-runs/${encodeURIComponent(runId)}/complete`,
      { method: "POST", body: JSON.stringify({ fence, localReplicaId }) }
    ),

  cancelAccountingSyncRun: (runId: string, fence: string, localReplicaId: string) =>
    call<{ run: AccountingSyncRun; changed: boolean }>(
      `/v1/accounting/sync-runs/${encodeURIComponent(runId)}/cancel`,
      { method: "POST", body: JSON.stringify({ fence, localReplicaId }) }
    ),

  setVrn: (id: string, vrn: string) =>
    call<{ entity: ApiEntity }>(`/v1/entities/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ vrn }),
    }),

  /** Mirrors setVrn — ITSA's precondition for connecting is a NINO, not a VRN. */
  setNino: (id: string, nino: string) =>
    call<{ entity: ApiEntity }>(`/v1/entities/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ nino }),
    }),

  disconnect: (id: string, rail: Rail) =>
    call<{ disconnected: true; rail: Rail; revocation?: "uncertain" }>(
      `/v1/hmrc/connection/${id}?rail=${encodeURIComponent(rail)}`,
      { method: "DELETE" }
    ),

  obligations: (id: string, params?: { from?: string; to?: string; status?: string }) => {
    const qs = new URLSearchParams(
      Object.entries(params ?? {}).filter(([, v]) => v) as [string, string][]
    ).toString();
    return call<VATObligationsResponse>(
      `/v1/entities/${id}/obligations${qs ? `?${qs}` : ""}`,
      { fraud: true }
    );
  },

  submissions: (id: string) => call<{ submissions: ApiSubmission[] }>(`/v1/entities/${id}/submissions`),

  /** SA Individual Details v2.0 — sandbox-only rail. */
  itsaStatus: (id: string, taxYear: string) =>
    call<ItsaStatusResponse>(`/v1/itsa/${id}/status?taxYear=${encodeURIComponent(taxYear)}`, {
      fraud: true,
    }),

  /** Obligations v3.0 income-and-expenditure — sandbox-only rail. */
  itsaObligations: (id: string) =>
    call<ItsaObligationsResponse>(`/v1/itsa/${id}/obligations`, { fraud: true }),

  /** Business Details API v2.0 list-businesses — which self-employment/
      property businesses this NINO can submit quarterly updates for. */
  businesses: (id: string) =>
    call<{ businesses: ItsaBusiness[] }>(`/v1/itsa/${id}/businesses`, { fraud: true }),

  /** The write path: category totals (pence) -> HMRC's cumulative period
      summary PUT -> an immutable-but-resubmittable receipt. */
  submitQuarterlyUpdate: (id: string, input: ItsaQuarterlyUpdateInput) =>
    call<{ receipt: ItsaReceipt }>(`/v1/itsa/${id}/quarterly-update`, {
      method: "POST",
      body: JSON.stringify(input),
      fraud: true,
    }),

  /** Newest first — the receipt list survives a reload (server-side). */
  receipts: (id: string) =>
    call<{ receipts: ItsaReceipt[] }>(`/v1/itsa/${id}/receipts`, { fraud: true }),

  /** Individual Calculations v8.0 trigger — always the in-year type (never a
      final declaration). Returns HMRC's calculationId for getCalc to poll. */
  triggerCalc: (id: string, taxYear: string) =>
    call<{ calculationId: string | null }>(`/v1/itsa/${id}/calculation`, {
      method: "POST",
      body: JSON.stringify({ taxYear }),
      fraud: true,
    }),

  /** Individual Calculations v8.0 retrieve. May answer `{status:'computing'}`
      while HMRC works it out — callers poll, they never treat that as an
      error. */
  getCalc: (id: string, calculationId: string, taxYear: string) =>
    call<ItsaCalculation>(
      `/v1/itsa/${id}/calculation/${calculationId}?taxYear=${encodeURIComponent(taxYear)}`,
      { fraud: true }
    ),

  fileReturn: (id: string, data: VATReturnData) =>
    call<{ filed: true; submission: ApiSubmission }>(`/v1/entities/${id}/returns`, {
      method: "POST",
      body: JSON.stringify(data),
      fraud: true,
    }),

  /**
   * Full-page redirect into the HMRC OAuth dance. Defaults to the VAT rail
   * so every existing caller is byte-identical; pass "itsa" to request
   * the registry's read and write Self Assessment scopes.
   */
  connectUrl: (id: string, rail: Rail = "vat") =>
    rail === "itsa"
      ? `${apiBase()}/v1/hmrc/start/${id}?rail=itsa`
      : `${apiBase()}/v1/hmrc/start/${id}`,

  // ---- Account doors (M2) — the ten doors under /v1/account, in the plan's
  // numbered order. ----

  /** Anonymous OK — the one door that answers strangers instead of turning
      them away. */
  getAccount: () => call<GetAccountResponse>("/v1/account"),

  registerStart: (input?: { name?: string }) =>
    call<PublicKeyCredentialCreationOptionsJSON>("/v1/account/passkey/register/start", {
      method: "POST",
      body: JSON.stringify(input ?? {}),
    }),

  registerFinish: (input: { response: RegistrationResponseJSON; nickname?: string }) =>
    call<RegisterFinishResponse>("/v1/account/passkey/register/finish", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  /** Usernameless — no credential ids go up; the authenticator's own picker
      decides which resident passkey answers. */
  loginStart: () =>
    call<PublicKeyCredentialRequestOptionsJSON>("/v1/account/login/start", {
      method: "POST",
      body: JSON.stringify({}),
    }),

  loginFinish: (input: { response: AuthenticationResponseJSON }) =>
    call<LoginFinishResponse>("/v1/account/login/finish", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  /** [passkey]. Claims this browser's still-anonymous entities into the
      account — idempotent, no body. */
  adopt: () => call<AdoptResponse>("/v1/account/adopt", { method: "POST" }),

  /** Redeems one single-use recovery code; normalising (spaces/dashes/case)
      happens server-side, so the raw input travels as typed. */
  recover: (code: string) =>
    call<RecoverResponse>("/v1/account/recover", {
      method: "POST",
      body: JSON.stringify({ code }),
    }),

  /** [signed-in], recovery included. Idempotent both flavours — a repeat
      call on an already-signed-out session still answers 200. */
  logout: (input?: { everywhere?: boolean }) =>
    call<LogoutResponse>("/v1/account/logout", {
      method: "POST",
      body: JSON.stringify(input ?? {}),
    }),

  /** [passkey]. Same 404 whether the credential is unknown or belongs to
      someone else's account — the api never lets a caller enumerate. */
  deletePasskey: (credentialId: string) =>
    call<DeletePasskeyResponse>(`/v1/account/passkey/${encodeURIComponent(credentialId)}`, {
      method: "DELETE",
    }),

  /** [passkey]. Regenerate: every unused code is discarded, ten fresh ones
      take their place — no body. */
  regenerateCodes: () =>
    call<RegenerateCodesResponse>("/v1/account/recovery-codes", { method: "POST" }),

  // ---- Developer Console (/v1/developer/*) ---------------------------------

  developerWorkspaces: () =>
    call<DeveloperWorkspacesResponse>("/v1/developer/workspaces"),

  createDeveloperWorkspace: (input: { name: string; billingEmail?: string }) =>
    call<CreateDeveloperWorkspaceResponse>("/v1/developer/workspaces", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  issueDeveloperKey: (
    workspaceId: string,
    input: {
      name: string;
      mode: "test" | "live";
      scopes: DeveloperComputeScope[];
      expiresInDays?: number;
    },
  ) =>
    call<IssueDeveloperKeyResponse>(
      `/v1/developer/workspaces/${encodeURIComponent(workspaceId)}/keys`,
      { method: "POST", body: JSON.stringify(input) },
    ),

  rotateDeveloperKey: (
    workspaceId: string,
    keyId: string,
    input?: { name?: string; expiresInDays?: number },
  ) =>
    call<RotateDeveloperKeyResponse>(
      `/v1/developer/workspaces/${encodeURIComponent(workspaceId)}/keys/${encodeURIComponent(keyId)}/rotate`,
      { method: "POST", body: JSON.stringify(input ?? {}) },
    ),

  revokeDeveloperKey: (workspaceId: string, keyId: string) =>
    call<{ revoked: true; keyId: string; prefix: string; revokedAt: string }>(
      `/v1/developer/workspaces/${encodeURIComponent(workspaceId)}/keys/${encodeURIComponent(keyId)}`,
      { method: "DELETE" },
    ),

  updateDeveloperBillingSettings: (
    workspaceId: string,
    input: {
      billingEmail?: string | null;
      allowCreditFallback?: boolean;
      monthlySpendCapPence?: number | null;
    },
  ) =>
    call<DeveloperBillingSettingsResponse>(
      `/v1/developer/workspaces/${encodeURIComponent(workspaceId)}/billing-settings`,
      { method: "PATCH", body: JSON.stringify(input) },
    ),

  startDeveloperCheckout: (
    workspaceId: string,
    input:
      | { kind: "credits"; packId: "credits_1000" | "credits_2500" | "credits_10000" }
      | { kind: "subscription"; planId: "builder" | "scale"; interval: "month" | "year" },
  ) =>
    call<{ sessionId: string; checkoutUrl: string }>(
      `/v1/developer/workspaces/${encodeURIComponent(workspaceId)}/checkout`,
      { method: "POST", body: JSON.stringify(input) },
    ),

  openDeveloperBillingPortal: (workspaceId: string) =>
    call<{ portalUrl: string }>(
      `/v1/developer/workspaces/${encodeURIComponent(workspaceId)}/billing-portal`,
      { method: "POST", body: JSON.stringify({}) },
    ),
};
