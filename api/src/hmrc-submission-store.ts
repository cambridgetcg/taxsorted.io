// PG-08 durable HMRC submission intents, append-only attempts, state machine,
// and honest delivery-outcome classification.
//
// Core invariant: every VAT return or ITSA quarterly update persists an exact
// approved payload snapshot + canonical SHA-256 + active attempt BEFORE any
// network call to HMRC. Ambiguous failures (timeouts, network drops, 5xx,
// crashed workers) transition to 'delivery_unknown' and block blind resend
// until explicitly reconciled against HMRC's read/obligation surface.

import { createHash, randomUUID } from "node:crypto";
import { sql } from "./db.js";
import { HmrcError, type Rail } from "./hmrc.js";

const SUBMISSION_LEASE_MS = 60_000;

export type DeliveryOutcome =
  | "accepted"
  | "accepted_unrecorded"
  | "validation_failed"
  | "already_filed"
  | "proven_non_delivery"
  | "delivery_unknown";

export type SubmissionIntentStatus =
  | "pending_send"
  | "sending"
  | "accepted"
  | "rejected"
  | "delivery_unknown"
  | "accepted_unrecorded";

export type SubmissionAttemptStatus =
  | "sending"
  | "accepted"
  | "rejected"
  | "delivery_unknown"
  | "accepted_unrecorded";

export interface SubmissionIntentRecord {
  id: string;
  entity_id: string;
  rail: Rail;
  hmrc_env: "sandbox" | "production";
  taxpayer_id: string;
  period_key: string;
  tax_year: string | null;
  business_id: string | null;
  type_of_business: "self-employment" | "uk-property" | null;
  quarter_index: number | null;
  revision_number: number;
  prior_intent_id: string | null;
  approved_payload: unknown;
  payload_sha256: string;
  client_review_revision: string | null;
  status: SubmissionIntentStatus;
  active_operation_id: string | null;
  operation_expires_at: Date | string | null;
  hmrc_correlation_id: string | null;
  authority_response: unknown;
  failure_code: string | null;
  failure_message: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

const ALLOWED_TRANSITIONS: Record<SubmissionIntentStatus, readonly SubmissionIntentStatus[]> = {
  pending_send: ["sending", "rejected"],
  sending: ["accepted", "rejected", "delivery_unknown", "accepted_unrecorded"],
  accepted: [],
  rejected: [],
  delivery_unknown: ["accepted", "rejected"],
  accepted_unrecorded: ["accepted"],
};

export function isValidIntentTransition(
  from: SubmissionIntentStatus,
  to: SubmissionIntentStatus,
): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function assertValidIntentTransition(
  from: SubmissionIntentStatus,
  to: SubmissionIntentStatus,
): void {
  if (!isValidIntentTransition(from, to)) {
    throw new Error(`Invalid submission intent transition: ${from} -> ${to}`);
  }
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalize(item));
  }
  if (value && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) sorted[key] = canonicalize(v);
    }
    return sorted;
  }
  return Object.is(value, -0) ? 0 : value;
}

/** Deterministic SHA-256 hex digest of an approved payload snapshot. */
export function hashCanonicalPayload(payload: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(canonicalize(payload)))
    .digest("hex");
}

export interface ClassifiedSubmissionError {
  outcome: "proven_non_delivery" | "delivery_unknown";
  intentStatus: "rejected" | "delivery_unknown";
  httpStatus: number | null;
  code: string;
  message: string;
  correlationId: string | null;
}

/**
 * Distinguish proven non-delivery from uncertain delivery:
 *   - Explicit HMRC 4xx rejections (except 408 timeout and 429 rate-limit) and
 *     local pre-send 428/409 grant errors prove the submission was NOT accepted
 *     -> 'proven_non_delivery' (safe to correct and submit again).
 *   - 408, 429, 5xx, network errors, aborts, and unexpected transport throws
 *     leave delivery ambiguous -> 'delivery_unknown' (never blind-resend).
 */
export function classifyHmrcSubmissionError(error: unknown): ClassifiedSubmissionError {
  if (error instanceof HmrcError) {
    const isProvenNonDelivery =
      error.status === 428 ||
      (error.status >= 400 &&
        error.status < 500 &&
        error.status !== 408 &&
        error.status !== 429);

    if (isProvenNonDelivery) {
      return {
        outcome: "proven_non_delivery",
        intentStatus: "rejected",
        httpStatus: error.status,
        code: error.status === 428 ? "hmrc_not_connected" : `hmrc_http_${error.status}`,
        message: error.message,
        correlationId: error.correlationId ?? null,
      };
    }

    return {
      outcome: "delivery_unknown",
      intentStatus: "delivery_unknown",
      httpStatus: error.status,
      code: `hmrc_http_${error.status}`,
      message: error.message,
      correlationId: error.correlationId ?? null,
    };
  }

  return {
    outcome: "delivery_unknown",
    intentStatus: "delivery_unknown",
    httpStatus: null,
    code: error instanceof Error ? error.name : "transport_error",
    message: error instanceof Error ? error.message : "Transport error while contacting HMRC",
    correlationId: null,
  };
}

export type BeginSubmissionResult =
  | {
      kind: "started";
      intentId: string;
      attemptId: string;
      operationId: string;
      revisionNumber: number;
      priorIntentId: string | null;
      payloadSha256: string;
    }
  | {
      kind: "conflict";
      reason: "already_filed" | "submission_in_progress" | "delivery_unknown" | "accepted_unrecorded";
      deliveryOutcome: DeliveryOutcome;
      intent: SubmissionIntentRecord;
    };

function isExpiredOperation(expiresAt: Date | string | null | undefined): boolean {
  if (!expiresAt) return false;
  return new Date(expiresAt).getTime() <= Date.now();
}

async function resolveConflictingIntent(
  existing: SubmissionIntentRecord,
): Promise<BeginSubmissionResult> {
  if (existing.status === "sending" && isExpiredOperation(existing.operation_expires_at)) {
    // Worker crashed or timed out after persisting intent: convert to
    // delivery_unknown so no blind automatic resend follows ambiguity.
    const [expired] = await sql`
      update hmrc_submission_intents
      set status = 'delivery_unknown',
          active_operation_id = null,
          operation_expires_at = null,
          failure_code = coalesce(failure_code, 'operation_expired'),
          failure_message = coalesce(
            failure_message,
            'Prior submission attempt expired before recording a response — reconcile with HMRC before retrying.'
          ),
          updated_at = now()
      where id = ${existing.id}
        and status = 'sending'
      returning *
    `;
    const resolved = (expired ?? { ...existing, status: "delivery_unknown" }) as SubmissionIntentRecord;
    return {
      kind: "conflict",
      reason: "delivery_unknown",
      deliveryOutcome: "delivery_unknown",
      intent: resolved,
    };
  }

  if (existing.status === "accepted") {
    return {
      kind: "conflict",
      reason: "already_filed",
      deliveryOutcome: "already_filed",
      intent: existing,
    };
  }
  if (existing.status === "accepted_unrecorded") {
    return {
      kind: "conflict",
      reason: "accepted_unrecorded",
      deliveryOutcome: "accepted_unrecorded",
      intent: existing,
    };
  }
  if (existing.status === "delivery_unknown") {
    return {
      kind: "conflict",
      reason: "delivery_unknown",
      deliveryOutcome: "delivery_unknown",
      intent: existing,
    };
  }
  return {
    kind: "conflict",
    reason: "submission_in_progress",
    deliveryOutcome: "delivery_unknown",
    intent: existing,
  };
}

/**
 * Persist an approved VAT submission intent and attempt #1 BEFORE calling HMRC.
 * Relies on the partial unique index hmrc_vat_one_live_or_resolved_intent to
 * serialize concurrent requests before any external network call occurs.
 */
export async function beginVatSubmissionIntent(input: {
  entityId: string;
  hmrcEnv: "sandbox" | "production";
  vrn: string;
  periodKey: string;
  approvedPayload: unknown;
  requestPath: string;
  clientReviewRevision?: string | null;
}): Promise<BeginSubmissionResult> {
  const operationId = randomUUID();
  const leaseExpiresAt = new Date(Date.now() + SUBMISSION_LEASE_MS);
  const payloadSha256 = hashCanonicalPayload(input.approvedPayload);

  // Check for an active/resolved/ambiguous intent first so stale expired
  // 'sending' rows convert cleanly to 'delivery_unknown'.
  const [existingRow] = await sql`
    select * from hmrc_submission_intents
    where entity_id = ${input.entityId}
      and rail = 'vat'
      and hmrc_env = ${input.hmrcEnv}
      and period_key = ${input.periodKey}
      and status in ('pending_send', 'sending', 'accepted', 'delivery_unknown', 'accepted_unrecorded')
    order by created_at desc
    limit 1
  `;
  if (existingRow) {
    return resolveConflictingIntent(existingRow as unknown as SubmissionIntentRecord);
  }

  try {
    const [intentRow] = await sql`
      insert into hmrc_submission_intents
        (entity_id, rail, hmrc_env, taxpayer_id, period_key,
         revision_number, prior_intent_id, approved_payload, payload_sha256,
         client_review_revision, status, active_operation_id, operation_expires_at)
      values
        (${input.entityId}, 'vat', ${input.hmrcEnv}, ${input.vrn}, ${input.periodKey},
         1, null, ${sql.json(input.approvedPayload as never)}, ${payloadSha256},
         ${input.clientReviewRevision ?? null}, 'sending', ${operationId}, ${leaseExpiresAt})
      returning id
    `;
    const intentId = String((intentRow as { id: string }).id);
    const [attemptRow] = await sql`
      insert into hmrc_submission_attempts
        (intent_id, attempt_number, operation_id, status, request_method, request_path)
      values
        (${intentId}, 1, ${operationId}, 'sending', 'POST', ${input.requestPath})
      returning id
    `;
    return {
      kind: "started",
      intentId,
      attemptId: String((attemptRow as { id: string }).id),
      operationId,
      revisionNumber: 1,
      priorIntentId: null,
      payloadSha256,
    };
  } catch (e) {
    if ((e as { code?: string }).code === "23505") {
      const [won] = await sql`
        select * from hmrc_submission_intents
        where entity_id = ${input.entityId}
          and rail = 'vat'
          and hmrc_env = ${input.hmrcEnv}
          and period_key = ${input.periodKey}
          and status in ('pending_send', 'sending', 'accepted', 'delivery_unknown', 'accepted_unrecorded')
        order by created_at desc
        limit 1
      `;
      if (won) {
        return resolveConflictingIntent(won as unknown as SubmissionIntentRecord);
      }
    }
    throw e;
  }
}

/**
 * Persist an approved ITSA cumulative quarterly-update revision and attempt #1
 * BEFORE calling HMRC. Each correction links via prior_intent_id and increments
 * revision_number, preserving an immutable history of every approved payload.
 */
export async function beginItsaSubmissionIntent(input: {
  entityId: string;
  hmrcEnv: "sandbox" | "production";
  nino: string;
  taxYear: string;
  periodEnd: string;
  businessId: string;
  typeOfBusiness: "self-employment" | "uk-property";
  quarterIndex: 1 | 2 | 3 | 4;
  approvedPayload: unknown;
  requestPath: string;
}): Promise<BeginSubmissionResult> {
  const operationId = randomUUID();
  const leaseExpiresAt = new Date(Date.now() + SUBMISSION_LEASE_MS);
  const payloadSha256 = hashCanonicalPayload(input.approvedPayload);

  const [latestRow] = await sql`
    select * from hmrc_submission_intents
    where entity_id = ${input.entityId}
      and rail = 'itsa'
      and hmrc_env = ${input.hmrcEnv}
      and tax_year = ${input.taxYear}
      and period_key = ${input.periodEnd}
      and business_id = ${input.businessId}
    order by revision_number desc
    limit 1
  `;

  const latest = (latestRow as unknown as SubmissionIntentRecord | undefined) ?? null;
  if (
    latest &&
    (latest.status === "pending_send" ||
      latest.status === "sending" ||
      latest.status === "delivery_unknown" ||
      latest.status === "accepted_unrecorded")
  ) {
    return resolveConflictingIntent(latest);
  }

  const revisionNumber = latest ? Number(latest.revision_number) + 1 : 1;
  const priorIntentId = latest ? latest.id : null;

  try {
    const [intentRow] = await sql`
      insert into hmrc_submission_intents
        (entity_id, rail, hmrc_env, taxpayer_id, period_key,
         tax_year, business_id, type_of_business, quarter_index,
         revision_number, prior_intent_id, approved_payload, payload_sha256,
         status, active_operation_id, operation_expires_at)
      values
        (${input.entityId}, 'itsa', ${input.hmrcEnv}, ${input.nino}, ${input.periodEnd},
         ${input.taxYear}, ${input.businessId}, ${input.typeOfBusiness}, ${input.quarterIndex},
         ${revisionNumber}, ${priorIntentId}, ${sql.json(input.approvedPayload as never)}, ${payloadSha256},
         'sending', ${operationId}, ${leaseExpiresAt})
      returning id
    `;
    const intentId = String((intentRow as { id: string }).id);
    const [attemptRow] = await sql`
      insert into hmrc_submission_attempts
        (intent_id, attempt_number, operation_id, status, request_method, request_path)
      values
        (${intentId}, 1, ${operationId}, 'sending', 'PUT', ${input.requestPath})
      returning id
    `;
    return {
      kind: "started",
      intentId,
      attemptId: String((attemptRow as { id: string }).id),
      operationId,
      revisionNumber,
      priorIntentId,
      payloadSha256,
    };
  } catch (e) {
    if ((e as { code?: string }).code === "23505") {
      const [won] = await sql`
        select * from hmrc_submission_intents
        where entity_id = ${input.entityId}
          and rail = 'itsa'
          and hmrc_env = ${input.hmrcEnv}
          and tax_year = ${input.taxYear}
          and period_key = ${input.periodEnd}
          and business_id = ${input.businessId}
        order by revision_number desc
        limit 1
      `;
      if (won) {
        return resolveConflictingIntent(won as unknown as SubmissionIntentRecord);
      }
    }
    throw e;
  }
}

export async function recordSubmissionOutcome(input: {
  intentId: string;
  attemptId: string;
  operationId: string;
  status: Exclude<SubmissionAttemptStatus, "sending">;
  outcomeCategory: "accepted" | "proven_non_delivery" | "delivery_unknown" | "accepted_unrecorded";
  httpStatus?: number | null;
  hmrcCorrelationId?: string | null;
  authorityResponse?: unknown;
  errorCode?: string | null;
  errorMessage?: string | null;
}): Promise<void> {
  assertValidIntentTransition("sending", input.status);

  await sql`
    update hmrc_submission_attempts
    set status = ${input.status},
        outcome_category = ${input.outcomeCategory},
        http_status = ${input.httpStatus ?? null},
        hmrc_correlation_id = ${input.hmrcCorrelationId ?? null},
        authority_response = ${input.authorityResponse === undefined ? null : sql.json(input.authorityResponse as never)},
        error_code = ${input.errorCode ?? null},
        error_message = ${input.errorMessage ?? null},
        finished_at = now()
    where id = ${input.attemptId}
      and intent_id = ${input.intentId}
      and operation_id = ${input.operationId}
  `;

  await sql`
    update hmrc_submission_intents
    set status = ${input.status},
        active_operation_id = null,
        operation_expires_at = null,
        hmrc_correlation_id = coalesce(${input.hmrcCorrelationId ?? null}, hmrc_correlation_id),
        authority_response = coalesce(${input.authorityResponse === undefined ? null : sql.json(input.authorityResponse as never)}, authority_response),
        failure_code = ${input.errorCode ?? null},
        failure_message = ${input.errorMessage ?? null},
        updated_at = now()
    where id = ${input.intentId}
      and active_operation_id = ${input.operationId}
  `;
}

export async function listSubmissionIntents(
  entityId: string,
  rail: Rail,
): Promise<SubmissionIntentRecord[]> {
  const rows = await sql`
    select * from hmrc_submission_intents
    where entity_id = ${entityId}
      and rail = ${rail}
    order by created_at desc
  `;
  return rows as unknown as SubmissionIntentRecord[];
}

export async function getSubmissionIntent(
  entityId: string,
  intentId: string,
  rail: Rail,
): Promise<SubmissionIntentRecord | null> {
  const [row] = await sql`
    select * from hmrc_submission_intents
    where id = ${intentId}
      and entity_id = ${entityId}
      and rail = ${rail}
  `;
  return (row as unknown as SubmissionIntentRecord | undefined) ?? null;
}

export interface ReconcileVatIntentResult {
  reconciled: boolean;
  status: SubmissionIntentStatus;
  deliveryOutcome: DeliveryOutcome;
  retryAllowed: boolean;
  intentId: string;
}

/**
 * Reconcile an ambiguous VAT submission intent against HMRC's authoritative
 * obligation surface BEFORE allowing any retry:
 *   - Obligation 'F' (Fulfilled) -> transitions 'delivery_unknown' or
 *     'accepted_unrecorded' to 'accepted' and ensures a receipt row exists.
 *   - Obligation 'O' (Open) -> transitions 'delivery_unknown' to 'rejected'
 *     (reconciled as not received), safely unlocking a deliberate retry;
 *     'accepted_unrecorded' stays unretried because HMRC already confirmed 201.
 */
export async function reconcileVatIntentFromObligation(input: {
  intent: SubmissionIntentRecord;
  obligationStatus: "O" | "F" | null;
  receivedDate?: string | null;
}): Promise<ReconcileVatIntentResult> {
  const { intent, obligationStatus, receivedDate } = input;

  if (intent.status === "accepted") {
    return {
      reconciled: true,
      status: "accepted",
      deliveryOutcome: "accepted",
      retryAllowed: false,
      intentId: intent.id,
    };
  }

  if (intent.status !== "delivery_unknown" && intent.status !== "accepted_unrecorded") {
    return {
      reconciled: false,
      status: intent.status,
      deliveryOutcome:
        intent.status === "rejected" ? "proven_non_delivery" : "delivery_unknown",
      retryAllowed: intent.status === "rejected",
      intentId: intent.id,
    };
  }

  if (obligationStatus === "F") {
    assertValidIntentTransition(intent.status, "accepted");
    const reconciledReceipt =
      (intent.authority_response as Record<string, unknown> | null) ?? {
        processingDate: receivedDate ?? null,
        reconciledFromObligation: true,
      };
    await sql`
      insert into submissions (entity_id, period_key, hmrc_env, payload, receipt, correlation_id)
      values (${intent.entity_id}, ${intent.period_key}, ${intent.hmrc_env},
              ${sql.json(intent.approved_payload as never)},
              ${sql.json(reconciledReceipt as never)},
              ${intent.hmrc_correlation_id})
      on conflict (entity_id, period_key) do nothing
    `;
    await sql`
      update hmrc_submission_intents
      set status = 'accepted',
          authority_response = coalesce(authority_response, ${sql.json(reconciledReceipt as never)}),
          failure_code = null,
          failure_message = null,
          updated_at = now()
      where id = ${intent.id}
        and status in ('delivery_unknown', 'accepted_unrecorded')
    `;
    return {
      reconciled: true,
      status: "accepted",
      deliveryOutcome: "accepted",
      retryAllowed: false,
      intentId: intent.id,
    };
  }

  if (obligationStatus === "O" && intent.status === "delivery_unknown") {
    assertValidIntentTransition("delivery_unknown", "rejected");
    await sql`
      update hmrc_submission_intents
      set status = 'rejected',
          failure_code = 'reconciled_not_received',
          failure_message = 'HMRC obligations still show this period as open; a new submission is permitted.',
          updated_at = now()
      where id = ${intent.id}
        and status = 'delivery_unknown'
    `;
    return {
      reconciled: true,
      status: "rejected",
      deliveryOutcome: "proven_non_delivery",
      retryAllowed: true,
      intentId: intent.id,
    };
  }

  return {
    reconciled: false,
    status: intent.status,
    deliveryOutcome:
      intent.status === "accepted_unrecorded" ? "accepted_unrecorded" : "delivery_unknown",
    retryAllowed: false,
    intentId: intent.id,
  };
}
