// PG-08: Durable submission intents, append-only attempts, honest outcome
// classification, blind-resend blocking on ambiguity, reconciliation against
// HMRC obligations, and immutable ITSA revision linkage.

import { afterEach, describe, expect, it, vi } from "vitest";

const KEY = "a".repeat(64);

afterEach(() => {
  vi.resetModules();
  vi.unstubAllEnvs();
  vi.doUnmock("../db.js");
  vi.doUnmock("../session.js");
  vi.doUnmock("../hmrc.js");
});

function sandboxEnv() {
  vi.stubEnv("HMRC_ENV", "sandbox");
  vi.stubEnv("HMRC_CLIENT_ID", "client-id");
  vi.stubEnv("HMRC_CLIENT_SECRET", "client-secret");
  vi.stubEnv("TOKEN_KEY", KEY);
}

function fakeSubmissionStoreDb() {
  const submissions: Array<Record<string, unknown>> = [];
  const itsaReceipts: Array<Record<string, unknown>> = [];
  const intents: Array<Record<string, unknown>> = [];
  const attempts: Array<Record<string, unknown>> = [];
  let nextSubId = 1;
  let nextReceiptId = 1;
  let nextIntentId = 1;
  let nextAttemptId = 1;
  const unwrap = (v: unknown) =>
    v && typeof v === "object" && "__json" in (v as Record<string, unknown>)
      ? (v as { __json: unknown }).__json
      : v;

  function sql(strings: TemplateStringsArray, ...values: unknown[]) {
    const text = strings.join("?").toLowerCase();

    if (text.includes("select") && text.includes("from submissions")) {
      const [entityId, periodKey] = values as string[];
      const row = submissions.find((s) => s.entity_id === entityId && s.period_key === periodKey);
      return Promise.resolve(row ? [{ receipt: row.receipt, submitted_at: row.submitted_at }] : []);
    }

    if (text.includes("insert into submissions")) {
      const [entityId, periodKey, hmrcEnv, payload, receipt, corrId] = values;
      const existing = submissions.find(
        (s) => s.entity_id === entityId && s.period_key === periodKey,
      );
      if (existing) {
        if (text.includes("on conflict")) return Promise.resolve([]);
        const err = Object.assign(new Error("duplicate key"), { code: "23505" });
        return Promise.reject(err);
      }
      const row = {
        id: `sub-${nextSubId++}`,
        entity_id: entityId,
        period_key: periodKey,
        hmrc_env: hmrcEnv,
        payload: unwrap(payload),
        receipt: unwrap(receipt),
        correlation_id: corrId,
        submitted_at: new Date().toISOString(),
      };
      submissions.push(row);
      return Promise.resolve([row]);
    }

    if (text.includes("select * from hmrc_submission_intents") && text.includes("where id =")) {
      const [intentId, entityId, rail] = values as string[];
      const row = intents.find(
        (i) => i.id === intentId && i.entity_id === entityId && i.rail === rail,
      );
      return Promise.resolve(row ? [{ ...row }] : []);
    }

    if (
      text.includes("select * from hmrc_submission_intents") &&
      text.includes("order by created_at desc") &&
      !text.includes("period_key")
    ) {
      const [entityId, rail] = values as string[];
      return Promise.resolve(
        intents.filter((i) => i.entity_id === entityId && i.rail === rail).reverse(),
      );
    }

    if (text.includes("select * from hmrc_submission_intents") && text.includes("rail = 'vat'")) {
      const [entityId, hmrcEnv, periodKey] = values as string[];
      const live = new Set([
        "pending_send",
        "sending",
        "accepted",
        "delivery_unknown",
        "accepted_unrecorded",
      ]);
      const match = [...intents]
        .reverse()
        .find(
          (i) =>
            i.entity_id === entityId &&
            i.rail === "vat" &&
            i.hmrc_env === hmrcEnv &&
            i.period_key === periodKey &&
            live.has(String(i.status)),
        );
      return Promise.resolve(match ? [{ ...match }] : []);
    }

    if (text.includes("select * from hmrc_submission_intents") && text.includes("rail = 'itsa'")) {
      const [entityId, hmrcEnv, taxYear, periodEnd, businessId] = values as string[];
      const matching = intents
        .filter(
          (i) =>
            i.entity_id === entityId &&
            i.rail === "itsa" &&
            i.hmrc_env === hmrcEnv &&
            i.tax_year === taxYear &&
            i.period_key === periodEnd &&
            i.business_id === businessId,
        )
        .sort((a, b) => Number(b.revision_number) - Number(a.revision_number));
      return Promise.resolve(matching.length > 0 ? [{ ...matching[0] }] : []);
    }

    if (text.includes("insert into hmrc_submission_intents") && text.includes("'vat'")) {
      const [
        entityId,
        hmrcEnv,
        vrn,
        periodKey,
        approvedPayload,
        payloadSha256,
        clientReviewRevision,
        operationId,
        leaseExpiresAt,
      ] = values;
      const intent = {
        id: `intent-${nextIntentId++}`,
        entity_id: entityId,
        rail: "vat",
        hmrc_env: hmrcEnv,
        taxpayer_id: vrn,
        period_key: periodKey,
        tax_year: null,
        business_id: null,
        type_of_business: null,
        quarter_index: null,
        revision_number: 1,
        prior_intent_id: null,
        approved_payload: unwrap(approvedPayload),
        payload_sha256: payloadSha256,
        client_review_revision: clientReviewRevision,
        status: "sending",
        active_operation_id: operationId,
        operation_expires_at: leaseExpiresAt,
        hmrc_correlation_id: null,
        authority_response: null,
        failure_code: null,
        failure_message: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      intents.push(intent);
      return Promise.resolve([{ id: intent.id }]);
    }

    if (text.includes("insert into hmrc_submission_intents") && text.includes("'itsa'")) {
      const [
        entityId,
        hmrcEnv,
        nino,
        periodEnd,
        taxYear,
        businessId,
        typeOfBusiness,
        quarterIndex,
        revisionNumber,
        priorIntentId,
        approvedPayload,
        payloadSha256,
        operationId,
        leaseExpiresAt,
      ] = values;
      const intent = {
        id: `intent-${nextIntentId++}`,
        entity_id: entityId,
        rail: "itsa",
        hmrc_env: hmrcEnv,
        taxpayer_id: nino,
        period_key: periodEnd,
        tax_year: taxYear,
        business_id: businessId,
        type_of_business: typeOfBusiness,
        quarter_index: quarterIndex,
        revision_number: revisionNumber,
        prior_intent_id: priorIntentId,
        approved_payload: unwrap(approvedPayload),
        payload_sha256: payloadSha256,
        client_review_revision: null,
        status: "sending",
        active_operation_id: operationId,
        operation_expires_at: leaseExpiresAt,
        hmrc_correlation_id: null,
        authority_response: null,
        failure_code: null,
        failure_message: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      intents.push(intent);
      return Promise.resolve([{ id: intent.id }]);
    }

    if (text.includes("insert into hmrc_submission_attempts")) {
      const [intentId, operationId, requestPath] = values;
      const attempt = {
        id: `attempt-${nextAttemptId++}`,
        intent_id: intentId,
        attempt_number: 1,
        operation_id: operationId,
        status: "sending",
        request_path: requestPath,
      };
      attempts.push(attempt);
      return Promise.resolve([{ id: attempt.id }]);
    }

    if (text.includes("update hmrc_submission_attempts")) {
      const [status, outcomeCategory, httpStatus, corrId, authResp, errCode, errMsg, attemptId] =
        values;
      const attempt = attempts.find((a) => a.id === attemptId);
      if (attempt) {
        Object.assign(attempt, {
          status,
          outcome_category: outcomeCategory,
          http_status: httpStatus,
          hmrc_correlation_id: corrId,
          authority_response: unwrap(authResp),
          error_code: errCode,
          error_message: errMsg,
        });
      }
      return Promise.resolve([]);
    }

    if (text.includes("update hmrc_submission_intents") && text.includes("active_operation_id =")) {
      const [status, corrId, authResp, errCode, errMsg, intentId, operationId] = values;
      const intent = intents.find(
        (i) => i.id === intentId && i.active_operation_id === operationId,
      );
      if (intent) {
        Object.assign(intent, {
          status,
          active_operation_id: null,
          operation_expires_at: null,
          hmrc_correlation_id: corrId ?? intent.hmrc_correlation_id,
          authority_response: authResp !== null ? unwrap(authResp) : intent.authority_response,
          failure_code: errCode,
          failure_message: errMsg,
          updated_at: new Date().toISOString(),
        });
      }
      return Promise.resolve([]);
    }

    if (text.includes("update hmrc_submission_intents") && text.includes("status = 'accepted'")) {
      const [reconciledReceipt, intentId] = values;
      const intent = intents.find((i) => i.id === intentId);
      if (intent) {
        intent.status = "accepted";
        intent.authority_response = intent.authority_response ?? unwrap(reconciledReceipt);
        intent.failure_code = null;
        intent.failure_message = null;
      }
      return Promise.resolve([]);
    }

    if (text.includes("update hmrc_submission_intents") && text.includes("status = 'rejected'")) {
      const [intentId] = values;
      const intent = intents.find((i) => i.id === intentId);
      if (intent && intent.status === "delivery_unknown") {
        intent.status = "rejected";
        intent.failure_code = "reconciled_not_received";
      }
      return Promise.resolve([]);
    }

    if (text.includes("insert into itsa_receipts")) {
      const [entityId, taxYear, quarterIndex, periodEnd, businessId, typeOfBusiness, corrId, summary] =
        values;
      const row = {
        id: `receipt-${nextReceiptId++}`,
        entity_id: entityId,
        tax_year: taxYear,
        quarter_index: quarterIndex,
        period_end: periodEnd,
        business_id: businessId,
        type_of_business: typeOfBusiness,
        submitted_at: new Date().toISOString(),
        superseded_count: 0,
        hmrc_correlation_id: corrId,
        payload_summary: unwrap(summary),
      };
      itsaReceipts.push(row);
      return Promise.resolve([row]);
    }

    throw new Error(`fakeSubmissionStoreDb: unrecognized query — ${text}`);
  }
  sql.json = (v: unknown) => ({ __json: v });
  return { sql, submissions, itsaReceipts, intents, attempts };
}

function validVatBody() {
  return {
    periodKey: "24A1",
    vatDueSales: 1000.5,
    vatDueAcquisitions: 0,
    totalVatDue: 1000.5,
    vatReclaimedCurrPeriod: 500.25,
    netVatDue: 500.25,
    totalValueSalesExVAT: 5000,
    totalValuePurchasesExVAT: 2500,
    totalValueGoodsSuppliedExVAT: 0,
    totalAcquisitionsExVAT: 0,
    finalised: true,
  };
}

describe("PG-08 submission intent durability & honest outcomes", () => {
  it("hashes approved payloads deterministically regardless of key order and enforces valid transitions", async () => {
    const {
      hashCanonicalPayload,
      isValidIntentTransition,
      assertValidIntentTransition,
      classifyHmrcSubmissionError,
    } = await import("../hmrc-submission-store.js");
    const { HmrcError } = await import("../hmrc.js");

    expect(hashCanonicalPayload({ b: 2, a: 1 })).toBe(hashCanonicalPayload({ a: 1, b: 2 }));
    expect(isValidIntentTransition("sending", "delivery_unknown")).toBe(true);
    expect(isValidIntentTransition("delivery_unknown", "accepted")).toBe(true);
    expect(isValidIntentTransition("delivery_unknown", "rejected")).toBe(true);
    expect(isValidIntentTransition("accepted", "rejected")).toBe(false);
    expect(() => assertValidIntentTransition("accepted", "rejected")).toThrow(
      /Invalid submission intent transition/,
    );

    expect(classifyHmrcSubmissionError(new HmrcError(400, "bad request")).outcome).toBe(
      "proven_non_delivery",
    );
    expect(classifyHmrcSubmissionError(new HmrcError(503, "unavailable")).outcome).toBe(
      "delivery_unknown",
    );
    expect(classifyHmrcSubmissionError(new HmrcError(408, "timeout")).outcome).toBe(
      "delivery_unknown",
    );
    expect(classifyHmrcSubmissionError(new TypeError("fetch failed")).outcome).toBe(
      "delivery_unknown",
    );
  });

  it("blocks blind VAT resend after delivery_unknown until reconciled against HMRC obligations", async () => {
    sandboxEnv();
    const db = fakeSubmissionStoreDb();
    vi.doMock("../db.js", () => ({ sql: db.sql }));
    vi.doMock("../session.js", () => ({
      ownedEntity: vi.fn(async () => ({ id: "e1", vrn: "123456789" })),
    }));

    let callCount = 0;
    let obligationStatus: "O" | "F" = "O";
    vi.doMock("../hmrc.js", async () => {
      const actual = await vi.importActual<typeof import("../hmrc.js")>("../hmrc.js");
      return {
        ...actual,
        hmrcRequest: vi.fn(async (call: { path: string; method?: string }) => {
          callCount += 1;
          if (call.method === "POST" && callCount === 1) {
            // Ambiguous transport drop — HMRC may or may not have received the return.
            throw new Error("socket hang up");
          }
          if (call.path.includes("/obligations")) {
            return { obligations: [{ periodKey: "24A1", status: obligationStatus }] };
          }
          return { formBundleNumber: "123456789012", _correlationId: "corr-vat-2" };
        }),
      };
    });

    const { Hono } = await import("hono");
    const { vat } = await import("../routes/vat.js");
    const app = new Hono().route("/v1/vat", vat);

    // 1. First submit hits transport drop -> recorded as delivery_unknown before returning 502.
    const first = await app.request("/v1/vat/e1/returns", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-taxsorted-review-revision": "rev-7" },
      body: JSON.stringify(validVatBody()),
    });
    expect(first.status).toBe(502);
    const firstBody = (await first.json()) as {
      error: string;
      deliveryOutcome: string;
      intentId: string;
    };
    expect(firstBody.error).toBe("delivery_unknown");
    expect(firstBody.deliveryOutcome).toBe("delivery_unknown");
    expect(db.intents[0]?.status).toBe("delivery_unknown");
    expect(db.intents[0]?.client_review_revision).toBe("rev-7");

    // 2. Blind resend is BLOCKED (409 delivery_unknown) without touching HMRC again.
    const blindResend = await app.request("/v1/vat/e1/returns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(validVatBody()),
    });
    expect(blindResend.status).toBe(409);
    const blockedBody = (await blindResend.json()) as {
      error: string;
      deliveryOutcome: string;
      intentId: string;
    };
    expect(blockedBody.error).toBe("delivery_unknown");
    expect(blockedBody.intentId).toBe(firstBody.intentId);
    expect(callCount).toBe(1); // HMRC was NOT called a second time

    // 3. Reconcile against HMRC obligations showing 'O' (open) -> unlocks deliberate retry.
    const reconcile = await app.request(
      `/v1/vat/e1/submission-intents/${firstBody.intentId}/reconcile`,
      { method: "POST" },
    );
    expect(reconcile.status).toBe(200);
    expect(await reconcile.json()).toEqual({
      reconciled: true,
      status: "rejected",
      deliveryOutcome: "proven_non_delivery",
      retryAllowed: true,
      intentId: firstBody.intentId,
    });

    // 4. Deliberate retry now creates a fresh intent and succeeds.
    const retry = await app.request("/v1/vat/e1/returns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(validVatBody()),
    });
    expect(retry.status).toBe(201);
    const retryBody = (await retry.json()) as { filed: boolean; deliveryOutcome: string };
    expect(retryBody.filed).toBe(true);
    expect(retryBody.deliveryOutcome).toBe("accepted");
    expect(db.intents).toHaveLength(2);
  });

  it("links cumulative ITSA revisions immutably via revisionNumber and priorIntentId", async () => {
    sandboxEnv();
    const db = fakeSubmissionStoreDb();
    vi.doMock("../db.js", () => ({ sql: db.sql }));
    vi.doMock("../session.js", () => ({
      ownedEntity: vi.fn(async () => ({ id: "e1", nino: "AA123456A" })),
    }));
    vi.doMock("../hmrc.js", async () => {
      const actual = await vi.importActual<typeof import("../hmrc.js")>("../hmrc.js");
      return {
        ...actual,
        hmrcRequest: vi.fn(async () => ({ _correlationId: "corr-itsa-rev" })),
      };
    });

    const { Hono } = await import("hono");
    const { itsaSubmit } = await import("../routes/itsa-submit.js");
    const app = new Hono().route("/v1/itsa", itsaSubmit);

    const payload1 = {
      taxYear: "2026-27",
      businessId: "XAIS12345678910",
      typeOfBusiness: "self-employment",
      quarterIndex: 1,
      election: "standard",
      totals: { turnover: 100000 },
    };
    const r1 = await app.request("/v1/itsa/e1/quarterly-update", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload1),
    });
    expect(r1.status).toBe(201);
    const b1 = (await r1.json()) as { intentId: string; revisionNumber: number; priorIntentId: string | null };
    expect(b1.revisionNumber).toBe(1);
    expect(b1.priorIntentId).toBeNull();

    const r2 = await app.request("/v1/itsa/e1/quarterly-update", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload1, totals: { turnover: 150000 } }),
    });
    expect(r2.status).toBe(201);
    const b2 = (await r2.json()) as { intentId: string; revisionNumber: number; priorIntentId: string | null };
    expect(b2.revisionNumber).toBe(2);
    expect(b2.priorIntentId).toBe(b1.intentId);

    const revisionsRes = await app.request("/v1/itsa/e1/revisions");
    expect(revisionsRes.status).toBe(200);
    const revBody = (await revisionsRes.json()) as { revisions: Array<{ revisionNumber: number; priorIntentId: string | null }> };
    expect(revBody.revisions).toHaveLength(2);
  });
});
