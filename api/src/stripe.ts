// Minimal, zero-dependency Stripe REST + HMAC-SHA256 webhook client.
// Keeps @taxsorted/api's production dependency audit clean while speaking
// Stripe's exact v1 signature and form-encoded REST contracts.

import { createHmac, timingSafeEqual } from "node:crypto";

const STRIPE_API_BASE = "https://api.stripe.com/v1";
const DEFAULT_TOLERANCE_SECONDS = 300;

export interface StripeConfig {
  readonly enabled: boolean;
  readonly secretKey: string;
  readonly webhookSecret: string;
  readonly prices: {
    readonly credits1000: string;
    readonly credits2500: string;
    readonly credits10000: string;
    readonly builderMonthly: string;
    readonly builderAnnual: string;
    readonly scaleMonthly: string;
    readonly scaleAnnual: string;
  };
}

export type StripeSignatureVerificationResult =
  | { ok: true; timestamp: number }
  | { ok: false; reason: "missing_header" | "malformed_header" | "timestamp_out_of_range" | "signature_mismatch" };

/**
 * Verify a Stripe `Stripe-Signature` header (`t=<unix>,v1=<hex>[,v1=<hex>]`)
 * against the exact raw UTF-8 request bytes using constant-time comparison.
 */
export function verifyStripeWebhookSignature(
  rawBody: string,
  signatureHeader: string | undefined,
  webhookSecret: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
  toleranceSeconds: number = DEFAULT_TOLERANCE_SECONDS,
): StripeSignatureVerificationResult {
  if (!signatureHeader || !webhookSecret) {
    return { ok: false, reason: "missing_header" };
  }
  const parts = signatureHeader.split(",").map((part) => part.trim()).filter(Boolean);
  let timestamp: number | null = null;
  const v1Signatures: string[] = [];

  for (const part of parts) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const key = part.slice(0, eq);
    const val = part.slice(eq + 1);
    if (key === "t" && /^\d+$/.test(val)) {
      timestamp = Number(val);
    } else if (key === "v1" && /^[0-9a-f]{64}$/i.test(val)) {
      v1Signatures.push(val.toLowerCase());
    }
  }

  if (timestamp === null || !Number.isSafeInteger(timestamp) || v1Signatures.length === 0) {
    return { ok: false, reason: "malformed_header" };
  }
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) {
    return { ok: false, reason: "timestamp_out_of_range" };
  }

  const expectedHex = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${rawBody}`, "utf8")
    .digest("hex");
  const expectedBuf = Buffer.from(expectedHex, "hex");

  for (const candidate of v1Signatures) {
    const candidateBuf = Buffer.from(candidate, "hex");
    if (candidateBuf.length === expectedBuf.length && timingSafeEqual(candidateBuf, expectedBuf)) {
      return { ok: true, timestamp };
    }
  }
  return { ok: false, reason: "signature_mismatch" };
}

/** Helper for deterministic tests to compute a valid Stripe-Signature header. */
export function signStripeTestPayload(
  rawBody: string,
  webhookSecret: string,
  timestampSeconds: number = Math.floor(Date.now() / 1000),
): string {
  const sig = createHmac("sha256", webhookSecret)
    .update(`${timestampSeconds}.${rawBody}`, "utf8")
    .digest("hex");
  return `t=${timestampSeconds},v1=${sig}`;
}

export class StripeApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "StripeApiError";
  }
}

export type StripeFetch = typeof fetch;

async function stripePost<T>(
  secretKey: string,
  path: string,
  params: Record<string, string>,
  idempotencyKey?: string,
  fetchImpl: StripeFetch = fetch,
): Promise<T> {
  const body = new URLSearchParams(params);
  const headers: Record<string, string> = {
    Authorization: `Bearer ${secretKey}`,
    "Content-Type": "application/x-www-form-urlencoded",
  };
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;

  const response = await fetchImpl(`${STRIPE_API_BASE}${path}`, {
    method: "POST",
    headers,
    body: body.toString(),
  });
  const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const errObj = (json.error ?? {}) as Record<string, unknown>;
    throw new StripeApiError(
      response.status,
      typeof errObj.code === "string" ? errObj.code : "stripe_request_failed",
      typeof errObj.message === "string"
        ? errObj.message
        : `Stripe returned HTTP ${response.status}`,
    );
  }
  return json as T;
}

export async function createStripeCustomer(params: {
  secretKey: string;
  workspaceId: string;
  workspaceName: string;
  billingEmail?: string | null;
  fetchImpl?: StripeFetch;
}): Promise<{ id: string }> {
  const form: Record<string, string> = {
    name: params.workspaceName,
    "metadata[workspace_id]": params.workspaceId,
    "metadata[product]": "taxsorted-agent-api",
  };
  if (params.billingEmail) form.email = params.billingEmail;
  return stripePost<{ id: string }>(
    params.secretKey,
    "/customers",
    form,
    `ts-customer-${params.workspaceId}`,
    params.fetchImpl,
  );
}

export async function createStripeCheckoutSession(params: {
  secretKey: string;
  customerId: string;
  workspaceId: string;
  mode: "payment" | "subscription";
  priceId?: string;
  inlineCreditPack?: { amountPence: number; label: string; packId: string };
  planId?: "builder" | "scale";
  successUrl: string;
  cancelUrl: string;
  idempotencyKey: string;
  fetchImpl?: StripeFetch;
}): Promise<{ id: string; url: string }> {
  const form: Record<string, string> = {
    customer: params.customerId,
    mode: params.mode,
    success_url: params.successUrl,
    cancel_url: params.cancelUrl,
    "metadata[workspace_id]": params.workspaceId,
    "line_items[0][quantity]": "1",
  };

  if (params.mode === "payment") {
    form["invoice_creation[enabled]"] = "true";
    form["metadata[kind]"] = "credit_topup";
    if (params.inlineCreditPack) {
      form["metadata[credit_pack_id]"] = params.inlineCreditPack.packId;
      form["metadata[credit_pence]"] = String(params.inlineCreditPack.amountPence);
    }
  } else if (params.planId) {
    form["metadata[kind]"] = "subscription";
    form["metadata[plan_id]"] = params.planId;
    form["subscription_data[metadata][workspace_id]"] = params.workspaceId;
    form["subscription_data[metadata][plan_id]"] = params.planId;
  }

  if (params.priceId) {
    form["line_items[0][price]"] = params.priceId;
  } else if (params.inlineCreditPack) {
    form["line_items[0][price_data][currency]"] = "gbp";
    form["line_items[0][price_data][unit_amount]"] = String(params.inlineCreditPack.amountPence);
    form["line_items[0][price_data][product_data][name]"] = params.inlineCreditPack.label;
  } else {
    throw new StripeApiError(400, "missing_price", "No Stripe price ID configured for this selection.");
  }

  return stripePost<{ id: string; url: string }>(
    params.secretKey,
    "/checkout/sessions",
    form,
    params.idempotencyKey,
    params.fetchImpl,
  );
}

export async function createStripeBillingPortalSession(params: {
  secretKey: string;
  customerId: string;
  returnUrl: string;
  fetchImpl?: StripeFetch;
}): Promise<{ id: string; url: string }> {
  return stripePost<{ id: string; url: string }>(
    params.secretKey,
    "/billing_portal/sessions",
    {
      customer: params.customerId,
      return_url: params.returnUrl,
    },
    undefined,
    params.fetchImpl,
  );
}
