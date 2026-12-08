// The OAuth dance with HMRC. State is HMAC-signed and bound to the session,
// so a callback can only ever land on the entity that started it.

import { Hono, type Context } from "hono";
import {
  HMRC_MODULE_LIST,
  hmrcModuleFor,
  isHmrcRail,
} from "@taxsorted/engine/uk/hmrc";
import { config } from "../config.js";
import { signState, verifyState } from "../crypto.js";
import { ownedEntity } from "../session.js";
import {
  authorizeUrl,
  createTestIndividual,
  createTestOrganisation,
  disconnectConnection,
  exchangeCode,
  HmrcError,
  storeConnection,
  type Rail,
} from "../hmrc.js";

interface ConnectState {
  entityId: string;
  sessionId: string;
  /** Which rail began the dance — decides where the callback lands (ITSA
      connects start on the dashboard, VAT on the VAT cockpit). Absent in
      states signed before this field existed, which all meant VAT. */
  rail?: Rail;
  /** Taxpayer identifier (VRN for VAT, NINO for ITSA) captured at authorise
      start so the stored grant is bound to the exact identifier consented. */
  taxpayerId?: string;
}

export const connect = new Hono();

connect.get("/status", (c) => {
  return c.json({
    configured: config.hmrc.configured,
    env: config.hmrc.env,
    modules: HMRC_MODULE_LIST,
  });
});

function railFrom(c: { req: { query: (name: string) => string | undefined } }): Rail | null {
  const requested = c.req.query("rail");
  if (!requested) return "vat";
  return isHmrcRail(requested) ? requested : null;
}

function invalidRail(c: Context) {
  return c.json(
    { error: "invalid_rail", message: "rail must be 'vat' or 'itsa'." },
    422
  );
}

// Sandbox practice door: mint a pretend taxpayer to file as.
// In production this door does not exist. ?rail=itsa mints an ITSA
// individual (NINO) instead of a VAT organisation (VRN) — default
// unchanged, so existing VAT callers are byte-identical.
connect.post("/test-user", async (c) => {
  if (config.hmrc.env !== "sandbox") return c.json({ error: "no_such_door" }, 404);
  if (!config.hmrc.configured) {
    return c.json(
      { error: "rail_not_configured", message: "HMRC sandbox credentials are not set yet." },
      503
    );
  }
  const rail = railFrom(c);
  if (!rail) return invalidRail(c);
  try {
    const testUser = rail === "itsa" ? await createTestIndividual() : await createTestOrganisation();
    return c.json({ testUser }, 201);
  } catch (e) {
    // App-level HMRC messages only (no taxpayer data flows through this door).
    const detail = e instanceof HmrcError ? e.message : undefined;
    console.error(`test user mint failed: ${detail ?? e}`);
    return c.json(
      {
        error: "test_user_failed",
        message: "HMRC would not mint a practice taxpayer just now.",
        detail,
      },
      502
    );
  }
});

connect.get("/start/:entityId", async (c) => {
  const rail = railFrom(c);
  if (!rail) return invalidRail(c);
  // ITSA is sandbox-only until HMRC recognition (no production credentials yet).
  // Same door pattern as the test-user mint.
  if (rail === "itsa" && config.hmrc.env !== "sandbox") {
    return c.json({ error: "no_such_door" }, 404);
  }
  if (!config.hmrc.configured) {
    return c.json(
      { error: "rail_not_configured", message: "HMRC sandbox credentials are not set yet." },
      503
    );
  }
  const entity = await ownedEntity(c, c.req.param("entityId"));
  if (!entity) return c.json({ error: "not_found" }, 404);
  // Live HMRC needs a real account behind it — sandbox stays anonymous-capable.
  if (config.hmrc.env === "production" && !c.get("userId")) {
    return c.json(
      { error: "account_needed", message: "Sign in with a passkey to connect to live HMRC." },
      403
    );
  }
  const module = hmrcModuleFor(rail);
  if (!entity[module.identifier.entityField]) {
    return c.json(
      {
        error: `${module.identifier.entityField}_required`,
        message: `Add the entity's ${module.identifier.name} before connecting.`,
      },
      422
    );
  }
  const taxpayerId = entity[module.identifier.entityField] as string;
  const state = signState(
    { entityId: entity.id, sessionId: c.get("sessionId"), rail, taxpayerId } satisfies ConnectState,
    config.tokenKey
  );
  return c.redirect(authorizeUrl(state, rail));
});

// Severing one module's link is always available: generation-fence the row
// BEFORE upstream revocation (so a concurrent refresh can never revive it),
// record uncertain revocation durably when HMRC revoke fails, and delete only
// our fenced generation. A missing rail query means VAT for callers that
// predate the module split.
connect.delete("/connection/:entityId", async (c) => {
  const rail = railFrom(c);
  if (!rail) return invalidRail(c);
  const entity = await ownedEntity(c, c.req.param("entityId"));
  if (!entity) return c.json({ error: "not_found" }, 404);
  const result = await disconnectConnection(entity.id, rail);
  return c.json(
    result.revocation === "uncertain"
      ? { disconnected: true, rail, revocation: "uncertain" }
      : { disconnected: true, rail }
  );
});

connect.get("/callback", async (c) => {
  const { code, state, error } = c.req.query();
  // Verify state up front (when present) so "back" knows which cockpit
  // began the dance. An unverifiable state can't tell us its rail — those
  // land on the VAT cockpit exactly as every callback did before rails.
  const parsed = state ? verifyState<ConnectState>(state, config.tokenKey) : null;
  const valid = parsed && parsed.sessionId === c.get("sessionId") ? parsed : null;
  const back = (outcome: string, entityId?: string) =>
    valid?.rail === "itsa"
      ? c.redirect(`${config.appOrigin}/dashboard?hmrc=${outcome}`)
      : c.redirect(
          `${config.appOrigin}/vat/?${entityId ? `e=${entityId}&` : ""}hmrc=${outcome}`
        );

  if (error) return back("denied");
  if (!code || !state || !valid) return back("invalid");

  try {
    const tokens = await exchangeCode(code);
    // Absent rail (pre-rails state) meant VAT, exactly as railFrom() defaults —
    // the callback lands the token in the same rail the dance began on.
    await storeConnection(valid.entityId, valid.rail ?? "vat", tokens, valid.taxpayerId ?? null);
    return back("connected", valid.entityId);
  } catch (e) {
    console.error("hmrc token exchange failed", e);
    return back("failed", valid.entityId);
  }
});
