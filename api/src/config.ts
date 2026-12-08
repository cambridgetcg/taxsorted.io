import {
  isPoliticsBulkPublicationApproval,
  type PoliticsBulkPublicationApproval,
} from "./uk-politics-datasets.js";
import { databaseUrl } from "./runtime-environment.js";

// Server configuration is assembled here. The database URL is read by the
// small runtime module so database-only tools do not load the full server.
// The api boots without HMRC credentials; that rail reports itself
// unconfigured until they arrive.

const env = process.env;
const accountingConnectorStopValue =
  env.ACCOUNTING_CONNECTORS_EMERGENCY_STOP ?? "";
// Explicitly empty or exact "false" leaves a stop off. Any other non-empty
// spelling fails closed, so a typo cannot silently leave financial sync open.
const accountingConnectorEmergencyStop =
  accountingConnectorStopValue !== "" &&
  accountingConnectorStopValue !== "false";
const accountingSyncStopValue = env.ACCOUNTING_SYNC_EMERGENCY_STOP ?? "";
const accountingSyncEmergencyStop =
  accountingSyncStopValue !== "" && accountingSyncStopValue !== "false";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const ACCOUNTING_KEY = /^([1-9]\d{0,8}):([0-9a-f]{64})$/iu;

function exactUuidSet(value: string): {
  values: ReadonlySet<string>;
  valid: boolean;
} {
  const candidates = value
    .split(",")
    .map((candidate) => candidate.trim().toLowerCase())
    .filter(Boolean);
  if (candidates.some((candidate) => !UUID.test(candidate))) {
    return { values: new Set(), valid: false };
  }
  return { values: new Set(candidates), valid: true };
}

function accountingTokenKeyRing(
  encodedKeys: string,
  encodedActiveVersion: string,
): {
  keys: ReadonlyMap<number, string>;
  activeVersion: number | null;
  valid: boolean;
} {
  const candidates = encodedKeys
    .split(",")
    .map((candidate) => candidate.trim())
    .filter(Boolean);
  if (candidates.length < 1 || !/^[1-9]\d{0,8}$/u.test(encodedActiveVersion)) {
    return { keys: new Map(), activeVersion: null, valid: false };
  }

  const keys = new Map<number, string>();
  for (const candidate of candidates) {
    const matched = ACCOUNTING_KEY.exec(candidate);
    if (!matched) {
      return { keys: new Map(), activeVersion: null, valid: false };
    }
    const version = Number(matched[1]);
    if (!Number.isSafeInteger(version) || keys.has(version)) {
      return { keys: new Map(), activeVersion: null, valid: false };
    }
    keys.set(version, matched[2].toLowerCase());
  }

  const activeVersion = Number(encodedActiveVersion);
  if (!Number.isSafeInteger(activeVersion) || !keys.has(activeVersion)) {
    return { keys: new Map(), activeVersion: null, valid: false };
  }
  return { keys, activeVersion, valid: true };
}

const accountingXeroRequestedEnabled =
  env.ACCOUNTING_XERO_ENABLED === "true";
// Xero begins stopped. Only exact "false" opens this independent brake;
// missing, empty and misspelled values all remain safely closed.
const accountingXeroEmergencyStop =
  env.ACCOUNTING_XERO_EMERGENCY_STOP !== "false";
const accountingXeroClientId = env.XERO_CLIENT_ID || "";
const accountingXeroClientSecret = env.XERO_CLIENT_SECRET || "";
const accountingXeroPilotUserIds = exactUuidSet(
  env.ACCOUNTING_XERO_PILOT_USER_IDS || "",
);
const accountingXeroAllowedNonDemoTenantIds = exactUuidSet(
  env.ACCOUNTING_XERO_ALLOWED_NON_DEMO_TENANT_IDS || "",
);
const accountingXeroTokenKeyRing = accountingTokenKeyRing(
  env.ACCOUNTING_TOKEN_KEYS || "",
  env.ACCOUNTING_TOKEN_ACTIVE_KEY_VERSION || "",
);
const accountingXeroConfigured =
  Boolean(accountingXeroClientId && accountingXeroClientSecret) &&
  accountingXeroPilotUserIds.valid &&
  accountingXeroAllowedNonDemoTenantIds.valid &&
  accountingXeroTokenKeyRing.valid;
// The made-up provider is a local/test proof only. Even an accidentally set
// production variable cannot mount it as a live accounting source.
const accountingSyntheticEnabled =
  env.NODE_ENV !== "production" &&
  !accountingConnectorEmergencyStop &&
  env.ACCOUNTING_SYNTHETIC_ENABLED === "true";
const politicsPersonalDataEmergencyStop =
  env.POLITICS_PERSONAL_DATA_EMERGENCY_STOP === "true";
const politicsPersonalDataEnabled =
  !politicsPersonalDataEmergencyStop &&
  (env.NODE_ENV !== "production" || env.POLITICS_PERSONAL_DATA_ENABLED === "true");
const politicsBulkDataEmergencyStop =
  env.POLITICS_BULK_DATA_EMERGENCY_STOP === "true";
const politicsBulkApprovalCandidate: PoliticsBulkPublicationApproval = {
  approver: env.POLITICS_BULK_APPROVED_BY || "",
  approvedOn: env.POLITICS_BULK_APPROVED_ON || "",
  admissionDigest: env.POLITICS_BULK_ADMISSION_DIGEST || "",
  confidentialIntakeUrl: env.POLITICS_CONFIDENTIAL_INTAKE_URL || "",
};
const politicsBulkDataApproval = isPoliticsBulkPublicationApproval(
  politicsBulkApprovalCandidate
)
  ? politicsBulkApprovalCandidate
  : null;
const politicsBulkDataEnabled =
  !politicsBulkDataEmergencyStop &&
  // Production enablement records a human publication decision; it is not an
  // identity, account or payment gate for callers.
  (env.NODE_ENV !== "production" ||
    (env.POLITICS_BULK_DATA_ENABLED === "true" &&
      politicsBulkDataApproval !== null));
const charitiesEmergencyStop = env.UK_CHARITIES_EMERGENCY_STOP === "true";
const charitiesPublicDataEnabled =
  !charitiesEmergencyStop &&
  (env.NODE_ENV !== "production" ||
    env.UK_CHARITIES_PUBLIC_DATA_ENABLED === "true");
const publicFundingEmergencyStop =
  env.UK_PUBLIC_FUNDING_EMERGENCY_STOP === "true";
const publicFundingPublicDataEnabled =
  !publicFundingEmergencyStop &&
  (env.NODE_ENV !== "production" ||
    env.UK_PUBLIC_FUNDING_PUBLIC_DATA_ENABLED === "true");
const taxIdentityEmergencyStop =
  env.UK_TAX_IDENTITY_EMERGENCY_STOP === "true";
const caseCommonsEmergencyStop =
  env.UK_CASE_COMMONS_EMERGENCY_STOP === "true";
const caseCommonsPublicDataEnabled =
  !caseCommonsEmergencyStop &&
  (env.NODE_ENV !== "production" ||
    env.UK_CASE_COMMONS_PUBLIC_DATA_ENABLED === "true");
const taxDisputeInterpretationEmergencyStop =
  env.UK_TAX_DISPUTE_INTERPRETATION_EMERGENCY_STOP === "true";
// Keep distinct operator values here. The case-commons route checks them
// against the validated corpus and closes only its own surface if one is
// malformed or stale.
const caseCommonsStoppedCaseIds = [
  ...new Set(
    (env.UK_CASE_COMMONS_STOPPED_CASE_IDS || "")
      .split(",")
      .map((caseId) => caseId.trim())
      .filter(Boolean),
  ),
];
const professionalOpportunitiesEmergencyStopValue =
  env.UK_PROFESSIONAL_OPPORTUNITIES_EMERGENCY_STOP ?? "";
// An explicitly empty value or exact "false" leaves this stop off. Every
// other non-empty spelling fails closed, including malformed operator input.
const professionalOpportunitiesEmergencyStop =
  professionalOpportunitiesEmergencyStopValue !== "" &&
  professionalOpportunitiesEmergencyStopValue !== "false";
const professionalOpportunitiesPublicDataEnabled =
  !professionalOpportunitiesEmergencyStop &&
  env.UK_PROFESSIONAL_OPPORTUNITIES_PUBLIC_DATA_ENABLED === "true";
// A malformed or stale ID is handled by the opportunity route itself. It
// closes only that public surface and never prevents the rest of TaxSorted
// from booting.
const professionalOpportunitiesStoppedIds = [
  ...new Set(
    (env.UK_PROFESSIONAL_OPPORTUNITIES_STOPPED_IDS || "")
      .split(",")
      .map((opportunityId) => opportunityId.trim())
      .filter(Boolean),
  ),
];
const apiOrigin = env.API_ORIGIN || "https://api.taxsorted.io";

// Commercial API billing stays strictly closed and non-enforcing by default
// (G3-A addendum). Unknown or misspelled flag values fail closed.
const apiBillingEnforcementRaw = env.API_BILLING_ENFORCEMENT || "";
const apiBillingEnforcement: "off" | "shadow" | "enforce" =
  apiBillingEnforcementRaw === "shadow" || apiBillingEnforcementRaw === "enforce"
    ? apiBillingEnforcementRaw
    : "off";

const apiBillingCheckoutIntakeRaw = env.API_BILLING_CHECKOUT_INTAKE || "";
const apiBillingCheckoutIntakeRequested: "closed" | "test" | "live" =
  apiBillingCheckoutIntakeRaw === "test" || apiBillingCheckoutIntakeRaw === "live"
    ? apiBillingCheckoutIntakeRaw
    : "closed";

const apiStripeSecretKey = env.API_STRIPE_SECRET_KEY || "";
const apiStripeWebhookSecret = env.API_STRIPE_WEBHOOK_SECRET || "";
const apiStripeKeyEnvironment: "test" | "live" | null =
  /^(?:sk|rk)_live_/u.test(apiStripeSecretKey)
    ? "live"
    : /^(?:sk|rk)_test_/u.test(apiStripeSecretKey)
      ? "test"
      : null;
const apiBillingEnvironment: "test" | "live" =
  apiStripeKeyEnvironment ?? "test";
const apiBillingCheckoutConfigured =
  apiBillingCheckoutIntakeRequested === "live"
    ? apiStripeKeyEnvironment === "live" && Boolean(apiStripeWebhookSecret)
    : apiBillingCheckoutIntakeRequested === "test"
      ? apiStripeKeyEnvironment === "test" && Boolean(apiStripeWebhookSecret)
      : false;
const apiBillingCheckoutIntake: "closed" | "test" | "live" =
  apiBillingCheckoutConfigured ? apiBillingCheckoutIntakeRequested : "closed";

export const config = {
  port: Number(env.PORT || 8787),
  databaseUrl,
  // 64 hex chars = 32 bytes. Encrypts tokens at rest, signs OAuth state.
  tokenKey: env.TOKEN_KEY || "",
  appOrigin: env.APP_ORIGIN || "https://taxsorted.io",
  apiOrigin,
  isProd: env.NODE_ENV === "production",
  apiBilling: {
    enforcement: apiBillingEnforcement,
    checkoutIntakeRequested: apiBillingCheckoutIntakeRequested,
    checkoutIntake: apiBillingCheckoutIntake,
    environment: apiBillingEnvironment,
    stripeKeyEnvironment: apiStripeKeyEnvironment,
    stripeSecretKey: apiStripeSecretKey,
    stripeWebhookSecret: apiStripeWebhookSecret,
    webhookConfigured:
      apiBillingCheckoutIntake !== "closed" && Boolean(apiStripeWebhookSecret),
  },
  hmrc: {
    env: (env.HMRC_ENV === "production" ? "production" : "sandbox") as
      | "sandbox"
      | "production",
    clientId: env.HMRC_CLIENT_ID || "",
    clientSecret: env.HMRC_CLIENT_SECRET || "",
    get configured() {
      return Boolean(this.clientId && this.clientSecret);
    },
  },
  accounting: {
    syntheticEnabled: accountingSyntheticEnabled,
    connectorEmergencyStop: accountingConnectorEmergencyStop,
    syncEmergencyStop: accountingSyncEmergencyStop,
    xero: {
      requestedEnabled: accountingXeroRequestedEnabled,
      configured: accountingXeroConfigured,
      enabled:
        accountingXeroRequestedEnabled &&
        accountingXeroConfigured &&
        !accountingConnectorEmergencyStop &&
        !accountingXeroEmergencyStop,
      emergencyStop: accountingXeroEmergencyStop,
      clientId: accountingXeroClientId,
      clientSecret: accountingXeroClientSecret,
      callbackUri: `${apiOrigin.replace(/\/+$/u, "")}/v1/accounting/oauth/xero/callback`,
      pilotUserIds: accountingXeroPilotUserIds.values,
      allowedNonDemoTenantIds:
        accountingXeroAllowedNonDemoTenantIds.values,
      tokenKeys: accountingXeroTokenKeyRing.keys,
      tokenActiveKeyVersion: accountingXeroTokenKeyRing.activeVersion,
    },
  },
  // Politics data is public, but production publication stays closed until
  // the method/privacy review is complete. Electoral Commission reuse is a
  // second, independent permission decision and therefore has its own gate.
  politics: {
    // Independent containment for a bulk projection later found unsafe. It
    // does not hide the catalogue, rights statement or bulk dataset schemas.
    bulkDataEmergencyStop: politicsBulkDataEmergencyStop,
    bulkDataEnabled: politicsBulkDataEnabled,
    bulkDataApproval: politicsBulkDataApproval,
    personalDataEmergencyStop: politicsPersonalDataEmergencyStop,
    personalDataEnabled: politicsPersonalDataEnabled,
    publicDataEnabled:
      politicsPersonalDataEnabled &&
      (env.NODE_ENV !== "production" ||
        env.POLITICS_PUBLIC_DATA_ENABLED === "true"),
    electoralCommissionReuseConfirmed:
      politicsPersonalDataEnabled && env.POLITICS_EC_REUSE_CONFIRMED === "true",
    electoralFinanceReviewApproved:
      politicsPersonalDataEnabled &&
      (env.NODE_ENV !== "production" ||
        env.POLITICS_EC_PRIVACY_REVIEW_APPROVED === "true"),
    ministerialBenefitsEnabled:
      politicsPersonalDataEnabled &&
      (env.NODE_ENV !== "production" ||
        env.POLITICS_GOV_BENEFITS_ENABLED === "true"),
    enforcementLeadersEnabled:
      politicsPersonalDataEnabled &&
      (env.NODE_ENV !== "production" ||
        env.POLITICS_ENFORCEMENT_LEADERS_ENABLED === "true"),
    parliamentaryStaffEnabled:
      politicsPersonalDataEnabled &&
      (env.NODE_ENV !== "production" ||
        env.POLITICS_PARLIAMENTARY_STAFF_ENABLED === "true"),
    parliamentaryInterestsEnabled:
      politicsPersonalDataEnabled &&
      (env.NODE_ENV !== "production" ||
        env.POLITICS_PARLIAMENTARY_INTERESTS_ENABLED === "true"),
  },
  // The corpus itself contains only reviewed public institutional facts, but
  // production publication is still an explicit act. Source and gap routes
  // remain readable while this switch is closed.
  taxSystem: {
    publicDataEnabled:
      env.NODE_ENV !== "production" || env.UK_TAX_SYSTEM_PUBLIC_DATA_ENABLED === "true",
  },
  // Industry entry data carries the same explicit production-publication
  // boundary as the tax-system graph. Sources, gaps and the manifest stay
  // readable while the full map is closed.
  taxIndustry: {
    publicDataEnabled:
      env.NODE_ENV !== "production" || env.UK_TAX_INDUSTRY_PUBLIC_DATA_ENABLED === "true",
  },
  // The identity framework contains public sources and synthetic examples
  // only. Its independent stop closes framework content while schema, rights
  // and discovery remain readable.
  taxIdentity: {
    emergencyStop: taxIdentityEmergencyStop,
  },
  // This first charity release describes the sector, official register doors,
  // legal conditions and organisation-level disclosure rules. It contains no
  // charity-by-charity mirror or people directory. The independent stop still wins
  // so a disputed release can be contained without affecting tax filing.
  charities: {
    emergencyStop: charitiesEmergencyStop,
    publicDataEnabled: charitiesPublicDataEnabled,
  },
  // This corpus contains institutional structures, formal offices, aggregate
  // allocations and generic public contact routes. It deliberately keeps
  // people and personal contact details out. Production publication is still
  // explicit, with an independent stop that leaves sources and gaps readable.
  publicFunding: {
    emergencyStop: publicFundingEmergencyStop,
    publicDataEnabled: publicFundingPublicDataEnabled,
  },
  // Only reviewed, decided public records can enter this corpus. Production
  // publication remains an explicit act and the independent stop closes every
  // case packet without affecting tax filing or a professional's local file.
  caseCommons: {
    emergencyStop: caseCommonsEmergencyStop,
    interpretationEmergencyStop:
      taxDisputeInterpretationEmergencyStop,
    publicDataEnabled: caseCommonsPublicDataEnabled,
    stoppedCaseIds: caseCommonsStoppedCaseIds,
  },
  // Reviewed classes of specialist work and institutional scrutiny only.
  // There is no client intake, private upload, professional marketplace or
  // case assignment. A global stop leaves only rights, schemas and the blank
  // local assessment template inspectable.
  professionalOpportunities: {
    emergencyStop: professionalOpportunitiesEmergencyStop,
    publicDataEnabled: professionalOpportunitiesPublicDataEnabled,
    stoppedOpportunityIds: professionalOpportunitiesStoppedIds,
  },
  corsOrigins:
    env.NODE_ENV === "production"
      ? ["https://taxsorted.io", "https://www.taxsorted.io"]
      : ["https://taxsorted.io", "https://www.taxsorted.io", "http://localhost:3000"],
  // WebAuthn ceremonies run on the page origin, fixed on purpose — kept
  // separate from corsOrigins (which can widen independently of rpID/origin).
  // The app is served from both the apex and www — a passkey ceremony can
  // start on either, so expectedOrigin must accept both, never derived from
  // corsOrigins (that stays its own security decision).
  webauthn: {
    rpId: env.WEBAUTHN_RP_ID || (env.NODE_ENV === "production" ? "taxsorted.io" : "localhost"),
    origins: env.WEBAUTHN_ORIGIN
      ? env.WEBAUTHN_ORIGIN.split(",")
          .map((o) => o.trim())
          .filter(Boolean)
      : env.NODE_ENV === "production"
        ? ["https://taxsorted.io", "https://www.taxsorted.io"]
        : ["http://localhost:3000"],
  },
};

export function assertBootConfig() {
  const missing: string[] = [];
  if (!config.databaseUrl) missing.push("DATABASE_URL");
  if (!/^[0-9a-f]{64}$/i.test(config.tokenKey)) missing.push("TOKEN_KEY (64 hex chars)");
  if (config.accounting.xero.requestedEnabled) {
    if (!config.accounting.xero.clientId) missing.push("XERO_CLIENT_ID");
    if (!config.accounting.xero.clientSecret) missing.push("XERO_CLIENT_SECRET");
    if (!accountingXeroPilotUserIds.valid) {
      missing.push("ACCOUNTING_XERO_PILOT_USER_IDS (UUID list)");
    }
    if (!accountingXeroAllowedNonDemoTenantIds.valid) {
      missing.push(
        "ACCOUNTING_XERO_ALLOWED_NON_DEMO_TENANT_IDS (UUID list)",
      );
    }
    if (!accountingXeroTokenKeyRing.valid) {
      missing.push(
        "ACCOUNTING_TOKEN_KEYS and ACCOUNTING_TOKEN_ACTIVE_KEY_VERSION",
      );
    }
  }
  if (
    config.apiBilling.checkoutIntakeRequested !== "closed" &&
    !config.apiBilling.webhookConfigured
  ) {
    missing.push(
      `API_STRIPE_SECRET_KEY (${config.apiBilling.checkoutIntakeRequested} mode) and API_STRIPE_WEBHOOK_SECRET`,
    );
  }
  if (missing.length) {
    throw new Error(`Missing required environment: ${missing.join(", ")}`);
  }
}
