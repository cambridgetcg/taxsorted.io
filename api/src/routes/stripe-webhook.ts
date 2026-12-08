// Stripe webhook handler (/v1/webhooks/stripe).
//
// Mounted OUTSIDE browser-session and Origin-guard middleware. Authenticated
// solely via raw-body HMAC-SHA256 `Stripe-Signature` verification and protected
// against retries via the `stripe_webhook_events` primary key.

import { Hono } from "hono";
import { isApiPlanId } from "../api-billing.js";
import { sql } from "../db.js";
import { verifyStripeWebhookSignature, type StripeConfig } from "../stripe.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

interface StripeEventPayload {
  id?: unknown;
  type?: unknown;
  data?: { object?: Record<string, unknown> };
}

function asIsoFromUnix(value: unknown): string | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  return new Date(value * 1000).toISOString();
}

function parseSubscriptionStatus(
  value: unknown,
): "active" | "past_due" | "canceled" | "incomplete" | "trialing" | null {
  if (
    value === "active" ||
    value === "past_due" ||
    value === "canceled" ||
    value === "incomplete" ||
    value === "trialing"
  ) {
    return value;
  }
  return null;
}

export interface StripeWebhookRouteOptions {
  stripe: StripeConfig;
  nowSeconds?: () => number;
}

export function createStripeWebhookRoutes(options: StripeWebhookRouteOptions) {
  const routes = new Hono();
  const nowSeconds = options.nowSeconds ?? (() => Math.floor(Date.now() / 1000));

  routes.post("/", async (c) => {
    c.header("Cache-Control", "no-store");
    if (!options.stripe.enabled) {
      return c.json(
        { error: "billing_not_configured", message: "Stripe webhook processing is not enabled." },
        503,
      );
    }

    const rawBody = await c.req.text();
    const signature = c.req.header("Stripe-Signature");
    const verified = verifyStripeWebhookSignature(
      rawBody,
      signature,
      options.stripe.webhookSecret,
      nowSeconds(),
    );
    if (!verified.ok) {
      return c.json(
        {
          error: "invalid_webhook_signature",
          reason: verified.reason,
          message: "Stripe webhook signature verification failed.",
        },
        400,
      );
    }

    let event: StripeEventPayload;
    try {
      event = JSON.parse(rawBody) as StripeEventPayload;
    } catch {
      return c.json({ error: "invalid_json", message: "Malformed Stripe event JSON." }, 400);
    }

    if (typeof event.id !== "string" || typeof event.type !== "string" || !event.data?.object) {
      return c.json({ error: "invalid_event", message: "Missing Stripe event id, type or object." }, 400);
    }

    const eventId = event.id;
    const eventType = event.type;
    const obj = event.data.object;
    const metadata = (typeof obj.metadata === "object" && obj.metadata !== null
      ? obj.metadata
      : {}) as Record<string, unknown>;
    const rawWorkspaceId = typeof metadata.workspace_id === "string" ? metadata.workspace_id : null;
    const workspaceIdFromMetadata =
      rawWorkspaceId && UUID_RE.test(rawWorkspaceId) ? rawWorkspaceId : null;
    const customerId = typeof obj.customer === "string" ? obj.customer : null;

    const outcome = await sql.begin(async (tx) => {
      const q = tx as unknown as typeof sql;

      // Resolve workspace either by metadata.workspace_id or by stripe_customer_id.
      let workspaceId = workspaceIdFromMetadata;
      if (!workspaceId && customerId) {
        const [ws] = await q`
          select id from api_workspaces where stripe_customer_id = ${customerId} limit 1
        `;
        workspaceId = (ws?.id as string | undefined) ?? null;
      }

      const [inserted] = await q`
        insert into stripe_webhook_events (stripe_event_id, event_type, workspace_id)
        values (${eventId}, ${eventType}, ${workspaceId})
        on conflict (stripe_event_id) do nothing
        returning stripe_event_id
      `;
      if (!inserted) {
        return { duplicate: true as const, handled: false };
      }

      if (!workspaceId) {
        return { duplicate: false as const, handled: false };
      }

      if (eventType === "checkout.session.completed") {
        const kind = metadata.kind;
        if (kind === "credit_topup" && obj.payment_status === "paid") {
          const creditPence = Number(metadata.credit_pence ?? obj.amount_total ?? 0);
          if (Number.isSafeInteger(creditPence) && creditPence > 0) {
            const [updated] = await q`
              update api_workspaces
              set credit_balance_pence = credit_balance_pence + ${creditPence},
                  plan = case when plan = 'sandbox' then 'payg' else plan end,
                  stripe_customer_id = coalesce(stripe_customer_id, ${customerId}),
                  updated_at = now()
              where id = ${workspaceId}
              returning credit_balance_pence, plan
            `;
            if (updated) {
              const balanceAfter = Number(updated.credit_balance_pence);
              await q`
                insert into api_credit_ledger (
                  workspace_id, delta_pence, balance_after_pence, kind, stripe_event_id
                )
                values (${workspaceId}, ${creditPence}, ${balanceAfter}, 'stripe_topup', ${eventId})
              `;
              await q`
                insert into api_key_audit_events (workspace_id, key_id, actor_kind, actor_ref, event_type, metadata)
                values (
                  ${workspaceId},
                  null,
                  'stripe_webhook',
                  ${eventId},
                  'credits_added',
                  ${JSON.stringify({ creditPence, balanceAfterPence: balanceAfter })}::jsonb
                )
              `;
              return { duplicate: false as const, handled: true };
            }
          }
        } else if (kind === "subscription") {
          const planId = metadata.plan_id;
          const subscriptionId = typeof obj.subscription === "string" ? obj.subscription : null;
          if (planId === "builder" || planId === "scale") {
            await q`
              update api_workspaces
              set plan = ${planId},
                  stripe_customer_id = coalesce(stripe_customer_id, ${customerId}),
                  stripe_subscription_id = coalesce(${subscriptionId}, stripe_subscription_id),
                  subscription_status = 'active',
                  updated_at = now()
              where id = ${workspaceId}
            `;
            await q`
              insert into api_key_audit_events (workspace_id, key_id, actor_kind, actor_ref, event_type, metadata)
              values (
                ${workspaceId},
                null,
                'stripe_webhook',
                ${eventId},
                'plan_changed',
                ${JSON.stringify({ plan: planId, subscriptionId })}::jsonb
              )
            `;
            return { duplicate: false as const, handled: true };
          }
        }
      } else if (eventType === "customer.subscription.updated") {
        const status = parseSubscriptionStatus(obj.status);
        const planId = isApiPlanId(metadata.plan_id) ? metadata.plan_id : null;
        const periodStart = asIsoFromUnix(obj.current_period_start);
        const periodEnd = asIsoFromUnix(obj.current_period_end);
        const subscriptionId = typeof obj.id === "string" ? obj.id : null;
        await q`
          update api_workspaces
          set plan = coalesce(${planId}, plan),
              stripe_subscription_id = coalesce(${subscriptionId}, stripe_subscription_id),
              subscription_status = coalesce(${status}, subscription_status),
              current_period_start = coalesce(${periodStart}::timestamptz, current_period_start),
              current_period_end = coalesce(${periodEnd}::timestamptz, current_period_end),
              updated_at = now()
          where id = ${workspaceId}
        `;
        return { duplicate: false as const, handled: true };
      } else if (eventType === "customer.subscription.deleted") {
        // Preserve any unused prepaid credits by stepping down to 'payg' when balance > 0.
        const [updated] = await q`
          update api_workspaces
          set plan = case when credit_balance_pence > 0 then 'payg' else 'sandbox' end,
              subscription_status = 'canceled',
              stripe_subscription_id = null,
              updated_at = now()
          where id = ${workspaceId}
          returning plan
        `;
        if (updated) {
          await q`
            insert into api_key_audit_events (workspace_id, key_id, actor_kind, actor_ref, event_type, metadata)
            values (
              ${workspaceId},
              null,
              'stripe_webhook',
              ${eventId},
              'plan_changed',
              ${JSON.stringify({ plan: updated.plan, reason: "subscription_deleted" })}::jsonb
            )
          `;
        }
        return { duplicate: false as const, handled: true };
      } else if (eventType === "invoice.payment_failed") {
        await q`
          update api_workspaces
          set subscription_status = 'past_due',
              updated_at = now()
          where id = ${workspaceId}
        `;
        return { duplicate: false as const, handled: true };
      }

      return { duplicate: false as const, handled: false };
    });

    return c.json({ received: true, ...outcome });
  });

  return routes;
}
