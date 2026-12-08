// PG-07: HMRC grant lifecycle fencing, environment/taxpayer binding, and
// honest uncertain-revocation recording.

import { afterEach, describe, expect, it, vi } from "vitest";

const KEY = "a".repeat(64);

afterEach(() => {
  vi.resetModules();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.doUnmock("../db.js");
});

function sandboxEnv() {
  vi.stubEnv("HMRC_ENV", "sandbox");
  vi.stubEnv("HMRC_CLIENT_ID", "client-id");
  vi.stubEnv("HMRC_CLIENT_SECRET", "client-secret");
  vi.stubEnv("TOKEN_KEY", KEY);
}

interface ConnectionRow {
  id: string;
  entity_id: string;
  rail: string;
  hmrc_env: string;
  taxpayer_id: string | null;
  access_token_enc: string;
  refresh_token_enc: string;
  expires_at: Date;
  scope: string;
  connected_at: Date;
  grant_generation: number;
  lifecycle_state: string;
  operation_id: string | null;
  operation_kind: string | null;
  operation_expires_at: Date | null;
  updated_at: Date;
}

function fakeGrantDb() {
  const rows: ConnectionRow[] = [];
  const events: Array<Record<string, unknown>> = [];
  let nextGen = 2;

  function sql(strings: TemplateStringsArray, ...values: unknown[]) {
    const text = strings.join("?").toLowerCase();

    if (text.includes("insert into hmrc_connections")) {
      const [entityId, rail, hmrcEnv, taxpayerId, access, refresh, expiresAt, scope] = values as [
        string,
        string,
        string,
        string | null,
        string,
        string,
        Date,
        string,
      ];
      const existing = rows.find((r) => r.entity_id === entityId && r.rail === rail);
      const generation = nextGen++;
      const patch = {
        entity_id: entityId,
        rail,
        hmrc_env: hmrcEnv,
        taxpayer_id: taxpayerId ?? existing?.taxpayer_id ?? null,
        access_token_enc: access,
        refresh_token_enc: refresh,
        expires_at: expiresAt,
        scope,
        connected_at: new Date(),
        grant_generation: generation,
        lifecycle_state: "active",
        operation_id: null,
        operation_kind: null,
        operation_expires_at: null,
        updated_at: new Date(),
      };
      if (existing) Object.assign(existing, patch);
      else rows.push({ id: `conn-${rows.length + 1}`, ...patch });
      return Promise.resolve([{ grant_generation: generation, taxpayer_id: patch.taxpayer_id }]);
    }

    if (text.includes("insert into hmrc_grant_events")) {
      const [
        entityId,
        rail,
        hmrcEnv,
        taxpayerId,
        grantGeneration,
        eventType,
        operationId,
        revocationStatus,
        errorSummary,
      ] = values;
      events.push({
        entity_id: entityId,
        rail,
        hmrc_env: hmrcEnv,
        taxpayer_id: taxpayerId,
        grant_generation: grantGeneration,
        event_type: eventType,
        operation_id: operationId,
        revocation_status: revocationStatus,
        error_summary: errorSummary,
      });
      return Promise.resolve([]);
    }

    if (text.includes("select * from hmrc_connections") && text.includes("and rail")) {
      const [entityId, rail] = values as string[];
      const row = rows.find((r) => r.entity_id === entityId && r.rail === rail);
      return Promise.resolve(row ? [{ ...row }] : []);
    }

    if (text.includes("update hmrc_connections") && text.includes("lifecycle_state = 'disconnecting'")) {
      const [operationId, leaseExpiresAt, entityId, rail] = values as [string, Date, string, string];
      const row = rows.find((r) => r.entity_id === entityId && r.rail === rail);
      if (!row) return Promise.resolve([]);
      row.lifecycle_state = "disconnecting";
      row.grant_generation = nextGen++;
      row.operation_id = operationId;
      row.operation_kind = "disconnect";
      row.operation_expires_at = leaseExpiresAt;
      row.updated_at = new Date();
      return Promise.resolve([{ ...row }]);
    }

    if (text.includes("update hmrc_connections") && text.includes("operation_kind = 'refresh'")) {
      const [operationId, leaseExpiresAt, entityId, rail, hmrcEnv, startGen] = values as [
        string,
        Date,
        string,
        string,
        string,
        number,
      ];
      const now = Date.now();
      const row = rows.find(
        (r) =>
          r.entity_id === entityId &&
          r.rail === rail &&
          r.hmrc_env === hmrcEnv &&
          r.lifecycle_state === "active" &&
          r.grant_generation === startGen &&
          (r.operation_id === null ||
            (r.operation_expires_at !== null && r.operation_expires_at.getTime() <= now)),
      );
      if (!row) return Promise.resolve([]);
      row.operation_id = operationId;
      row.operation_kind = "refresh";
      row.operation_expires_at = leaseExpiresAt;
      row.updated_at = new Date();
      return Promise.resolve([{ ...row }]);
    }

    if (text.includes("update hmrc_connections") && text.includes("set access_token_enc")) {
      const [access, refresh, expiresAt, scope, entityId, rail, hmrcEnv, claimedGen, operationId] =
        values as [string, string, Date, string, string, string, string, number, string];
      const row = rows.find(
        (r) =>
          r.entity_id === entityId &&
          r.rail === rail &&
          r.hmrc_env === hmrcEnv &&
          r.lifecycle_state === "active" &&
          r.grant_generation === claimedGen &&
          r.operation_id === operationId,
      );
      if (!row) return Promise.resolve([]);
      row.access_token_enc = access;
      row.refresh_token_enc = refresh;
      row.expires_at = expiresAt;
      row.scope = scope;
      row.grant_generation = nextGen++;
      row.operation_id = null;
      row.operation_kind = null;
      row.operation_expires_at = null;
      row.updated_at = new Date();
      return Promise.resolve([{ grant_generation: row.grant_generation }]);
    }

    if (text.includes("update hmrc_connections") && text.includes("set operation_id = null")) {
      const [entityId, rail, claimedGen, operationId] = values as [string, string, number, string];
      const row = rows.find(
        (r) =>
          r.entity_id === entityId &&
          r.rail === rail &&
          r.grant_generation === claimedGen &&
          r.operation_id === operationId,
      );
      if (row) {
        row.operation_id = null;
        row.operation_kind = null;
        row.operation_expires_at = null;
      }
      return Promise.resolve([]);
    }

    if (text.includes("delete from hmrc_connections")) {
      const [entityId, rail, grantGen, operationId] = values as [string, string, number, string];
      const idx = rows.findIndex(
        (r) =>
          r.entity_id === entityId &&
          r.rail === rail &&
          r.grant_generation === grantGen &&
          r.operation_id === operationId,
      );
      if (idx >= 0) rows.splice(idx, 1);
      return Promise.resolve([]);
    }

    throw new Error(`fakeGrantDb: unrecognized query — ${text}`);
  }

  return { sql, rows, events };
}

describe("PG-07 HMRC grant lifecycle fencing", () => {
  it("fences a late token refresh against a concurrent disconnect without reviving the grant", async () => {
    sandboxEnv();
    const { sql, rows, events } = fakeGrantDb();
    vi.doMock("../db.js", () => ({ sql }));

    let resolveRefresh!: (res: Response) => void;
    const refreshInFlight = new Promise<Response>((resolve) => {
      resolveRefresh = resolve;
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string) => {
        if (input.includes("/oauth/token")) {
          return refreshInFlight;
        }
        if (input.includes("/oauth/revoke")) {
          return new Response(null, { status: 200 });
        }
        return new Response(JSON.stringify({ obligations: [] }), { status: 200 });
      }),
    );

    const { storeConnection, hmrcRequest, disconnectConnection, getConnection } = await import(
      "../hmrc.js"
    );

    await storeConnection(
      "e1",
      "vat",
      {
        access_token: "old-access",
        refresh_token: "old-refresh",
        expires_in: 10, // expiring immediately -> triggers refresh
        scope: "read:vat write:vat",
      },
      "123456789",
    );

    // Start refresh via hmrcRequest, then disconnect while token exchange is in flight.
    const requestPromise = hmrcRequest({
      entityId: "e1",
      rail: "vat",
      taxpayerId: "123456789",
      path: "/organisations/vat/123456789/obligations?status=O",
      fraud: {},
    });

    // Yield one tick so hmrcRequest claims the refresh lease and awaits fetch(/oauth/token).
    await new Promise((r) => setTimeout(r, 10));
    const disconnectResult = await disconnectConnection("e1", "vat");
    expect(disconnectResult.revocation).toBe("revoked");
    expect(rows).toHaveLength(0);

    // Now the stale refresh finishes — write-back must be fenced out cleanly.
    resolveRefresh(
      new Response(
        JSON.stringify({
          access_token: "stale-new-access",
          refresh_token: "stale-new-refresh",
          expires_in: 3600,
          scope: "read:vat write:vat",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    await expect(requestPromise).rejects.toThrow(/changed or disconnected during token refresh/i);
    expect(await getConnection("e1", "vat")).toBeNull();
    expect(rows).toHaveLength(0);
    expect(events.map((e) => e.event_type)).toContain("refresh_fenced");
    expect(events.map((e) => e.event_type)).toContain("disconnected");
  });

  it("records revocation_uncertain honestly when HMRC revoke fails", async () => {
    sandboxEnv();
    const { sql, rows, events } = fakeGrantDb();
    vi.doMock("../db.js", () => ({ sql }));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("upstream down", { status: 503 })),
    );

    const { storeConnection, disconnectConnection } = await import("../hmrc.js");
    await storeConnection(
      "e1",
      "vat",
      {
        access_token: "vat-access",
        refresh_token: "vat-refresh",
        expires_in: 3600,
        scope: "read:vat write:vat",
      },
      "123456789",
    );

    const result = await disconnectConnection("e1", "vat");
    expect(result.disconnected).toBe(true);
    expect(result.revocation).toBe("uncertain");
    expect(rows).toHaveLength(0);
    const uncertainEvent = events.find((e) => e.event_type === "revocation_uncertain");
    expect(uncertainEvent).toBeDefined();
    expect(uncertainEvent?.revocation_status).toBe("uncertain");
    expect(String(uncertainEvent?.error_summary)).toContain("http_503");
  });

  it("refuses to spend a grant whose taxpayer_id or hmrc_env does not match", async () => {
    sandboxEnv();
    const { sql, rows } = fakeGrantDb();
    vi.doMock("../db.js", () => ({ sql }));
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const { storeConnection, hmrcRequest } = await import("../hmrc.js");
    await storeConnection(
      "e1",
      "vat",
      {
        access_token: "vat-access",
        refresh_token: "vat-refresh",
        expires_in: 3600,
        scope: "read:vat write:vat",
      },
      "123456789",
    );

    // Wrong VRN fails closed before calling fetch.
    await expect(
      hmrcRequest({
        entityId: "e1",
        rail: "vat",
        taxpayerId: "999999999",
        path: "/organisations/vat/999999999/obligations?status=O",
        fraud: {},
      }),
    ).rejects.toThrow(/taxpayer identifier mismatch/i);

    // Wrong hmrc_env fails closed before calling fetch.
    rows[0].hmrc_env = "production";
    await expect(
      hmrcRequest({
        entityId: "e1",
        rail: "vat",
        taxpayerId: "123456789",
        path: "/organisations/vat/123456789/obligations?status=O",
        fraud: {},
      }),
    ).rejects.toThrow(/environment mismatch/i);

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
