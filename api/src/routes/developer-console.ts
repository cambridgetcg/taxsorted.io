// Self-service Developer Console routes (/v1/developer/*).
//
// Authentication boundary:
//   • Requires a full passkey browser session (`userId` set — recovery-code
//     sessions are explicitly rejected).
//   • Manages `api_workspaces` and `api_keys` via `api_workspace_members`.
//   • Workspace API keys never gain access to browser entities or HMRC grants.

import { randomBytes } from "node:crypto";
import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";
import { hashApiKey } from "../api-key.js";
import {
  ALL_API_COMPUTE_SCOPES,
  API_CREDIT_PACKS,
  API_PLANS,
  API_SCOPE_PRICING,
  currentPeriodYm,
  isApiPlanId,
  nextMonthResetIso,
  type ApiComputeScope,
} from "../api-billing.js";
import { sql } from "../db.js";
import {
  createStripeBillingPortalSession,
  createStripeCheckoutSession,
  createStripeCustomer,
  StripeApiError,
  type StripeConfig,
  type StripeFetch,
} from "../stripe.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const MAX_KEY_EXPIRY_DAYS = 400;
const ALLOWED_SCOPE_SET = new Set<string>(ALL_API_COMPUTE_SCOPES);

const CreateWorkspaceBody = z.object({
  name: z.string().trim().min(1).max(80),
  billingEmail: z.email().max(254).optional(),
}).strict();

const IssueKeyBody = z.object({
  name: z.string().trim().min(1).max(80),
  mode: z.enum(["test", "live"]),
  scopes: z.array(z.string()).min(1).max(16),
  expiresInDays: z.number().int().min(1).max(MAX_KEY_EXPIRY_DAYS).default(365),
}).strict();

const RotateKeyBody = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  expiresInDays: z.number().int().min(1).max(MAX_KEY_EXPIRY_DAYS).default(365),
}).strict();

const BillingSettingsBody = z.object({
  billingEmail: z.union([z.email().max(254), z.null()]).optional(),
  allowCreditFallback: z.boolean().optional(),
  monthlySpendCapPence: z.union([z.number().int().min(0).max(100_000_000), z.null()]).optional(),
}).strict();

const CheckoutBody = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("credits"),
    packId: z.enum(["credits_1000", "credits_2500", "credits_10000"]),
  }).strict(),
  z.object({
    kind: z.literal("subscription"),
    planId: z.enum(["builder", "scale"]),
    interval: z.enum(["month", "year"]),
  }).strict(),
]);

export interface DeveloperConsoleOptions {
  selfServiceKeysEnabled: boolean;
  appOrigin: string;
  stripe: StripeConfig;
  fetchImpl?: StripeFetch;
  now?: () => Date;
}

export function mintRawApiKey(mode: "test" | "live"): {
  rawKey: string;
  keyHash: string;
  keyPrefix: string;
} {
  const secret = randomBytes(32).toString("base64url");
  const rawKey = `ts_${mode}_${secret}`;
  return {
    rawKey,
    keyHash: hashApiKey(rawKey),
    keyPrefix: rawKey.slice(0, 16),
  };
}

function requirePasskeyUser(c: Context): { userId: string } | Response {
  const userId = c.get("userId");
  if (userId) return { userId };
  const accountId = c.get("accountId");
  if (accountId) {
    return c.json(
      {
        error: "recovery_session_insufficient",
        message:
          "Recovery-code sign-in cannot manage API workspaces or keys. Add or sign in with a passkey on /account first.",
      },
      403,
    );
  }
  return c.json(
    {
      error: "passkey_required",
      message: "Sign in with a passkey on /account to create or manage developer API workspaces.",
    },
    401,
  );
}

function normalizeScopes(input: string[]): ApiComputeScope[] | null {
  const unique = [...new Set(input.map((s) => s.trim()))].sort();
  if (unique.length === 0) return null;
  for (const s of unique) {
    if (!ALLOWED_SCOPE_SET.has(s)) return null;
  }
  return unique as ApiComputeScope[];
}

function expiresAtFromDays(now: Date, days: number): Date {
  return new Date(now.getTime() + days * 86_400_000);
}

async function assertWorkspaceMembership(workspaceId: string, userId: string) {
  if (!UUID_RE.test(workspaceId)) return null;
  const [workspace] = await sql`
    select
      w.id,
      w.name,
      w.status,
      w.plan,
      w.billing_email,
      w.stripe_customer_id,
      w.stripe_subscription_id,
      w.subscription_status,
      w.current_period_start,
      w.current_period_end,
      w.credit_balance_pence,
      w.allow_credit_fallback,
      w.monthly_spend_cap_pence,
      w.created_at,
      m.role
    from api_workspaces w
    join api_workspace_members m on m.workspace_id = w.id
    where w.id = ${workspaceId}
      and m.user_id = ${userId}
    limit 1
  `;
  return workspace ?? null;
}

export function createDeveloperConsoleRoutes(options: DeveloperConsoleOptions) {
  const routes = new Hono();
  const nowFn = options.now ?? (() => new Date());
  const appOrigin = options.appOrigin.replace(/\/+$/u, "");

  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });

  // List workspaces owned by the signed-in passkey user, plus safe key metadata,
  // aggregate monthly usage and recent key-lifecycle audit events.
  routes.get("/workspaces", async (c) => {
    const auth = requirePasskeyUser(c);
    if (auth instanceof Response) return auth;

    const now = nowFn();
    const periodYm = currentPeriodYm(now);

    const workspaces = await sql`
      select
        w.id,
        w.name,
        w.status,
        w.plan,
        w.billing_email,
        w.stripe_customer_id,
        w.subscription_status,
        w.current_period_start,
        w.current_period_end,
        w.credit_balance_pence,
        w.allow_credit_fallback,
        w.monthly_spend_cap_pence,
        w.created_at,
        m.role
      from api_workspaces w
      join api_workspace_members m on m.workspace_id = w.id
      where m.user_id = ${auth.userId}
      order by w.created_at desc
    `;

    const workspaceIds = workspaces.map((w) => w.id as string);
    const keys = workspaceIds.length
      ? await sql`
          select id, workspace_id, name, mode, key_prefix, scopes, expires_at, revoked_at, created_at
          from api_keys
          where workspace_id = any(${workspaceIds})
          order by created_at desc
        `
      : [];
    const usageRows = workspaceIds.length
      ? await sql`
          select workspace_id, mode, scope, billable_calls, non_billable_calls
          from api_usage_monthly
          where workspace_id = any(${workspaceIds})
            and period_ym = ${periodYm}
        `
      : [];
    const auditRows = workspaceIds.length
      ? await sql`
          select id, workspace_id, key_id, actor_kind, event_type, metadata, created_at
          from api_key_audit_events
          where workspace_id = any(${workspaceIds})
          order by created_at desc
          limit 50
        `
      : [];

    const payload = workspaces.map((w) => {
      const wsId = w.id as string;
      const planId = isApiPlanId(w.plan) ? w.plan : "sandbox";
      const planDef = API_PLANS[planId];
      const wsUsage = usageRows.filter((u) => u.workspace_id === wsId);
      const liveUsed = wsUsage
        .filter((u) => u.mode === "live")
        .reduce((acc, u) => acc + Number(u.billable_calls ?? 0), 0);
      const testUsed = wsUsage
        .filter((u) => u.mode === "test")
        .reduce((acc, u) => acc + Number(u.billable_calls ?? 0), 0);

      return {
        id: wsId,
        name: w.name as string,
        role: w.role as string,
        status: w.status as string,
        plan: planId,
        planLabel: planDef.label,
        billingEmail: (w.billing_email as string | null) ?? null,
        hasBillingCustomer: Boolean(w.stripe_customer_id),
        subscriptionStatus: (w.subscription_status as string | null) ?? null,
        currentPeriodEnd: w.current_period_end
          ? new Date(w.current_period_end as string | Date).toISOString()
          : null,
        creditBalancePence: Number(w.credit_balance_pence ?? 0),
        allowCreditFallback: Boolean(w.allow_credit_fallback ?? false),
        monthlySpendCapPence:
          w.monthly_spend_cap_pence === null || w.monthly_spend_cap_pence === undefined
            ? null
            : Number(w.monthly_spend_cap_pence),
        createdAt: new Date(w.created_at as string | Date).toISOString(),
        usage: {
          periodYm,
          resetsAt: nextMonthResetIso(now),
          liveBillableCalls: liveUsed,
          liveMonthlyLimit: planDef.monthlyLiveIncluded,
          testBillableCalls: testUsed,
          testMonthlyLimit: planDef.monthlyTestIncluded,
          rateLimitPerMinute: planDef.rateLimitPerMinute,
          byScope: wsUsage.map((u) => ({
            mode: u.mode as "test" | "live",
            scope: u.scope as string,
            billableCalls: Number(u.billable_calls ?? 0),
            nonBillableCalls: Number(u.non_billable_calls ?? 0),
          })),
        },
        keys: keys
          .filter((k) => k.workspace_id === wsId)
          .map((k) => ({
            id: k.id as string,
            name: k.name as string,
            mode: k.mode as "test" | "live",
            prefix: k.key_prefix as string,
            scopes: Array.isArray(k.scopes) ? [...(k.scopes as string[])].sort() : [],
            expiresAt: k.expires_at ? new Date(k.expires_at as string | Date).toISOString() : null,
            revokedAt: k.revoked_at ? new Date(k.revoked_at as string | Date).toISOString() : null,
            createdAt: new Date(k.created_at as string | Date).toISOString(),
          })),
        recentAuditEvents: auditRows
          .filter((e) => e.workspace_id === wsId)
          .slice(0, 12)
          .map((e) => ({
            id: e.id as string,
            keyId: (e.key_id as string | null) ?? null,
            actorKind: e.actor_kind as string,
            eventType: e.event_type as string,
            metadata: (e.metadata as Record<string, unknown>) ?? {},
            createdAt: new Date(e.created_at as string | Date).toISOString(),
          })),
      };
    });

    return c.json({
      selfServiceKeysEnabled: options.selfServiceKeysEnabled,
      stripeBillingEnabled: options.stripe.enabled,
      plans: Object.values(API_PLANS),
      scopePricing: Object.values(API_SCOPE_PRICING),
      creditPacks: API_CREDIT_PACKS,
      workspaces: payload,
    });
  });

  // Create a sandbox workspace and immediately mint one test + one live key.
  routes.post("/workspaces", async (c) => {
    const auth = requirePasskeyUser(c);
    if (auth instanceof Response) return auth;
    if (!options.selfServiceKeysEnabled) {
      return c.json(
        {
          error: "self_service_disabled",
          message: "Self-service API workspace creation is currently closed by configuration.",
        },
        503,
      );
    }

    const parsed = CreateWorkspaceBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(
        {
          error: "invalid_request",
          message: "Provide a workspace name (1–80 characters) and an optional valid billing email.",
        },
        400,
      );
    }

    const now = nowFn();
    const expiresAt = expiresAtFromDays(now, 365);
    const testKey = mintRawApiKey("test");
    const liveKey = mintRawApiKey("live");
    const defaultScopes = [...ALL_API_COMPUTE_SCOPES];

    const created = await sql.begin(async (tx) => {
      const q = tx as unknown as typeof sql;
      const [ws] = await q`
        insert into api_workspaces (name, status, plan, billing_email)
        values (${parsed.data.name}, 'active', 'sandbox', ${parsed.data.billingEmail ?? null})
        returning id, name, plan, billing_email, created_at
      `;
      const workspaceId = ws.id as string;

      await q`
        insert into api_workspace_members (workspace_id, user_id, role)
        values (${workspaceId}, ${auth.userId}, 'owner')
      `;

      const [testRow] = await q`
        insert into api_keys (workspace_id, name, mode, key_hash, key_prefix, scopes, expires_at)
        values (
          ${workspaceId},
          'Default test key',
          'test',
          ${testKey.keyHash},
          ${testKey.keyPrefix},
          ${defaultScopes},
          ${expiresAt}
        )
        returning id, name, mode, key_prefix, scopes, expires_at, created_at
      `;

      const [liveRow] = await q`
        insert into api_keys (workspace_id, name, mode, key_hash, key_prefix, scopes, expires_at)
        values (
          ${workspaceId},
          'Default live key',
          'live',
          ${liveKey.keyHash},
          ${liveKey.keyPrefix},
          ${defaultScopes},
          ${expiresAt}
        )
        returning id, name, mode, key_prefix, scopes, expires_at, created_at
      `;

      await q`
        insert into api_key_audit_events (workspace_id, key_id, actor_kind, actor_ref, event_type, metadata)
        values
          (${workspaceId}, null, 'passkey_user', ${auth.userId}, 'workspace_created', ${JSON.stringify({ plan: "sandbox" })}::jsonb),
          (${workspaceId}, ${testRow.id}, 'passkey_user', ${auth.userId}, 'key_issued', ${JSON.stringify({ mode: "test", prefix: testKey.keyPrefix })}::jsonb),
          (${workspaceId}, ${liveRow.id}, 'passkey_user', ${auth.userId}, 'key_issued', ${JSON.stringify({ mode: "live", prefix: liveKey.keyPrefix })}::jsonb)
      `;

      return { ws, testRow, liveRow };
    });

    return c.json(
      {
        workspace: {
          id: created.ws.id as string,
          name: created.ws.name as string,
          plan: "sandbox" as const,
          billingEmail: (created.ws.billing_email as string | null) ?? null,
          createdAt: new Date(created.ws.created_at as string | Date).toISOString(),
        },
        issuedKeys: [
          {
            id: created.testRow.id as string,
            name: created.testRow.name as string,
            mode: "test" as const,
            prefix: testKey.keyPrefix,
            scopes: defaultScopes,
            expiresAt: expiresAt.toISOString(),
            plaintextKey: testKey.rawKey,
          },
          {
            id: created.liveRow.id as string,
            name: created.liveRow.name as string,
            mode: "live" as const,
            prefix: liveKey.keyPrefix,
            scopes: defaultScopes,
            expiresAt: expiresAt.toISOString(),
            plaintextKey: liveKey.rawKey,
          },
        ],
        notice:
          "Copy both API keys now. TaxSorted stores only their SHA-256 digests and will never show the plaintext values again.",
      },
      201,
    );
  });

  // Issue an additional scoped key with finite expiry (<= 400 days).
  routes.post("/workspaces/:workspaceId/keys", async (c) => {
    const auth = requirePasskeyUser(c);
    if (auth instanceof Response) return auth;
    const workspace = await assertWorkspaceMembership(c.req.param("workspaceId"), auth.userId);
    if (!workspace) {
      return c.json({ error: "workspace_not_found", message: "Workspace not found." }, 404);
    }

    const parsed = IssueKeyBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(
        {
          error: "invalid_request",
          message: "Provide a key name, mode (test or live), allowed scopes and expiresInDays (1–400).",
        },
        400,
      );
    }
    const scopes = normalizeScopes(parsed.data.scopes);
    if (!scopes) {
      return c.json(
        {
          error: "invalid_scopes",
          message: `Allowed scopes are: ${ALL_API_COMPUTE_SCOPES.join(", ")}.`,
        },
        400,
      );
    }

    const minted = mintRawApiKey(parsed.data.mode);
    const expiresAt = expiresAtFromDays(nowFn(), parsed.data.expiresInDays);
    const workspaceId = workspace.id as string;

    const keyRow = await sql.begin(async (tx) => {
      const q = tx as unknown as typeof sql;
      const [row] = await q`
        insert into api_keys (workspace_id, name, mode, key_hash, key_prefix, scopes, expires_at)
        values (
          ${workspaceId},
          ${parsed.data.name},
          ${parsed.data.mode},
          ${minted.keyHash},
          ${minted.keyPrefix},
          ${scopes},
          ${expiresAt}
        )
        returning id, name, mode, key_prefix, scopes, expires_at, created_at
      `;
      await q`
        insert into api_key_audit_events (workspace_id, key_id, actor_kind, actor_ref, event_type, metadata)
        values (
          ${workspaceId},
          ${row.id},
          'passkey_user',
          ${auth.userId},
          'key_issued',
          ${JSON.stringify({ mode: parsed.data.mode, prefix: minted.keyPrefix, scopes })}::jsonb
        )
      `;
      return row;
    });

    return c.json(
      {
        key: {
          id: keyRow.id as string,
          name: keyRow.name as string,
          mode: parsed.data.mode,
          prefix: minted.keyPrefix,
          scopes,
          expiresAt: expiresAt.toISOString(),
          plaintextKey: minted.rawKey,
        },
        notice: "Copy this key now. It cannot be shown again.",
      },
      201,
    );
  });

  // Create an overlapping replacement key for zero-downtime rotation.
  routes.post("/workspaces/:workspaceId/keys/:keyId/rotate", async (c) => {
    const auth = requirePasskeyUser(c);
    if (auth instanceof Response) return auth;
    const workspace = await assertWorkspaceMembership(c.req.param("workspaceId"), auth.userId);
    if (!workspace) {
      return c.json({ error: "workspace_not_found", message: "Workspace not found." }, 404);
    }
    const oldKeyId = c.req.param("keyId");
    if (!UUID_RE.test(oldKeyId)) {
      return c.json({ error: "key_not_found", message: "Key not found." }, 404);
    }

    const parsed = RotateKeyBody.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) {
      return c.json({ error: "invalid_request", message: "Invalid rotation parameters." }, 400);
    }

    const workspaceId = workspace.id as string;
    const [oldKey] = await sql`
      select id, name, mode, key_prefix, scopes, revoked_at
      from api_keys
      where id = ${oldKeyId} and workspace_id = ${workspaceId}
      limit 1
    `;
    if (!oldKey || oldKey.revoked_at !== null) {
      return c.json({ error: "key_not_found", message: "Active key not found." }, 404);
    }

    const mode = oldKey.mode as "test" | "live";
    const scopes = Array.isArray(oldKey.scopes) ? (oldKey.scopes as string[]) : [];
    const minted = mintRawApiKey(mode);
    const expiresAt = expiresAtFromDays(nowFn(), parsed.data.expiresInDays);
    const replacementName = parsed.data.name ?? `${oldKey.name as string} (rotated)`;

    const newRow = await sql.begin(async (tx) => {
      const q = tx as unknown as typeof sql;
      const [row] = await q`
        insert into api_keys (workspace_id, name, mode, key_hash, key_prefix, scopes, expires_at)
        values (
          ${workspaceId},
          ${replacementName},
          ${mode},
          ${minted.keyHash},
          ${minted.keyPrefix},
          ${scopes},
          ${expiresAt}
        )
        returning id, name, mode, key_prefix, scopes, expires_at, created_at
      `;
      await q`
        insert into api_key_audit_events (workspace_id, key_id, actor_kind, actor_ref, event_type, metadata)
        values (
          ${workspaceId},
          ${row.id},
          'passkey_user',
          ${auth.userId},
          'key_rotated',
          ${JSON.stringify({ replacedKeyId: oldKeyId, replacedPrefix: oldKey.key_prefix, newPrefix: minted.keyPrefix })}::jsonb
        )
      `;
      return row;
    });

    return c.json(
      {
        key: {
          id: newRow.id as string,
          name: newRow.name as string,
          mode,
          prefix: minted.keyPrefix,
          scopes,
          expiresAt: expiresAt.toISOString(),
          plaintextKey: minted.rawKey,
        },
        replacesKeyId: oldKeyId,
        notice:
          "Both keys are active now for zero-downtime rollout. Move callers to the new key, then revoke the old key.",
      },
      201,
    );
  });

  // Immediately revoke a workspace key.
  routes.delete("/workspaces/:workspaceId/keys/:keyId", async (c) => {
    const auth = requirePasskeyUser(c);
    if (auth instanceof Response) return auth;
    const workspace = await assertWorkspaceMembership(c.req.param("workspaceId"), auth.userId);
    if (!workspace) {
      return c.json({ error: "workspace_not_found", message: "Workspace not found." }, 404);
    }
    const keyId = c.req.param("keyId");
    if (!UUID_RE.test(keyId)) {
      return c.json({ error: "key_not_found", message: "Key not found." }, 404);
    }

    const workspaceId = workspace.id as string;
    const revoked = await sql.begin(async (tx) => {
      const q = tx as unknown as typeof sql;
      const [row] = await q`
        update api_keys
        set revoked_at = now()
        where id = ${keyId}
          and workspace_id = ${workspaceId}
          and revoked_at is null
        returning id, key_prefix, revoked_at
      `;
      if (!row) return null;
      await q`
        insert into api_key_audit_events (workspace_id, key_id, actor_kind, actor_ref, event_type, metadata)
        values (
          ${workspaceId},
          ${row.id},
          'passkey_user',
          ${auth.userId},
          'key_revoked',
          ${JSON.stringify({ prefix: row.key_prefix })}::jsonb
        )
      `;
      return row;
    });

    if (!revoked) {
      return c.json({ error: "key_not_found", message: "Active key not found." }, 404);
    }
    return c.json({
      revoked: true,
      keyId: revoked.id as string,
      prefix: revoked.key_prefix as string,
      revokedAt: new Date(revoked.revoked_at as string | Date).toISOString(),
    });
  });

  // Update billing email, credit-fallback toggle or hard monthly spend cap.
  routes.patch("/workspaces/:workspaceId/billing-settings", async (c) => {
    const auth = requirePasskeyUser(c);
    if (auth instanceof Response) return auth;
    const workspace = await assertWorkspaceMembership(c.req.param("workspaceId"), auth.userId);
    if (!workspace) {
      return c.json({ error: "workspace_not_found", message: "Workspace not found." }, 404);
    }
    const parsed = BillingSettingsBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: "invalid_request", message: "Invalid billing settings payload." }, 400);
    }

    const workspaceId = workspace.id as string;
    const nextEmail =
      parsed.data.billingEmail !== undefined
        ? parsed.data.billingEmail
        : ((workspace.billing_email as string | null) ?? null);
    const nextFallback =
      parsed.data.allowCreditFallback !== undefined
        ? parsed.data.allowCreditFallback
        : Boolean(workspace.allow_credit_fallback);
    const nextCap =
      parsed.data.monthlySpendCapPence !== undefined
        ? parsed.data.monthlySpendCapPence
        : workspace.monthly_spend_cap_pence === null || workspace.monthly_spend_cap_pence === undefined
          ? null
          : Number(workspace.monthly_spend_cap_pence);

    await sql.begin(async (tx) => {
      const q = tx as unknown as typeof sql;
      await q`
        update api_workspaces
        set billing_email = ${nextEmail},
            allow_credit_fallback = ${nextFallback},
            monthly_spend_cap_pence = ${nextCap},
            updated_at = now()
        where id = ${workspaceId}
      `;
      await q`
        insert into api_key_audit_events (workspace_id, key_id, actor_kind, actor_ref, event_type, metadata)
        values (
          ${workspaceId},
          null,
          'passkey_user',
          ${auth.userId},
          'spend_cap_updated',
          ${JSON.stringify({ allowCreditFallback: nextFallback, monthlySpendCapPence: nextCap })}::jsonb
        )
      `;
    });

    return c.json({
      workspaceId,
      billingEmail: nextEmail,
      allowCreditFallback: nextFallback,
      monthlySpendCapPence: nextCap,
    });
  });

  // Start a Stripe Checkout session for prepaid credit packs or Builder/Scale plans.
  routes.post("/workspaces/:workspaceId/checkout", async (c) => {
    const auth = requirePasskeyUser(c);
    if (auth instanceof Response) return auth;
    const workspace = await assertWorkspaceMembership(c.req.param("workspaceId"), auth.userId);
    if (!workspace) {
      return c.json({ error: "workspace_not_found", message: "Workspace not found." }, 404);
    }
    if (!options.stripe.enabled) {
      return c.json(
        {
          error: "billing_not_configured",
          message:
            "Stripe checkout is not yet enabled on this server. Your free Developer Sandbox keys remain usable now (50 live + 250 test calls/month).",
        },
        503,
      );
    }

    const parsed = CheckoutBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: "invalid_request", message: "Choose a valid credit pack or subscription plan." }, 400);
    }

    const workspaceId = workspace.id as string;
    let customerId = (workspace.stripe_customer_id as string | null) ?? null;

    try {
      if (!customerId) {
        const customer = await createStripeCustomer({
          secretKey: options.stripe.secretKey,
          workspaceId,
          workspaceName: workspace.name as string,
          billingEmail: (workspace.billing_email as string | null) ?? null,
          fetchImpl: options.fetchImpl,
        });
        customerId = customer.id;
        await sql`
          update api_workspaces
          set stripe_customer_id = ${customerId}, updated_at = now()
          where id = ${workspaceId}
        `;
      }

      const idempotencyKey = `ts-co-${workspaceId}-${c.get("requestId") ?? nowFn().getTime()}`;
      const successUrl = `${appOrigin}/developers?checkout=success&workspace=${workspaceId}`;
      const cancelUrl = `${appOrigin}/developers?checkout=cancelled&workspace=${workspaceId}`;

      const checkout = parsed.data;
      if (checkout.kind === "credits") {
        const { packId } = checkout;
        const pack = API_CREDIT_PACKS.find((p) => p.id === packId)!;
        const priceIdMap = {
          credits_1000: options.stripe.prices.credits1000,
          credits_2500: options.stripe.prices.credits2500,
          credits_10000: options.stripe.prices.credits10000,
        };
        const session = await createStripeCheckoutSession({
          secretKey: options.stripe.secretKey,
          customerId,
          workspaceId,
          mode: "payment",
          priceId: priceIdMap[pack.id] || undefined,
          inlineCreditPack: { amountPence: pack.amountPence, label: pack.label, packId: pack.id },
          successUrl,
          cancelUrl,
          idempotencyKey,
          fetchImpl: options.fetchImpl,
        });
        return c.json({ sessionId: session.id, checkoutUrl: session.url });
      }

      const subPriceMap = {
        "builder:month": options.stripe.prices.builderMonthly,
        "builder:year": options.stripe.prices.builderAnnual,
        "scale:month": options.stripe.prices.scaleMonthly,
        "scale:year": options.stripe.prices.scaleAnnual,
      } as const;
      const priceId = subPriceMap[`${checkout.planId}:${checkout.interval}`];
      if (!priceId) {
        return c.json(
          {
            error: "plan_price_not_configured",
            message: "This subscription price ID is not configured in Stripe yet.",
          },
          503,
        );
      }

      const session = await createStripeCheckoutSession({
        secretKey: options.stripe.secretKey,
        customerId,
        workspaceId,
        mode: "subscription",
        priceId,
        planId: checkout.planId,
        successUrl,
        cancelUrl,
        idempotencyKey,
        fetchImpl: options.fetchImpl,
      });
      return c.json({ sessionId: session.id, checkoutUrl: session.url });
    } catch (error) {
      if (error instanceof StripeApiError) {
        return c.json(
          {
            error: "stripe_error",
            code: error.code,
            message: "Could not start Stripe Checkout right now. Please try again.",
          },
          502,
        );
      }
      throw error;
    }
  });

  // Open the Stripe Customer Portal for invoices, card updates and cancellation.
  routes.post("/workspaces/:workspaceId/billing-portal", async (c) => {
    const auth = requirePasskeyUser(c);
    if (auth instanceof Response) return auth;
    const workspace = await assertWorkspaceMembership(c.req.param("workspaceId"), auth.userId);
    if (!workspace) {
      return c.json({ error: "workspace_not_found", message: "Workspace not found." }, 404);
    }
    if (!options.stripe.enabled) {
      return c.json(
        {
          error: "billing_not_configured",
          message: "Stripe billing portal is not enabled on this server yet.",
        },
        503,
      );
    }
    const customerId = (workspace.stripe_customer_id as string | null) ?? null;
    if (!customerId) {
      return c.json(
        {
          error: "no_billing_customer",
          message: "This workspace has no Stripe billing history yet.",
        },
        400,
      );
    }

    try {
      const portal = await createStripeBillingPortalSession({
        secretKey: options.stripe.secretKey,
        customerId,
        returnUrl: `${appOrigin}/developers?workspace=${workspace.id as string}`,
        fetchImpl: options.fetchImpl,
      });
      return c.json({ portalUrl: portal.url });
    } catch (error) {
      if (error instanceof StripeApiError) {
        return c.json(
          {
            error: "stripe_error",
            code: error.code,
            message: "Could not open the Stripe Billing Portal right now.",
          },
          502,
        );
      }
      throw error;
    }
  });

  return routes;
}
