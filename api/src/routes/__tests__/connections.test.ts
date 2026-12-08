// The three ledgered M2 blockers, pinned:
//   1. the VAT/ITSA collision — connecting one rail must never clobber the
//      other's tokens on the same entity;
//   2. NINO normalization at the PATCH boundary;
//   3. HMRC error scrubbing — sandbox shows detail, production hides it.
// db/session/network are faked in-memory, no real Postgres, mirroring the
// whole-module mock pattern already used in itsa.test.ts.

import { describe, it, expect, vi, afterEach } from "vitest";
import { HMRC_MODULE_LIST } from "@taxsorted/engine/uk/hmrc";

const KEY = "a".repeat(64);

afterEach(() => {
  vi.resetModules();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.doUnmock("../../db.js");
  vi.doUnmock("../../session.js");
  vi.doUnmock("../../hmrc.js");
});

function sandboxEnv() {
  vi.stubEnv("HMRC_ENV", "sandbox");
  vi.stubEnv("HMRC_CLIENT_ID", "id");
  vi.stubEnv("HMRC_CLIENT_SECRET", "secret");
  vi.stubEnv("TOKEN_KEY", KEY);
}

function productionEnv() {
  vi.stubEnv("HMRC_ENV", "production");
  vi.stubEnv("HMRC_CLIENT_ID", "id");
  vi.stubEnv("HMRC_CLIENT_SECRET", "secret");
  vi.stubEnv("TOKEN_KEY", KEY);
}

/** A tiny in-memory stand-in for postgres.js's `sql`, just enough surface for
    hmrc.ts's hmrc_connections queries: the rail-keyed upsert storeConnection
    issues, and the rail-scoped select getConnection issues. Not a general SQL
    engine — coupled to the exact shapes hmrc.ts emits, same spirit as the
    whole-module mocks elsewhere in this suite. */
function fakeConnectionsDb() {
  const rows: Record<string, unknown>[] = [];
  const events: Record<string, unknown>[] = [];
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
        taxpayer_id: taxpayerId ?? (existing?.taxpayer_id as string | null) ?? null,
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
      else rows.push({ id: `row-${rows.length + 1}`, ...patch });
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
    if (text.includes("select * from hmrc_connections") && text.includes("and rail")) {
      const [entityId, rail] = values as string[];
      const row = rows.find((r) => r.entity_id === entityId && r.rail === rail);
      return Promise.resolve(row ? [row] : []);
    }
    if (text.includes("select * from hmrc_connections")) {
      const [entityId] = values as string[];
      return Promise.resolve(rows.filter((r) => r.entity_id === entityId));
    }
    if (text.includes("delete from hmrc_connections")) {
      const [entityId, rail, grantGen, operationId] = values as [
        string,
        string,
        number | undefined,
        string | undefined,
      ];
      const index = rows.findIndex(
        (r) =>
          r.entity_id === entityId &&
          r.rail === rail &&
          (grantGen === undefined || r.grant_generation === grantGen) &&
          (operationId === undefined || r.operation_id === operationId),
      );
      if (index >= 0) rows.splice(index, 1);
      return Promise.resolve([]);
    }
    throw new Error(`fakeConnectionsDb: unrecognized query — ${text}`);
  }
  return { sql, rows, events };
}

describe("the VAT/ITSA collision regression", () => {
  it("storeConnection/getConnection: VAT then ITSA on the same entity — both survive with their own tokens", async () => {
    sandboxEnv();
    const { sql } = fakeConnectionsDb();
    vi.doMock("../../db.js", () => ({ sql }));
    const { storeConnection, getConnection } = await import("../../hmrc.js");
    const { decrypt } = await import("../../crypto.js");

    await storeConnection("e1", "vat", {
      access_token: "vat-access",
      refresh_token: "vat-refresh",
      expires_in: 3600,
      scope: "read:vat write:vat",
    });
    await storeConnection("e1", "itsa", {
      access_token: "itsa-access",
      refresh_token: "itsa-refresh",
      expires_in: 3600,
      scope: "read:self-assessment",
    });

    const vatConn = await getConnection("e1", "vat");
    const itsaConn = await getConnection("e1", "itsa");
    expect(vatConn).not.toBeNull();
    expect(itsaConn).not.toBeNull();
    // Distinct tokens on each row — the old on-conflict(entity_id) upsert
    // would have overwritten the VAT row with the ITSA tokens here.
    expect(decrypt(vatConn!.access_token_enc as string, KEY)).toBe("vat-access");
    expect(decrypt(itsaConn!.access_token_enc as string, KEY)).toBe("itsa-access");
    expect(vatConn!.scope).toBe("read:vat write:vat");
    expect(itsaConn!.scope).toBe("read:self-assessment");
  });

  it("connect.ts callback: VAT connect then ITSA connect on one entity through the real route", async () => {
    sandboxEnv();
    const { sql } = fakeConnectionsDb();
    vi.doMock("../../db.js", () => ({ sql }));
    vi.doMock("../../hmrc.js", async () => {
      const actual = await vi.importActual<typeof import("../../hmrc.js")>("../../hmrc.js");
      return {
        ...actual,
        // Mocked HMRC token exchange, per the brief — no real network.
        exchangeCode: vi.fn(async (code: string) => ({
          access_token: `${code}-access`,
          refresh_token: `${code}-refresh`,
          expires_in: 3600,
          scope: code === "vat-code" ? "read:vat write:vat" : "read:self-assessment",
        })),
      };
    });
    const { Hono } = await import("hono");
    const { connect } = await import("../connect.js");
    const { getConnection } = await import("../../hmrc.js");
    const { signState } = await import("../../crypto.js");
    const { decrypt } = await import("../../crypto.js");

    const app = new Hono();
    app.use("*", async (c, next) => {
      c.set("sessionId", "s1");
      await next();
    });
    app.route("/v1/hmrc", connect);

    const vatState = signState({ entityId: "e1", sessionId: "s1", rail: "vat" }, KEY);
    const vatRes = await app.request(
      `/v1/hmrc/callback?code=vat-code&state=${encodeURIComponent(vatState)}`,
      { redirect: "manual" }
    );
    expect(vatRes.status).toBe(302);

    const itsaState = signState({ entityId: "e1", sessionId: "s1", rail: "itsa" }, KEY);
    const itsaRes = await app.request(
      `/v1/hmrc/callback?code=itsa-code&state=${encodeURIComponent(itsaState)}`,
      { redirect: "manual" }
    );
    expect(itsaRes.status).toBe(302);

    const vatConn = await getConnection("e1", "vat");
    const itsaConn = await getConnection("e1", "itsa");
    expect(vatConn).not.toBeNull();
    expect(itsaConn).not.toBeNull();
    expect(decrypt(vatConn!.access_token_enc as string, KEY)).toBe("vat-code-access");
    expect(decrypt(itsaConn!.access_token_enc as string, KEY)).toBe("itsa-code-access");
  });
});

describe("rail-scoped disconnect", () => {
  async function connectedApp() {
    sandboxEnv();
    const database = fakeConnectionsDb();
    vi.doMock("../../db.js", () => ({ sql: database.sql }));
    vi.doMock("../../session.js", () => ({
      ownedEntity: vi.fn(async () => ({ id: "e1", vrn: "123456789", nino: "AA123456A" })),
    }));
    const fetchMock = vi.fn(
      async (_input: unknown, _init?: { body?: unknown }) =>
        new Response(null, { status: 200 })
    );
    vi.stubGlobal("fetch", fetchMock);

    const { storeConnection, getConnection } = await import("../../hmrc.js");
    await storeConnection("e1", "vat", {
      access_token: "vat-access",
      refresh_token: "vat-refresh",
      expires_in: 3600,
      scope: "read:vat write:vat",
    });
    await storeConnection("e1", "itsa", {
      access_token: "itsa-access",
      refresh_token: "itsa-refresh",
      expires_in: 3600,
      scope: "read:self-assessment write:self-assessment",
    });

    const { Hono } = await import("hono");
    const { connect } = await import("../connect.js");
    const app = new Hono().route("/v1/hmrc", connect);
    return { app, fetchMock, getConnection };
  }

  it("revokes and deletes only the requested Income Tax connection", async () => {
    const { app, fetchMock, getConnection } = await connectedApp();

    const response = await app.request("/v1/hmrc/connection/e1?rail=itsa", {
      method: "DELETE",
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ disconnected: true, rail: "itsa" });
    expect(await getConnection("e1", "vat")).not.toBeNull();
    expect(await getConnection("e1", "itsa")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const revokedTokens = fetchMock.mock.calls.map(([, init]) =>
      (init?.body as URLSearchParams).get("token")
    );
    expect(revokedTokens).toEqual(["itsa-access", "itsa-refresh"]);
  });

  it("defaults an old no-query disconnect request safely to VAT", async () => {
    const { app, fetchMock, getConnection } = await connectedApp();

    const response = await app.request("/v1/hmrc/connection/e1", { method: "DELETE" });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ disconnected: true, rail: "vat" });
    expect(await getConnection("e1", "vat")).toBeNull();
    expect(await getConnection("e1", "itsa")).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const revokedTokens = fetchMock.mock.calls.map(([, init]) =>
      (init?.body as URLSearchParams).get("token")
    );
    expect(revokedTokens).toEqual(["vat-access", "vat-refresh"]);
  });

  it("rejects an unknown explicit rail without revoking or deleting either module", async () => {
    const { app, fetchMock, getConnection } = await connectedApp();

    const response = await app.request("/v1/hmrc/connection/e1?rail=corporation-tax", {
      method: "DELETE",
    });

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      error: "invalid_rail",
      message: "rail must be 'vat' or 'itsa'.",
    });
    expect(await getConnection("e1", "vat")).not.toBeNull();
    expect(await getConnection("e1", "itsa")).not.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("GET /v1/hmrc/status", () => {
  it("publishes the typed HMRC module list alongside rail configuration", async () => {
    sandboxEnv();
    const { Hono } = await import("hono");
    const { connect } = await import("../connect.js");
    const app = new Hono().route("/v1/hmrc", connect);

    const response = await app.request("/v1/hmrc/status");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      configured: true,
      env: "sandbox",
      modules: HMRC_MODULE_LIST,
    });
  });
});

describe("NINO normalization at the PATCH boundary", () => {
  function fakeEntityDb(seed: {
    id: string;
    name: string;
    kind: string;
    vrn: string | null;
    nino: string | null;
  }) {
    const captured: unknown[] = [];
    function sql(strings: TemplateStringsArray, ...values: unknown[]) {
      const text = strings.join("?").toLowerCase();
      if (text.includes("update entities set")) {
        captured.push(...values);
        const [vrn, nino] = values as (string | null)[];
        return Promise.resolve([
          {
            id: seed.id,
            name: seed.name,
            kind: seed.kind,
            vrn: vrn ?? seed.vrn,
            nino: nino ?? seed.nino,
            created_at: "2026-01-01T00:00:00.000Z",
          },
        ]);
      }
      if (text.includes("select * from hmrc_connections")) return Promise.resolve([]);
      throw new Error(`fakeEntityDb: unrecognized query — ${text}`);
    }
    return { sql, captured };
  }

  it("lowercase-with-space nino is stored uppercase and space-stripped", async () => {
    sandboxEnv();
    const seed = { id: "e1", name: "Self Assessment", kind: "person", vrn: null, nino: null };
    const { sql, captured } = fakeEntityDb(seed);
    vi.doMock("../../db.js", () => ({ sql }));
    vi.doMock("../../session.js", () => ({ ownedEntity: vi.fn(async () => seed) }));

    const { Hono } = await import("hono");
    const { entities } = await import("../entities.js");
    const app = new Hono();
    app.use("*", async (c, next) => {
      c.set("sessionId", "s1");
      await next();
    });
    app.route("/v1/entities", entities);

    const res = await app.request("/v1/entities/e1", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nino: "px 524196d" }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { entity: { nino: string } };
    expect(body.entity.nino).toBe("PX524196D");
    // What actually reached the update statement, not just what came back.
    expect(captured[1]).toBe("PX524196D");
  });

  it("an already-clean nino round-trips unchanged", async () => {
    sandboxEnv();
    const seed = { id: "e1", name: "Self Assessment", kind: "person", vrn: null, nino: null };
    const { sql } = fakeEntityDb(seed);
    vi.doMock("../../db.js", () => ({ sql }));
    vi.doMock("../../session.js", () => ({ ownedEntity: vi.fn(async () => seed) }));

    const { Hono } = await import("hono");
    const { entities } = await import("../entities.js");
    const app = new Hono().route("/v1/entities", entities);

    const res = await app.request("/v1/entities/e1", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nino: "AA123456A" }),
    });

    expect(res.status).toBe(200);
    expect(((await res.json()) as { entity: { nino: string } }).entity.nino).toBe("AA123456A");
  });
});

describe("HMRC error scrubbing (hmrcFail)", () => {
  it("sandbox: passes the HMRC message and body through as detail", async () => {
    sandboxEnv();
    const { hmrcFail } = await import("../../hmrc-fail.js");
    const { HmrcError } = await import("../../hmrc.js");
    const json = vi.fn((body: unknown, status?: number) => ({ body, status }) as unknown as Response);

    hmrcFail({ json }, new HmrcError(502, "HMRC said no", { raw: "upstream body" }));

    expect(json).toHaveBeenCalledWith(
      { error: "hmrc", message: "HMRC said no", detail: { raw: "upstream body" } },
      502
    );
  });

  it("production: hides the detail and the raw message, logs server-side instead", async () => {
    vi.stubEnv("HMRC_ENV", "production");
    vi.stubEnv("HMRC_CLIENT_ID", "id");
    vi.stubEnv("HMRC_CLIENT_SECRET", "secret");
    vi.stubEnv("TOKEN_KEY", KEY);
    const { hmrcFail } = await import("../../hmrc-fail.js");
    const { HmrcError } = await import("../../hmrc.js");
    const json = vi.fn((body: unknown, status?: number) => ({ body, status }) as unknown as Response);
    const logSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    hmrcFail({ json }, new HmrcError(502, "HMRC said no — taxpayer fragment", { raw: "upstream body" }));

    expect(json).toHaveBeenCalledWith(
      {
        error: "hmrc",
        message: "HMRC could not complete that request just now.",
        detail: null,
      },
      502
    );
    // The real detail still reaches the server log — just never the response.
    expect(logSpy).toHaveBeenCalled();
    logSpy.mockRestore();
  });

  it("re-throws anything that isn't an HmrcError, in both envs", async () => {
    sandboxEnv();
    const { hmrcFail } = await import("../../hmrc-fail.js");
    const json = vi.fn();
    expect(() => hmrcFail({ json }, new Error("not an hmrc error"))).toThrow(
      "not an hmrc error"
    );
    expect(json).not.toHaveBeenCalled();
  });
});

// Task 10: production filing needs a passkey. Sandbox stays fully
// anonymous-capable — only live HMRC (config.hmrc.env === 'production')
// gates on c.get('userId'). Exercised on the default (VAT) rail, which has
// no other production restriction; the itsa rail keeps its own pre-existing
// "no such door in production" gate (tested in itsa.test.ts), which simply
// fires first — same short-circuit order the file already uses for its
// nino_required/vrn_required checks.
describe("production gate — GET /start/:entityId needs a passkey to connect to live HMRC", () => {
  const ENTITY = { id: "e1", vrn: "123456789", nino: null };

  it("HMRC_ENV=production + anonymous → 403 account_needed", async () => {
    productionEnv();
    vi.doMock("../../session.js", () => ({ ownedEntity: vi.fn(async () => ENTITY) }));
    const { Hono } = await import("hono");
    const { connect } = await import("../connect.js");
    const app = new Hono();
    app.use("*", async (c, next) => {
      c.set("sessionId", "s1");
      await next();
    });
    app.route("/v1/hmrc", connect);

    const res = await app.request("/v1/hmrc/start/e1");
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: "account_needed",
      message: "Sign in with a passkey to connect to live HMRC.",
    });
  });

  it("HMRC_ENV=production + signed in (userId set) → gate passes, proceeds to the authorize redirect", async () => {
    productionEnv();
    vi.doMock("../../session.js", () => ({ ownedEntity: vi.fn(async () => ENTITY) }));
    const { Hono } = await import("hono");
    const { connect } = await import("../connect.js");
    const app = new Hono();
    app.use("*", async (c, next) => {
      c.set("sessionId", "s1");
      c.set("userId", "u1");
      await next();
    });
    app.route("/v1/hmrc", connect);

    const res = await app.request("/v1/hmrc/start/e1", { redirect: "manual" });
    expect(res.status).not.toBe(403);
    expect(res.status).toBe(302);
  });

  it("HMRC_ENV=sandbox + anonymous → unchanged, still proceeds to the authorize redirect", async () => {
    sandboxEnv();
    vi.doMock("../../session.js", () => ({ ownedEntity: vi.fn(async () => ENTITY) }));
    const { Hono } = await import("hono");
    const { connect } = await import("../connect.js");
    const app = new Hono();
    app.use("*", async (c, next) => {
      c.set("sessionId", "s1");
      await next();
    });
    app.route("/v1/hmrc", connect);

    const res = await app.request("/v1/hmrc/start/e1", { redirect: "manual" });
    expect(res.status).toBe(302);
  });
});
