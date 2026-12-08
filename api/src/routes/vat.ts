// VAT through the rail: obligations and liabilities read straight from HMRC;
// returns are engine-validated, durably recorded as intents/attempts BEFORE
// any external call (PG-08), submitted once, and receipted forever.

import { Hono } from "hono";
import { z } from "zod";
import { validateVATReturnData, type VATReturnData } from "@taxsorted/engine/uk/vat";
import { sql } from "../db.js";
import { config } from "../config.js";
import { ownedEntity } from "../session.js";
import { fraudHeaders } from "../fraud.js";
import { hmrcRequest, HmrcError } from "../hmrc.js";
import { hmrcFail } from "../hmrc-fail.js";
import {
  beginVatSubmissionIntent,
  classifyHmrcSubmissionError,
  getSubmissionIntent,
  listSubmissionIntents,
  reconcileVatIntentFromObligation,
  recordSubmissionOutcome,
  type SubmissionIntentRecord,
} from "../hmrc-submission-store.js";

const SubmitReturn = z.object({
  periodKey: z.string().min(1).max(8),
  vatDueSales: z.number(),
  vatDueAcquisitions: z.number(),
  totalVatDue: z.number(),
  vatReclaimedCurrPeriod: z.number(),
  netVatDue: z.number(),
  totalValueSalesExVAT: z.number(),
  totalValuePurchasesExVAT: z.number(),
  totalValueGoodsSuppliedExVAT: z.number(),
  totalAcquisitionsExVAT: z.number(),
  finalised: z.literal(true, {
    error: "You must confirm the figures are final before filing.",
  }),
});

interface EntityRow {
  id: string;
  vrn: string;
}

declare module "hono" {
  interface ContextVariableMap {
    entity: EntityRow;
  }
}

export const vat = new Hono();

// Every route here acts on a session-owned, VRN-bearing entity.
vat.use("/:id/*", async (c, next) => {
  const entity = await ownedEntity(c, c.req.param("id"));
  if (!entity) return c.json({ error: "not_found" }, 404);
  if (!entity.vrn) return c.json({ error: "vrn_required" }, 422);
  c.set("entity", entity as EntityRow);
  await next();
});

vat.get("/:id/obligations", async (c) => {
  const entity = c.get("entity");
  const { from, to, status } = c.req.query();
  const params = new URLSearchParams();
  if (from && to) {
    params.set("from", from);
    params.set("to", to);
  } else {
    params.set("status", "O"); // default: what's open now
  }
  if (status) params.set("status", status);
  try {
    const data = await hmrcRequest<Record<string, unknown>>({
      entityId: entity.id,
      rail: "vat",
      taxpayerId: entity.vrn,
      path: `/organisations/vat/${entity.vrn}/obligations?${params}`,
      fraud: fraudHeaders(c),
      testScenario: c.req.header("gov-test-scenario"),
    });
    if (data) delete data._correlationId;
    return c.json(data ?? { obligations: [] });
  } catch (e) {
    return hmrcFail(c, e);
  }
});

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

vat.get("/:id/liabilities", async (c) => {
  const entity = c.get("entity");
  const { from, to } = c.req.query();
  if (!from || !to || !ISO_DATE.test(from) || !ISO_DATE.test(to)) {
    return c.json(
      { error: "from_and_to_required", message: "Give from and to as YYYY-MM-DD dates." },
      422
    );
  }
  const params = new URLSearchParams({ from, to });
  try {
    const data = await hmrcRequest<Record<string, unknown>>({
      entityId: entity.id,
      rail: "vat",
      taxpayerId: entity.vrn,
      path: `/organisations/vat/${entity.vrn}/liabilities?${params}`,
      fraud: fraudHeaders(c),
      testScenario: c.req.header("gov-test-scenario"),
    });
    if (data) delete data._correlationId;
    return c.json(data);
  } catch (e) {
    return hmrcFail(c, e);
  }
});

vat.get("/:id/submissions", async (c) => {
  const entity = c.get("entity");
  const rows = await sql`
    select id, period_key, hmrc_env, receipt, submitted_at
    from submissions where entity_id = ${entity.id}
    order by submitted_at desc
  `;
  return c.json({ submissions: rows });
});

function toIntentSummary(intent: SubmissionIntentRecord) {
  return {
    id: intent.id,
    periodKey: intent.period_key,
    hmrcEnv: intent.hmrc_env,
    taxpayerId: intent.taxpayer_id,
    payloadSha256: intent.payload_sha256,
    status: intent.status,
    hmrcCorrelationId: intent.hmrc_correlation_id ?? null,
    failureCode: intent.failure_code ?? null,
    failureMessage: intent.failure_message ?? null,
    createdAt: intent.created_at,
    updatedAt: intent.updated_at,
  };
}

vat.get("/:id/submission-intents", async (c) => {
  const entity = c.get("entity");
  const intents = await listSubmissionIntents(entity.id, "vat");
  return c.json({ intents: intents.map(toIntentSummary) });
});

vat.post("/:id/submission-intents/:intentId/reconcile", async (c) => {
  const entity = c.get("entity");
  const intent = await getSubmissionIntent(entity.id, c.req.param("intentId"), "vat");
  if (!intent) return c.json({ error: "not_found" }, 404);

  const body = (await c.req.json().catch(() => ({}))) as { from?: string; to?: string };
  const from = body.from ?? c.req.query("from");
  const to = body.to ?? c.req.query("to");
  if ((from || to) && (!from || !to || !ISO_DATE.test(from) || !ISO_DATE.test(to))) {
    return c.json(
      { error: "from_and_to_required", message: "Give from and to as YYYY-MM-DD dates." },
      422
    );
  }

  const params = new URLSearchParams();
  if (from && to) {
    params.set("from", from);
    params.set("to", to);
  } else {
    params.set("status", "O");
  }

  try {
    const data = await hmrcRequest<{
      obligations?: Array<{ periodKey?: string; status?: "O" | "F"; received?: string }>;
    }>({
      entityId: entity.id,
      rail: "vat",
      taxpayerId: entity.vrn,
      path: `/organisations/vat/${entity.vrn}/obligations?${params}`,
      fraud: fraudHeaders(c),
      testScenario: c.req.header("gov-test-scenario"),
    });
    const match = (data?.obligations ?? []).find((o) => o.periodKey === intent.period_key);
    const result = await reconcileVatIntentFromObligation({
      intent,
      obligationStatus: match?.status ?? null,
      receivedDate: match?.received ?? null,
    });
    return c.json(result);
  } catch (e) {
    return hmrcFail(c, e);
  }
});

vat.post("/:id/returns", async (c) => {
  const entity = c.get("entity");
  // Live HMRC needs a real account behind it — sandbox stays anonymous-capable.
  if (config.hmrc.env === "production" && !c.get("userId")) {
    return c.json(
      { error: "account_needed", message: "Sign in with a passkey to file for real." },
      403
    );
  }
  const parsed = SubmitReturn.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    return c.json(
      {
        error: "invalid_return",
        deliveryOutcome: "validation_failed",
        message: parsed.error.issues[0]?.message ?? "The return is not valid.",
        issues: parsed.error.issues,
      },
      422
    );
  }
  const data = parsed.data as VATReturnData;

  // One engine, one truth: the same pure validation the UI ran, re-run here.
  const verdict = validateVATReturnData(data);
  if (!verdict.valid) {
    return c.json(
      {
        error: "engine_rejected",
        deliveryOutcome: "validation_failed",
        message: verdict.errors[0]?.message ?? "The figures don't add up.",
        issues: verdict.errors,
      },
      422
    );
  }

  // A receipt is forever: one submission per period, ever.
  const [existing] = await sql`
    select receipt, submitted_at from submissions
    where entity_id = ${entity.id} and period_key = ${data.periodKey}
  `;
  if (existing) {
    return c.json(
      {
        error: "already_filed",
        deliveryOutcome: "already_filed",
        receipt: existing.receipt,
        submitted_at: existing.submitted_at,
      },
      409
    );
  }

  const requestPath = `/organisations/vat/${entity.vrn}/returns`;
  const clientReviewRevision = c.req.header("x-taxsorted-review-revision") ?? null;

  // PG-08: persist exact approved snapshot & active attempt BEFORE calling HMRC.
  const started = await beginVatSubmissionIntent({
    entityId: entity.id,
    hmrcEnv: config.hmrc.env,
    vrn: entity.vrn,
    periodKey: data.periodKey,
    approvedPayload: data,
    requestPath,
    clientReviewRevision,
  });

  if (started.kind === "conflict") {
    if (started.reason === "already_filed") {
      return c.json(
        {
          error: "already_filed",
          deliveryOutcome: "already_filed",
          intentId: started.intent.id,
          receipt: started.intent.authority_response ?? null,
          submitted_at: started.intent.updated_at,
        },
        409
      );
    }
    if (started.reason === "accepted_unrecorded") {
      return c.json(
        {
          error: "accepted_unrecorded",
          deliveryOutcome: "accepted_unrecorded",
          intentId: started.intent.id,
          hmrcCorrelationId: started.intent.hmrc_correlation_id ?? null,
          message:
            "HMRC accepted an earlier submission for this period but local receipt recording failed — reconcile rather than resubmitting.",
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
          hmrcCorrelationId: started.intent.hmrc_correlation_id ?? null,
          message:
            "A previous submission attempt for this period has an unknown delivery outcome — reconcile against HMRC obligations before retrying.",
        },
        409
      );
    }
    return c.json(
      {
        error: "submission_in_progress",
        deliveryOutcome: "delivery_unknown",
        intentId: started.intent.id,
        message: "A submission for this VAT period is already in progress.",
      },
      409
    );
  }

  let receipt: Record<string, unknown>;
  try {
    receipt = await hmrcRequest<Record<string, unknown>>({
      entityId: entity.id,
      rail: "vat",
      taxpayerId: entity.vrn,
      path: requestPath,
      method: "POST",
      body: data,
      fraud: fraudHeaders(c),
      testScenario: c.req.header("gov-test-scenario"),
    });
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
      });
    }
    return c.json(
      {
        error: "delivery_unknown",
        deliveryOutcome: "delivery_unknown",
        intentId: started.intentId,
        attemptId: started.attemptId,
        message:
          "Delivery to HMRC could not be confirmed — do not resubmit blindly; reconcile against HMRC obligations first.",
      },
      502
    );
  }

  const correlationId = (receipt?._correlationId as string) ?? null;
  if (receipt) delete receipt._correlationId;

  try {
    const [row] = await sql`
      insert into submissions (entity_id, period_key, hmrc_env, payload, receipt, correlation_id)
      values (${entity.id}, ${data.periodKey}, ${config.hmrc.env},
              ${sql.json(data as never)}, ${sql.json((receipt ?? {}) as never)}, ${correlationId})
      returning id, period_key, hmrc_env, receipt, submitted_at
    `;
    await recordSubmissionOutcome({
      intentId: started.intentId,
      attemptId: started.attemptId,
      operationId: started.operationId,
      status: "accepted",
      outcomeCategory: "accepted",
      httpStatus: 201,
      hmrcCorrelationId: correlationId,
      authorityResponse: receipt ?? {},
    }).catch(() => {});
    return c.json(
      {
        filed: true,
        submission: row,
        deliveryOutcome: "accepted",
        intentId: started.intentId,
        attemptId: started.attemptId,
      },
      201
    );
  } catch (e) {
    // A concurrent submit won the unique(entity_id, period_key) race; answer
    // with the receipt that exists.
    if ((e as { code?: string }).code === "23505") {
      await recordSubmissionOutcome({
        intentId: started.intentId,
        attemptId: started.attemptId,
        operationId: started.operationId,
        status: "accepted",
        outcomeCategory: "accepted",
        httpStatus: 201,
        hmrcCorrelationId: correlationId,
        authorityResponse: receipt ?? {},
      }).catch(() => {});
      const [won] = await sql`
        select receipt, submitted_at from submissions
        where entity_id = ${entity.id} and period_key = ${data.periodKey}
      `;
      return c.json(
        {
          error: "already_filed",
          deliveryOutcome: "already_filed",
          receipt: won?.receipt,
          submitted_at: won?.submitted_at,
        },
        409
      );
    }

    // Honest narrow window: HMRC accepted the VAT return, but our receipt
    // insert failed. Preserve correlationId in server logs, mark the durable
    // intent accepted_unrecorded, and never claim "Not filed".
    console.error(
      `vat receipt write failed AFTER successful HMRC submission: entity=${entity.id} periodKey=${data.periodKey} correlationId=${correlationId ?? "none"} — ${(e as Error).message}`
    );
    await recordSubmissionOutcome({
      intentId: started.intentId,
      attemptId: started.attemptId,
      operationId: started.operationId,
      status: "accepted_unrecorded",
      outcomeCategory: "accepted_unrecorded",
      httpStatus: 201,
      hmrcCorrelationId: correlationId,
      authorityResponse: receipt ?? {},
      errorCode: "receipt_write_failed",
      errorMessage: (e as Error).message,
    }).catch(() => {});
    return c.json(
      {
        error: "receipt_write_failed",
        deliveryOutcome: "accepted_unrecorded",
        intentId: started.intentId,
        attemptId: started.attemptId,
        hmrcCorrelationId: correlationId,
        message:
          "HMRC accepted the VAT return but we could not record the receipt — do not resubmit blindly; reconcile against HMRC obligations.",
      },
      500
    );
  }
});
