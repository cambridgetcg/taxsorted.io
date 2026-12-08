// The first ITSA WRITE path: business discovery (Business Details API v2.0)
// and the quarterly cumulative period summary PUT (Self-Employment Business
// API v5.0 / Property Business API v6.0), plus durable revision-linked intents
// (PG-08) and the receipts store. Money leaves this device as category totals
// only — HMRC never sees an individual record — and every figure crosses from
// our integer pence into HMRC's decimal pounds exactly once, right here, never
// as float arithmetic.
//
// Wire shapes are pinned against the live OAS, not guessed:
//   - business-details-api v2.0: resources/public/api/conf/2.0/list.yaml
//     + schemas/listAllbusinesses/response.json
//   - self-employment-business-api v5.0: create_amend_cumulative_period_summary.yaml
//     + schemas/createAmendCumulativePeriodSummary/request.json
//   - property-business-api v6.0: uk_property_cumulative_summary_create_or_amend.yaml
//     + schemas/uk_property_cumulative_summary_create_and_amend/def1/request.json

import { Hono } from "hono";
import { z } from "zod";
import { categoriesFor, categoryByKey, quartersFor, type SourceType, type TaxYear } from "@taxsorted/engine/uk/itsa";
import { sql } from "../db.js";
import { config } from "../config.js";
import { ownedEntity } from "../session.js";
import { fraudHeaders } from "../fraud.js";
import { hmrcRequest, HmrcError } from "../hmrc.js";
import { hmrcFail } from "../hmrc-fail.js";
import {
  beginItsaSubmissionIntent,
  classifyHmrcSubmissionError,
  listSubmissionIntents,
  recordSubmissionOutcome,
  type SubmissionIntentRecord,
} from "../hmrc-submission-store.js";

interface EntityRow {
  id: string;
  nino: string;
}

declare module "hono" {
  interface ContextVariableMap {
    itsaEntity: EntityRow;
  }
}

export const itsaSubmit = new Hono();

// Sandbox-only, same door pattern as itsa.ts — no production filing until
// HMRC recognition lands.
itsaSubmit.use("*", async (c, next) => {
  if (config.hmrc.env !== "sandbox") return c.json({ error: "no_such_door" }, 404);
  await next();
});

// Every route here acts on a session-owned, NINO-bearing entity — same guard
// as itsa.ts (duplicated rather than shared, matching this codebase's
// per-file middleware convention: vat.ts and itsa.ts each define their own).
itsaSubmit.use("/:id/*", async (c, next) => {
  const entity = await ownedEntity(c, c.req.param("id"));
  if (!entity) return c.json({ error: "not_found" }, 404);
  if (!entity.nino) return c.json({ error: "nino_required" }, 422);
  c.set("itsaEntity", entity as EntityRow);
  await next();
});

// ---------------------------------------------------------------------------
// Money boundary: integer pence (engine/front) <-> HMRC's decimal pounds.
// This is the ONLY place pence become pounds — never do arithmetic on the
// pounds side; the division happens once, per value, straight into
// toFixed(2), then back to a Number so JSON.stringify emits "1234.56", not a
// float artefact.
// ---------------------------------------------------------------------------
export function penceToPounds(pence: number): number {
  if (!Number.isInteger(pence)) {
    throw new Error(`penceToPounds: not an integer pence value: ${pence}`);
  }
  return Number((pence / 100).toFixed(2));
}

// ---------------------------------------------------------------------------
// GET /:id/businesses — Business Details API v2.0, List All Businesses.
// GET /individuals/business/details/{nino}/list, Accept v2.0.
// ---------------------------------------------------------------------------
const ACCEPT_BUSINESS_DETAILS = "application/vnd.hmrc.2.0+json";

interface ListBusinessesResponse {
  listOfBusinesses?: Array<{
    typeOfBusiness: string;
    businessId: string;
    tradingName?: string;
  }>;
}

itsaSubmit.get("/:id/businesses", async (c) => {
  const entity = c.get("itsaEntity");
  try {
    const data = await hmrcRequest<ListBusinessesResponse>({
      entityId: entity.id,
      rail: "itsa",
      taxpayerId: entity.nino,
      path: `/individuals/business/details/${entity.nino}/list`,
      accept: ACCEPT_BUSINESS_DETAILS,
      fraud: fraudHeaders(c),
      testScenario: c.req.header("gov-test-scenario"),
    });
    const businesses = (data?.listOfBusinesses ?? []).map((b) => ({
      businessId: b.businessId,
      typeOfBusiness: b.typeOfBusiness,
      ...(b.tradingName ? { tradingName: b.tradingName } : {}),
    }));
    return c.json({ businesses });
  } catch (e) {
    return hmrcFail(c, e);
  }
});

// ---------------------------------------------------------------------------
// POST /:id/quarterly-update — the write path.
// ---------------------------------------------------------------------------
const TAX_YEAR_RE = /^\d{4}-\d{2}$/;

/** HMRC's tax-year path param must not span two years: the second pair is
    the first year plus one, mod 100 (so 2099-00 is fine). "2025-27" is the
    OAS's own named counter-example (RULE_TAX_YEAR_RANGE_INVALID). */
function consecutiveTaxYear(taxYear: string): boolean {
  const [start, end] = taxYear.split("-");
  return Number(end) === (Number(start) + 1) % 100;
}

const QuarterlyUpdate = z.object({
  taxYear: z
    .string()
    .regex(TAX_YEAR_RE, "taxYear must look like 2026-27")
    .refine(consecutiveTaxYear, {
      error: "taxYear must not span two years — the second year is the first plus one (e.g. 2026-27)",
    }),
  businessId: z.string().min(1),
  typeOfBusiness: z.enum(["self-employment", "uk-property"]),
  quarterIndex: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  election: z.enum(["standard", "calendar"]),
  totals: z.record(z.string(), z.number()),
});

const ACCEPT_SE = "application/vnd.hmrc.5.0+json";
const ACCEPT_PROPERTY = "application/vnd.hmrc.6.0+json";

function validKeysFor(source: SourceType): Set<string> {
  const keys = new Set<string>();
  for (const def of categoriesFor(source)) keys.add(def.key);
  for (const def of categoriesFor(source, { consolidated: true })) keys.add(def.key);
  return keys;
}

const NEGATIVE_ALLOWED: Record<SourceType, Set<string>> = {
  "self-employment": new Set([
    "consolidatedExpenses",
    "costOfGoods",
    "paymentsToSubcontractors",
    "wagesAndStaffCosts",
    "carVanTravelExpenses",
    "premisesRunningCosts",
    "maintenanceCosts",
    "adminCosts",
    "advertisingCosts",
    "businessEntertainmentCosts",
    "interestOnBankOtherLoans",
    "financeCharges",
    "irrecoverableDebts",
    "professionalFees",
    "depreciation",
    "otherExpenses",
  ]),
  "uk-property": new Set([
    "consolidatedExpenses",
    "premisesRunningCosts",
    "repairsAndMaintenance",
    "financialCosts",
    "professionalFees",
    "costOfServices",
    "travelCosts",
    "other",
  ]),
};

type Split = { income: Record<string, number>; expense: Record<string, number> };
type SplitError = { error: string; message: string; key: string };

function splitTotals(totals: Record<string, number>, source: SourceType): Split | SplitError {
  const valid = validKeysFor(source);
  const income: Record<string, number> = {};
  const expense: Record<string, number> = {};
  for (const [key, pence] of Object.entries(totals)) {
    if (!valid.has(key)) {
      return { error: "unknown_category", message: `'${key}' is not a known ${source} category.`, key };
    }
    if (!Number.isInteger(pence)) {
      return { error: "invalid_amount", message: `'${key}' must be a whole number of pence.`, key };
    }
    if (pence < 0 && !NEGATIVE_ALLOWED[source].has(key)) {
      return {
        error: "invalid_amount",
        message: `'${key}' must be a non-negative whole number of pence.`,
        key,
      };
    }
    const def = categoryByKey(key, source);
    const pounds = penceToPounds(pence);
    if (def.kind === "income") income[key] = pounds;
    else expense[key] = pounds;
  }

  if ("consolidatedExpenses" in expense) {
    const clash = Object.keys(expense).find((key) => {
      if (key === "consolidatedExpenses") return false;
      return !categoryByKey(key, source).alwaysSeparate;
    });
    if (clash) {
      return {
        error: "both_expenses_supplied",
        message: `consolidatedExpenses cannot be sent together with itemised expenses ('${clash}').`,
        key: clash,
      };
    }
  }
  return { income, expense };
}

function zeroFilled(split: Split, source: SourceType): Split {
  const income: Record<string, number> = {};
  for (const def of categoriesFor(source)) {
    if (def.kind === "income") income[def.key] = 0;
  }
  Object.assign(income, split.income);

  let expense: Record<string, number>;
  if ("consolidatedExpenses" in split.expense) {
    expense = { ...split.expense };
  } else {
    expense = {};
    for (const def of categoriesFor(source)) {
      if (def.kind === "expense") expense[def.key] = 0;
    }
    Object.assign(expense, split.expense);
  }
  return { income, expense };
}

function seBody(quarter: { cumulativeStart: string; periodEnd: string }, { income, expense }: Split) {
  return {
    periodDates: { periodStartDate: quarter.cumulativeStart, periodEndDate: quarter.periodEnd },
    periodIncome: income,
    periodExpenses: expense,
  };
}

function propertyBody(quarter: { cumulativeStart: string; periodEnd: string }, { income, expense }: Split) {
  return {
    fromDate: quarter.cumulativeStart,
    toDate: quarter.periodEnd,
    ukProperty: { income, expenses: expense },
  };
}

itsaSubmit.post("/:id/quarterly-update", async (c) => {
  const entity = c.get("itsaEntity");
  if (config.hmrc.env === "production" && !c.get("userId")) {
    return c.json(
      { error: "account_needed", message: "Sign in with a passkey to file for real." },
      403
    );
  }
  const parsed = QuarterlyUpdate.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    return c.json(
      {
        error: "invalid_request",
        deliveryOutcome: "validation_failed",
        message: parsed.error.issues[0]?.message ?? "That quarterly update is not valid.",
        issues: parsed.error.issues,
      },
      422
    );
  }
  const { taxYear, businessId, typeOfBusiness, quarterIndex, election, totals } = parsed.data;

  // Validate every total BEFORE any DB intent or HMRC call.
  const split = splitTotals(totals, typeOfBusiness);
  if ("error" in split) {
    return c.json({ ...split, deliveryOutcome: "validation_failed" }, 422);
  }

  const quarter = quartersFor(taxYear as TaxYear, election)[quarterIndex - 1];
  const path =
    typeOfBusiness === "self-employment"
      ? `/individuals/business/self-employment/${entity.nino}/${businessId}/cumulative/${taxYear}`
      : `/individuals/business/property/uk/${entity.nino}/${businessId}/cumulative/${taxYear}`;
  const accept = typeOfBusiness === "self-employment" ? ACCEPT_SE : ACCEPT_PROPERTY;
  const buckets = zeroFilled(split, typeOfBusiness);
  const body =
    typeOfBusiness === "self-employment" ? seBody(quarter, buckets) : propertyBody(quarter, buckets);
  const approvedSnapshot = { totals, wirePayload: body };

  // PG-08: persist immutable revision-linked intent + attempt BEFORE calling HMRC.
  const started = await beginItsaSubmissionIntent({
    entityId: entity.id,
    hmrcEnv: config.hmrc.env,
    nino: entity.nino,
    taxYear,
    periodEnd: quarter.periodEnd,
    businessId,
    typeOfBusiness,
    quarterIndex,
    approvedPayload: approvedSnapshot,
    requestPath: path,
  });

  if (started.kind === "conflict") {
    if (started.reason === "accepted_unrecorded") {
      return c.json(
        {
          error: "accepted_unrecorded",
          deliveryOutcome: "accepted_unrecorded",
          intentId: started.intent.id,
          revisionNumber: started.intent.revision_number,
          hmrcCorrelationId: started.intent.hmrc_correlation_id ?? null,
          message:
            "HMRC accepted the prior quarterly update revision but receipt persistence failed — check HMRC status before submitting another update.",
        },
        409
      );
    }
    if (started.reason === "delivery_unknown") {
      return c.json(
        {
          error: "delivery_unknown",
          deliveryOutcome: "delivery_unknown",
          intentId: started.intent.id,
          revisionNumber: started.intent.revision_number,
          hmrcCorrelationId: started.intent.hmrc_correlation_id ?? null,
          message:
            "A prior quarterly update revision has an unknown delivery outcome — verify with HMRC before submitting again.",
        },
        409
      );
    }
    return c.json(
      {
        error: "submission_in_progress",
        deliveryOutcome: "delivery_unknown",
        intentId: started.intent.id,
        revisionNumber: started.intent.revision_number,
        message: "A quarterly update submission for this period is already in progress.",
      },
      409
    );
  }

  let correlationId: string | null = null;
  try {
    const result = await hmrcRequest<{ _correlationId?: string }>({
      entityId: entity.id,
      rail: "itsa",
      taxpayerId: entity.nino,
      path,
      method: "PUT",
      body,
      accept,
      fraud: fraudHeaders(c),
      testScenario: c.req.header("gov-test-scenario"),
    });
    correlationId = result?._correlationId ?? null;
  } catch (e) {
    const classified = classifyHmrcSubmissionError(e);
    await recordSubmissionOutcome({
      intentId: started.intentId,
      attemptId: started.attemptId,
      operationId: started.operationId,
      status: classified.intentStatus,
      outcomeCategory: classified.outcome,
      httpStatus: classified.httpStatus,
      hmrcCorrelationId: classified.correlationId,
      authorityResponse: e instanceof HmrcError ? e.body : undefined,
      errorCode: classified.code,
      errorMessage: classified.message,
    }).catch(() => {});

    if (e instanceof HmrcError) {
      return hmrcFail(c, e, {
        deliveryOutcome: classified.outcome,
        intentId: started.intentId,
        attemptId: started.attemptId,
        revisionNumber: started.revisionNumber,
      });
    }
    return c.json(
      {
        error: "delivery_unknown",
        deliveryOutcome: "delivery_unknown",
        intentId: started.intentId,
        attemptId: started.attemptId,
        revisionNumber: started.revisionNumber,
        message:
          "Delivery to HMRC could not be confirmed — do not resubmit blindly; check HMRC obligations first.",
      },
      502
    );
  }

  // From here the submission EXISTS at HMRC regardless of what happens to
  // our receipt write — so the correlation id (the only trace HMRC gives
  // back) is preserved in the server log BEFORE we touch the database.
  console.log(
    `hmrc accepted quarterly update: entity=${entity.id} business=${businessId} taxYear=${taxYear} quarter=${quarterIndex} periodEnd=${quarter.periodEnd} revision=${started.revisionNumber} correlationId=${correlationId ?? "none"}`
  );

  try {
    const [row] = await sql`
      insert into itsa_receipts
        (entity_id, tax_year, quarter_index, period_end, business_id, type_of_business,
         hmrc_correlation_id, payload_summary)
      values
        (${entity.id}, ${taxYear}, ${quarterIndex}, ${quarter.periodEnd}, ${businessId}, ${typeOfBusiness},
         ${correlationId}, ${sql.json(approvedSnapshot as never)})
      on conflict (entity_id, tax_year, period_end, business_id) do update set
        quarter_index = excluded.quarter_index,
        type_of_business = excluded.type_of_business,
        submitted_at = now(),
        superseded_count = itsa_receipts.superseded_count + 1,
        hmrc_correlation_id = excluded.hmrc_correlation_id,
        payload_summary = excluded.payload_summary
      returning id, tax_year, quarter_index, period_end, business_id, type_of_business,
                submitted_at, superseded_count, hmrc_correlation_id
    `;
    await recordSubmissionOutcome({
      intentId: started.intentId,
      attemptId: started.attemptId,
      operationId: started.operationId,
      status: "accepted",
      outcomeCategory: "accepted",
      httpStatus: 204,
      hmrcCorrelationId: correlationId,
      authorityResponse: { accepted: true, correlationId },
    }).catch(() => {});
    return c.json(
      {
        receipt: toReceipt(row),
        deliveryOutcome: "accepted",
        intentId: started.intentId,
        attemptId: started.attemptId,
        revisionNumber: started.revisionNumber,
        priorIntentId: started.priorIntentId,
      },
      201
    );
  } catch (e) {
    console.error(
      `receipt write failed AFTER successful HMRC submission: entity=${entity.id} business=${businessId} taxYear=${taxYear} quarter=${quarterIndex} periodEnd=${quarter.periodEnd} correlationId=${correlationId ?? "none"} — ${(e as Error).message}`
    );
    await recordSubmissionOutcome({
      intentId: started.intentId,
      attemptId: started.attemptId,
      operationId: started.operationId,
      status: "accepted_unrecorded",
      outcomeCategory: "accepted_unrecorded",
      httpStatus: 204,
      hmrcCorrelationId: correlationId,
      authorityResponse: { accepted: true, correlationId },
      errorCode: "receipt_write_failed",
      errorMessage: (e as Error).message,
    }).catch(() => {});
    return c.json(
      {
        error: "receipt_write_failed",
        deliveryOutcome: "accepted_unrecorded",
        intentId: started.intentId,
        attemptId: started.attemptId,
        revisionNumber: started.revisionNumber,
        message:
          "HMRC accepted the submission but we could not record the receipt — do not resubmit blindly; refresh to check.",
        hmrcCorrelationId: correlationId,
      },
      500
    );
  }
});

// ---------------------------------------------------------------------------
// GET /:id/receipts — newest first.
// ---------------------------------------------------------------------------
itsaSubmit.get("/:id/receipts", async (c) => {
  const entity = c.get("itsaEntity");
  const rows = await sql`
    select id, tax_year, quarter_index, period_end, business_id, type_of_business,
           submitted_at, superseded_count, hmrc_correlation_id
    from itsa_receipts where entity_id = ${entity.id}
    order by submitted_at desc
  `;
  return c.json({ receipts: rows.map(toReceipt) });
});

// ---------------------------------------------------------------------------
// GET /:id/revisions — immutable PG-08 history of approved ITSA revisions.
// ---------------------------------------------------------------------------
itsaSubmit.get("/:id/revisions", async (c) => {
  const entity = c.get("itsaEntity");
  const intents = await listSubmissionIntents(entity.id, "itsa");
  return c.json({ revisions: intents.map(toRevisionSummary) });
});

function toReceipt(row: Record<string, unknown>) {
  return {
    id: row.id,
    taxYear: row.tax_year,
    quarterIndex: row.quarter_index,
    periodEnd: row.period_end,
    businessId: row.business_id,
    typeOfBusiness: row.type_of_business,
    submittedAt: row.submitted_at,
    supersededCount: row.superseded_count,
    hmrcCorrelationId: row.hmrc_correlation_id ?? null,
  };
}

function toRevisionSummary(intent: SubmissionIntentRecord) {
  return {
    intentId: intent.id,
    priorIntentId: intent.prior_intent_id ?? null,
    revisionNumber: intent.revision_number,
    taxYear: intent.tax_year,
    quarterIndex: intent.quarter_index,
    periodEnd: intent.period_key,
    businessId: intent.business_id,
    typeOfBusiness: intent.type_of_business,
    payloadSha256: intent.payload_sha256,
    approvedPayload: intent.approved_payload,
    status: intent.status,
    hmrcCorrelationId: intent.hmrc_correlation_id ?? null,
    createdAt: intent.created_at,
    updatedAt: intent.updated_at,
  };
}
