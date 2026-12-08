"use client";

import * as React from "react";
import Link from "next/link";
import {
  api,
  ApiError,
  type DeveloperComputeScope,
  type DeveloperIssuedKey,
  type DeveloperWorkspace,
  type DeveloperWorkspacesResponse,
} from "@/lib/api";
import { isLocalApp } from "@/lib/local-runtime";
import { AttentionNote } from "@/components/ui/attention-note";
import { BoundaryNote } from "@/components/ui/boundary-note";
import { StatusStamp } from "@/components/ui/status-stamp";

const ALL_SCOPES: ReadonlyArray<{
  scope: DeveloperComputeScope;
  label: string;
  price: string;
}> = [
  { scope: "sdlt:calculate", label: "Residential SDLT", price: "2p PAYG" },
  { scope: "vat:validate", label: "9-box UK VAT validate", price: "2p PAYG" },
  { scope: "tax-expert:assess", label: "MTD Income Tax readiness", price: "5p PAYG" },
  { scope: "personal-tax:assess", label: "2026/27 Personal tax thresholds", price: "5p PAYG" },
];

const GBP_FORMAT = new Intl.NumberFormat("en-GB", {
  style: "currency",
  currency: "GBP",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatPence(pence: number): string {
  return GBP_FORMAT.format(pence / 100);
}

function formatDateShort(iso: string | null): string {
  if (!iso) return "No expiry (legacy)";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().slice(0, 10);
}

type LoadState =
  | { status: "loading" }
  | { status: "local-app" }
  | { status: "signed-out" }
  | { status: "recovery-only" }
  | { status: "error"; message: string }
  | { status: "ready"; data: DeveloperWorkspacesResponse };

export function DevelopersClient() {
  const [state, setState] = React.useState<LoadState>(() =>
    isLocalApp() ? { status: "local-app" } : { status: "loading" },
  );
  const [selectedWorkspaceId, setSelectedWorkspaceId] = React.useState<string | null>(null);
  const [revealedKeys, setRevealedKeys] = React.useState<DeveloperIssuedKey[]>([]);
  const [revealNotice, setRevealNotice] = React.useState<string | null>(null);
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [actionMessage, setActionMessage] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);

  // Create workspace form
  const [newWsName, setNewWsName] = React.useState("");
  const [newWsEmail, setNewWsEmail] = React.useState("");

  // Issue key form
  const [newKeyName, setNewKeyName] = React.useState("");
  const [newKeyMode, setNewKeyMode] = React.useState<"test" | "live">("live");
  const [newKeyExpiryDays, setNewKeyExpiryDays] = React.useState("365");
  const [newKeyScopes, setNewKeyScopes] = React.useState<DeveloperComputeScope[]>([
    "sdlt:calculate",
    "tax-expert:assess",
    "personal-tax:assess",
    "vat:validate",
  ]);

  // Confirm revoke state
  const [confirmRevokeKeyId, setConfirmRevokeKeyId] = React.useState<string | null>(null);

  // Billing settings form (synced to selected workspace)
  const [billingEmailDraft, setBillingEmailDraft] = React.useState("");
  const [allowFallbackDraft, setAllowFallbackDraft] = React.useState(false);
  const [spendCapPoundsDraft, setSpendCapPoundsDraft] = React.useState("");

  const syncBillingDrafts = React.useCallback((ws: DeveloperWorkspace | undefined) => {
    if (!ws) return;
    setBillingEmailDraft(ws.billingEmail ?? "");
    setAllowFallbackDraft(ws.allowCreditFallback);
    setSpendCapPoundsDraft(
      ws.monthlySpendCapPence === null ? "" : String(ws.monthlySpendCapPence / 100),
    );
    setConfirmRevokeKeyId(null);
  }, []);

  const loadWorkspaces = React.useCallback(
    async (preferredId?: string | null) => {
      if (isLocalApp()) {
        setState({ status: "local-app" });
        return;
      }
      try {
        const data = await api.developerWorkspaces();
        setState({ status: "ready", data });
        setSelectedWorkspaceId((prev) => {
          const targetId = preferredId ?? prev;
          const next =
            (targetId ? data.workspaces.find((w) => w.id === targetId) : undefined) ??
            data.workspaces[0];
          syncBillingDrafts(next);
          return next?.id ?? null;
        });
      } catch (err) {
        if (err instanceof ApiError) {
          if (err.status === 401 || err.code === "passkey_required" || err.code === "signed_out") {
            setState({ status: "signed-out" });
            return;
          }
          if (err.status === 403 && err.code === "recovery_session_insufficient") {
            setState({ status: "recovery-only" });
            return;
          }
          setState({ status: "error", message: err.message });
          return;
        }
        setState({
          status: "error",
          message: "Could not reach api.taxsorted.io right now. Try again in a moment.",
        });
      }
    },
    [syncBillingDrafts],
  );

  React.useEffect(() => {
    if (isLocalApp()) return;
    let cancelled = false;
    api
      .developerWorkspaces()
      .then((data) => {
        if (cancelled) return;
        setState({ status: "ready", data });
        const first = data.workspaces[0];
        setSelectedWorkspaceId(first?.id ?? null);
        syncBillingDrafts(first);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof ApiError) {
          if (err.status === 401 || err.code === "passkey_required" || err.code === "signed_out") {
            setState({ status: "signed-out" });
            return;
          }
          if (err.status === 403 && err.code === "recovery_session_insufficient") {
            setState({ status: "recovery-only" });
            return;
          }
          setState({ status: "error", message: err.message });
          return;
        }
        setState({
          status: "error",
          message: "Could not reach api.taxsorted.io right now. Try again in a moment.",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [syncBillingDrafts]);

  const activeWorkspace: DeveloperWorkspace | null =
    state.status === "ready"
      ? (state.data.workspaces.find((w) => w.id === selectedWorkspaceId) ??
        state.data.workspaces[0] ??
        null)
      : null;

  function handleSelectWorkspace(ws: DeveloperWorkspace) {
    setSelectedWorkspaceId(ws.id);
    syncBillingDrafts(ws);
  }

  async function copyText(id: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 2000);
    } catch {
      setActionError("Clipboard write was blocked by the browser. Select and copy the key directly.");
    }
  }

  async function handleCreateWorkspace(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newWsName.trim();
    if (!trimmed) return;
    setActionError(null);
    setActionMessage(null);
    setBusy("create-workspace");
    try {
      const res = await api.createDeveloperWorkspace({
        name: trimmed,
        ...(newWsEmail.trim() ? { billingEmail: newWsEmail.trim() } : {}),
      });
      setNewWsName("");
      setNewWsEmail("");
      setRevealedKeys(res.issuedKeys);
      setRevealNotice(res.notice);
      await loadWorkspaces(res.workspace.id);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not create workspace.");
    } finally {
      setBusy(null);
    }
  }

  async function handleIssueKey(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace) return;
    const trimmed = newKeyName.trim();
    if (!trimmed || newKeyScopes.length === 0) return;
    setActionError(null);
    setActionMessage(null);
    setBusy("issue-key");
    try {
      const days = Math.max(1, Math.min(400, Number.parseInt(newKeyExpiryDays, 10) || 365));
      const res = await api.issueDeveloperKey(activeWorkspace.id, {
        name: trimmed,
        mode: newKeyMode,
        scopes: newKeyScopes,
        expiresInDays: days,
      });
      setNewKeyName("");
      setRevealedKeys([res.key]);
      setRevealNotice(res.notice);
      await loadWorkspaces();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not issue key.");
    } finally {
      setBusy(null);
    }
  }

  async function handleRotateKey(keyId: string) {
    if (!activeWorkspace) return;
    setActionError(null);
    setActionMessage(null);
    setBusy(`rotate:${keyId}`);
    try {
      const res = await api.rotateDeveloperKey(activeWorkspace.id, keyId, { expiresInDays: 365 });
      setRevealedKeys([res.key]);
      setRevealNotice(res.notice);
      await loadWorkspaces();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not rotate key.");
    } finally {
      setBusy(null);
    }
  }

  async function handleRevokeKey(keyId: string) {
    if (!activeWorkspace) return;
    setActionError(null);
    setActionMessage(null);
    setBusy(`revoke:${keyId}`);
    try {
      const res = await api.revokeDeveloperKey(activeWorkspace.id, keyId);
      setConfirmRevokeKeyId(null);
      setActionMessage(`Revoked key ${res.prefix}. Any caller presenting it now gets 401.`);
      await loadWorkspaces();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not revoke key.");
    } finally {
      setBusy(null);
    }
  }

  async function handleSaveBillingSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace) return;
    setActionError(null);
    setActionMessage(null);
    setBusy("billing-settings");
    try {
      const trimmedCap = spendCapPoundsDraft.trim();
      let capPence: number | null = null;
      if (trimmedCap !== "") {
        const parsedPounds = Number(trimmedCap);
        if (!Number.isFinite(parsedPounds) || parsedPounds < 0) {
          setActionError("Enter a non-negative pound figure for the monthly spend cap, or leave blank for no cap.");
          setBusy(null);
          return;
        }
        capPence = Math.round(parsedPounds * 100);
      }
      await api.updateDeveloperBillingSettings(activeWorkspace.id, {
        billingEmail: billingEmailDraft.trim() ? billingEmailDraft.trim() : null,
        allowCreditFallback: allowFallbackDraft,
        monthlySpendCapPence: capPence,
      });
      setActionMessage("Saved workspace billing email and spend guardrails.");
      await loadWorkspaces();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not save billing settings.");
    } finally {
      setBusy(null);
    }
  }

  async function handleStartCheckout(
    input:
      | { kind: "credits"; packId: "credits_1000" | "credits_2500" | "credits_10000" }
      | { kind: "subscription"; planId: "builder" | "scale"; interval: "month" | "year" },
  ) {
    if (!activeWorkspace) return;
    setActionError(null);
    setActionMessage(null);
    setBusy("checkout");
    try {
      const res = await api.startDeveloperCheckout(activeWorkspace.id, input);
      window.location.assign(res.checkoutUrl);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not start Stripe Checkout.",
      );
    } finally {
      setBusy(null);
    }
  }

  async function handleOpenPortal() {
    if (!activeWorkspace) return;
    setActionError(null);
    setActionMessage(null);
    setBusy("portal");
    try {
      const res = await api.openDeveloperBillingPortal(activeWorkspace.id);
      window.location.assign(res.portalUrl);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not open the Stripe Billing Portal.",
      );
    } finally {
      setBusy(null);
    }
  }

  function toggleScope(scope: DeveloperComputeScope) {
    setNewKeyScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope],
    );
  }

  if (state.status === "loading") {
    return (
      <div className="rounded-3xl border border-line bg-surface p-6 text-base text-ink-soft">
        Checking your passkey session and developer workspaces…
      </div>
    );
  }

  if (state.status === "local-app") {
    return (
      <BoundaryNote label="ON THIS DEVICE">
        <p>
          TaxSorted Local runs offline on your computer and never opens remote API workspaces. To
          mint hosted API keys, open{" "}
          <span className="font-mono text-ink">https://taxsorted.io/developers</span> in your
          browser.
        </p>
      </BoundaryNote>
    );
  }

  if (state.status === "signed-out") {
    return (
      <section className="rounded-3xl border border-line bg-surface p-6 shadow-sm sm:p-8">
        <BoundaryNote label="PASSKEY REQUIRED" as="div">
          <p>
            Self-service API workspaces are protected by a passkey session. No email or credit card
            is required to start on the free Developer Sandbox (50 live + 250 test calls/month).
          </p>
        </BoundaryNote>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Link
            href="/account"
            className="inline-flex min-h-11 items-center rounded-full bg-accent px-6 text-base font-medium text-white hover:bg-accent-deep"
          >
            Sign in or create a passkey
          </Link>
          <button
            type="button"
            onClick={() => void loadWorkspaces()}
            className="inline-flex min-h-11 items-center rounded-full border border-line-strong px-5 text-base font-medium text-ink hover:bg-accent-soft"
          >
            Check session again
          </button>
        </div>
      </section>
    );
  }

  if (state.status === "recovery-only") {
    return (
      <section className="rounded-3xl border border-line bg-surface p-6 shadow-sm sm:p-8">
        <AttentionNote title="Passkey sign-in required for API keys">
          <p>
            You are signed in using a single-use recovery code. Recovery sessions cannot create
            workspaces, mint API keys or change billing controls. Register or sign in with a passkey
            first.
          </p>
        </AttentionNote>
        <div className="mt-5">
          <Link
            href="/account"
            className="inline-flex min-h-11 items-center rounded-full bg-accent px-6 text-base font-medium text-white hover:bg-accent-deep"
          >
            Manage passkeys on /account
          </Link>
        </div>
      </section>
    );
  }

  if (state.status === "error") {
    return (
      <AttentionNote title="Could not load Developer Console">
        <p>{state.message}</p>
        <button
          type="button"
          onClick={() => void loadWorkspaces()}
          className="mt-3 inline-flex min-h-10 items-center rounded-full border border-line-strong bg-surface px-4 text-sm font-medium text-ink hover:bg-accent-soft"
        >
          Retry
        </button>
      </AttentionNote>
    );
  }

  const { data } = state;
  const firstRevealedLiveOrTest =
    revealedKeys.find((k) => k.mode === "test") ?? revealedKeys[0] ?? null;

  return (
    <div className="space-y-8">
      {actionError ? (
        <AttentionNote title="Action could not be completed">
          <p>{actionError}</p>
        </AttentionNote>
      ) : null}

      {actionMessage ? (
        <div
          role="status"
          className="rounded-2xl border border-line-strong bg-surface px-4 py-3 text-sm text-ink"
        >
          {actionMessage}
        </div>
      ) : null}

      {/* One-time revealed plaintext key banner */}
      {revealedKeys.length > 0 ? (
        <section
          aria-labelledby="revealed-keys-heading"
          className="rounded-3xl border-[1.5px] border-line-strong bg-surface p-6 shadow-sm sm:p-8"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <StatusStamp kind="not-final" label="SHOWN ONCE ONLY" />
              <h2
                id="revealed-keys-heading"
                className="mt-2 text-2xl font-bold tracking-tight text-ink"
              >
                Copy your new API {revealedKeys.length === 1 ? "key" : "keys"} now
              </h2>
              <p className="mt-1 text-sm text-ink-soft">
                {revealNotice ??
                  "TaxSorted stores only a SHA-256 hash of each key. Once dismissed, the plaintext value cannot be shown again."}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setRevealedKeys([]);
                setRevealNotice(null);
              }}
              className="inline-flex min-h-10 items-center rounded-full border border-line-strong px-4 text-sm font-medium text-ink hover:bg-accent-soft"
            >
              I have saved {revealedKeys.length === 1 ? "this key" : "these keys"}
            </button>
          </div>

          <div className="mt-5 space-y-3">
            {revealedKeys.map((k) => (
              <div
                key={k.id}
                className="rounded-2xl border border-line bg-paper p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-ink">{k.name}</span>
                    <StatusStamp
                      kind={k.mode === "test" ? "not-final" : "recorded"}
                      label={k.mode === "test" ? "TEST KEY" : "Live key"}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyText(k.id, k.plaintextKey)}
                    className="inline-flex min-h-9 items-center rounded-full bg-accent px-4 text-xs font-semibold text-white hover:bg-accent-deep"
                  >
                    {copiedId === k.id ? "Copied" : "Copy key"}
                  </button>
                </div>
                <pre className="mt-2 overflow-x-auto rounded-xl border border-line bg-surface p-3 font-mono text-xs text-ink select-all">
                  <code>{k.plaintextKey}</code>
                </pre>
              </div>
            ))}
          </div>

          {firstRevealedLiveOrTest ? (
            <div className="mt-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                Verify immediately from your terminal
              </p>
              <pre className="mt-2 overflow-x-auto rounded-2xl border border-line bg-paper p-4 font-mono text-xs text-ink">
                <code>{`export TAXSORTED_API_KEY="${firstRevealedLiveOrTest.plaintextKey}"

# 1. Inspect key scopes without sending taxpayer facts
curl -sS https://api.taxsorted.io/v1/api-workspace \\
  -H "Authorization: Bearer \${TAXSORTED_API_KEY}"

# 2. Run a deterministic 2026/27 threshold assessment (quarter-pence exact)
curl -sS -X POST https://api.taxsorted.io/v1/uk/personal-tax/thresholds \\
  -H "Authorization: Bearer \${TAXSORTED_API_KEY}" \\
  -H "Content-Type: application/json" \\
  -d '{"taxYear":"2026-27","individual":{"totalTaxableIncomePence":10500000,"reliefAtSourcePensionContributionsNetPence":400000},"hicbcPartner":{"status":"none"},"taxFreeChildcarePartner":{"status":"none"},"annualChildBenefitPence":143365,"taxFreeChildcareChildren":{"ordinary":1,"disabled":0}}'`}</code>
              </pre>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Workspace selector or empty-state create */}
      <section className="rounded-3xl border border-line bg-surface p-6 shadow-sm sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-ink">
              Your API workspaces
            </h2>
            <p className="mt-1 text-sm text-ink-soft">
              Each workspace has isolated keys, monthly quota counters, prepaid credit ledger and
              audit trail. API keys never access your personal browser books or HMRC connections.
            </p>
          </div>
          {data.workspaces.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {data.workspaces.map((ws) => (
                <button
                  key={ws.id}
                  type="button"
                  onClick={() => handleSelectWorkspace(ws)}
                  className={
                    ws.id === activeWorkspace?.id
                      ? "inline-flex min-h-10 items-center rounded-full bg-accent px-4 text-sm font-medium text-white"
                      : "inline-flex min-h-10 items-center rounded-full border border-line-strong bg-paper px-4 text-sm font-medium text-ink hover:bg-accent-soft"
                  }
                >
                  {ws.name}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {/* Create workspace form */}
        <form
          onSubmit={(e) => void handleCreateWorkspace(e)}
          className="mt-6 grid gap-4 rounded-2xl border border-line bg-paper p-5 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
        >
          <div>
            <label htmlFor="new-ws-name" className="block text-sm font-medium text-ink">
              {data.workspaces.length === 0 ? "Create your first workspace" : "New workspace name"}
            </label>
            <input
              id="new-ws-name"
              type="text"
              required
              maxLength={80}
              placeholder="e.g. Acme Tax Agent"
              value={newWsName}
              onChange={(e) => setNewWsName(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-line-strong bg-surface px-3.5 py-2.5 text-sm text-ink"
            />
          </div>
          <div>
            <label htmlFor="new-ws-email" className="block text-sm font-medium text-ink">
              Billing / receipt email (optional)
            </label>
            <input
              id="new-ws-email"
              type="email"
              maxLength={254}
              placeholder="billing@example.co.uk"
              value={newWsEmail}
              onChange={(e) => setNewWsEmail(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-line-strong bg-surface px-3.5 py-2.5 text-sm text-ink"
            />
          </div>
          <button
            type="submit"
            disabled={!data.selfServiceKeysEnabled || busy === "create-workspace"}
            className="inline-flex min-h-11 items-center justify-center rounded-full bg-accent px-5 text-sm font-semibold text-white hover:bg-accent-deep disabled:opacity-50"
          >
            {busy === "create-workspace" ? "Creating…" : "Create workspace & mint keys"}
          </button>
        </form>
      </section>

      {activeWorkspace ? (
        <>
          {/* Usage & Billing overview */}
          <section
            aria-labelledby="workspace-usage-heading"
            className="rounded-3xl border border-line bg-surface p-6 shadow-sm sm:p-8"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-mono text-xs uppercase tracking-wide text-ink-soft">
                  Workspace · {activeWorkspace.id}
                </p>
                <h3
                  id="workspace-usage-heading"
                  className="mt-1 text-2xl font-bold tracking-tight text-ink"
                >
                  {activeWorkspace.name}
                </h3>
              </div>
              <div className="flex flex-wrap gap-2">
                <StatusStamp
                  kind={activeWorkspace.plan === "sandbox" ? "not-final" : "recorded"}
                  label={activeWorkspace.planLabel}
                  detail={
                    activeWorkspace.subscriptionStatus
                      ? `Stripe: ${activeWorkspace.subscriptionStatus}`
                      : undefined
                  }
                />
                <StatusStamp
                  kind="neutral"
                  label={`${activeWorkspace.usage.rateLimitPerMinute} REQ/MIN`}
                />
              </div>
            </div>

            <div className="mt-6 grid gap-4 md:grid-cols-3">
              <div className="rounded-2xl border border-line bg-paper p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                  Live billable calls ({activeWorkspace.usage.periodYm})
                </p>
                <p className="mt-1 font-mono text-2xl font-bold text-ink">
                  {activeWorkspace.usage.liveBillableCalls.toLocaleString("en-GB")}{" "}
                  <span className="text-sm font-normal text-ink-soft">
                    / {activeWorkspace.usage.liveMonthlyLimit.toLocaleString("en-GB")} included
                  </span>
                </p>
                <p className="mt-1 text-xs text-ink-soft">
                  Resets {formatDateShort(activeWorkspace.usage.resetsAt)}
                </p>
              </div>

              <div className="rounded-2xl border border-line bg-paper p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                  Test calls ({activeWorkspace.usage.periodYm})
                </p>
                <p className="mt-1 font-mono text-2xl font-bold text-ink">
                  {activeWorkspace.usage.testBillableCalls.toLocaleString("en-GB")}{" "}
                  <span className="text-sm font-normal text-ink-soft">
                    / {activeWorkspace.usage.testMonthlyLimit.toLocaleString("en-GB")} included
                  </span>
                </p>
                <p className="mt-1 text-xs text-ink-soft">
                  Test keys (`ts_test_`) are never billed.
                </p>
              </div>

              <div className="rounded-2xl border border-line bg-paper p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                  Prepaid GBP credit balance
                </p>
                <p className="mt-1 font-mono text-2xl font-bold text-ink">
                  {formatPence(activeWorkspace.creditBalancePence)}
                </p>
                <p className="mt-1 text-xs text-ink-soft">
                  Hard stop at £0.00 — never auto-charges a card.
                </p>
              </div>
            </div>

            {/* Stripe Checkout & Portal controls */}
            <div className="mt-6 border-t border-line pt-6">
              <h4 className="text-lg font-semibold text-ink">
                Prepaid credits &amp; monthly plans (Stripe GBP)
              </h4>

              {!data.stripeBillingEnabled ? (
                <BoundaryNote label="STRIPE BILLING NOT LIVE YET" as="div" className="mt-3">
                  <p>
                    Stripe Checkout and the Billing Portal are closed in this environment until
                    Mindicraft Limited finishes live Stripe configuration and owner sign-off. Your
                    free Developer Sandbox keys work immediately (50 live + 250 test calls/month).
                  </p>
                </BoundaryNote>
              ) : (
                <div className="mt-4 space-y-4">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                      Top up prepaid credits (no recurring subscription)
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {data.creditPacks.map((pack) => (
                        <button
                          key={pack.id}
                          type="button"
                          disabled={busy === "checkout"}
                          onClick={() =>
                            void handleStartCheckout({ kind: "credits", packId: pack.id })
                          }
                          className="inline-flex min-h-10 items-center rounded-full border border-line-strong bg-paper px-4 text-sm font-medium text-ink hover:bg-accent-soft disabled:opacity-50"
                        >
                          Buy {pack.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                      Upgrade to a recurring plan (cancel anytime in Stripe)
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy === "checkout"}
                        onClick={() =>
                          void handleStartCheckout({
                            kind: "subscription",
                            planId: "builder",
                            interval: "month",
                          })
                        }
                        className="inline-flex min-h-10 items-center rounded-full bg-accent px-4 text-sm font-medium text-white hover:bg-accent-deep disabled:opacity-50"
                      >
                        Builder — £49/month
                      </button>
                      <button
                        type="button"
                        disabled={busy === "checkout"}
                        onClick={() =>
                          void handleStartCheckout({
                            kind: "subscription",
                            planId: "builder",
                            interval: "year",
                          })
                        }
                        className="inline-flex min-h-10 items-center rounded-full border border-line-strong bg-paper px-4 text-sm font-medium text-ink hover:bg-accent-soft disabled:opacity-50"
                      >
                        Builder — £490/year
                      </button>
                      <button
                        type="button"
                        disabled={busy === "checkout"}
                        onClick={() =>
                          void handleStartCheckout({
                            kind: "subscription",
                            planId: "scale",
                            interval: "month",
                          })
                        }
                        className="inline-flex min-h-10 items-center rounded-full border border-line-strong bg-paper px-4 text-sm font-medium text-ink hover:bg-accent-soft disabled:opacity-50"
                      >
                        Scale — £199/month
                      </button>
                      {activeWorkspace.hasBillingCustomer ? (
                        <button
                          type="button"
                          disabled={busy === "portal"}
                          onClick={() => void handleOpenPortal()}
                          className="inline-flex min-h-10 items-center rounded-full border border-line-strong bg-surface px-4 text-sm font-medium text-ink hover:bg-accent-soft disabled:opacity-50"
                        >
                          {busy === "portal"
                            ? "Opening Stripe…"
                            : "Manage invoices & subscription in Stripe"}
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Spend guardrails form */}
            <form
              onSubmit={(e) => void handleSaveBillingSettings(e)}
              className="mt-6 grid gap-4 border-t border-line pt-6 sm:grid-cols-3 sm:items-end"
            >
              <div>
                <label htmlFor="ws-billing-email" className="block text-sm font-medium text-ink">
                  Receipt email (workspace only)
                </label>
                <input
                  id="ws-billing-email"
                  type="email"
                  maxLength={254}
                  value={billingEmailDraft}
                  onChange={(e) => setBillingEmailDraft(e.target.value)}
                  placeholder="Optional"
                  className="mt-1.5 w-full rounded-xl border border-line-strong bg-paper px-3.5 py-2 text-sm text-ink"
                />
              </div>

              <div>
                <label htmlFor="ws-spend-cap" className="block text-sm font-medium text-ink">
                  Monthly credit spend cap (£)
                </label>
                <input
                  id="ws-spend-cap"
                  type="number"
                  min="0"
                  step="1"
                  value={spendCapPoundsDraft}
                  onChange={(e) => setSpendCapPoundsDraft(e.target.value)}
                  placeholder="No extra cap beyond balance"
                  className="mt-1.5 w-full rounded-xl border border-line-strong bg-paper px-3.5 py-2 text-sm text-ink"
                />
              </div>

              <div className="flex flex-col gap-3">
                <label className="flex items-start gap-2.5 text-sm text-ink">
                  <input
                    type="checkbox"
                    checked={allowFallbackDraft}
                    onChange={(e) => setAllowFallbackDraft(e.target.checked)}
                    className="mt-1 h-4 w-4 accent-accent"
                  />
                  <span>Allow paid-plan calls above included quota to draw from prepaid credits</span>
                </label>
                <button
                  type="submit"
                  disabled={busy === "billing-settings"}
                  className="inline-flex min-h-10 items-center justify-center rounded-full border border-line-strong bg-paper px-4 text-sm font-medium text-ink hover:bg-accent-soft disabled:opacity-50"
                >
                  {busy === "billing-settings" ? "Saving…" : "Save guardrails"}
                </button>
              </div>
            </form>
          </section>

          {/* API keys list + issue form */}
          <section
            aria-labelledby="workspace-keys-heading"
            className="rounded-3xl border border-line bg-surface p-6 shadow-sm sm:p-8"
          >
            <h3
              id="workspace-keys-heading"
              className="text-2xl font-bold tracking-tight text-ink"
            >
              API keys ({activeWorkspace.keys.length})
            </h3>
            <p className="mt-1 text-sm text-ink-soft">
              Every newly issued key requires a finite expiry (up to 400 days). Use overlapping
              rotation so callers move smoothly before you revoke the older key.
            </p>

            {/* Issue scoped key */}
            <form
              onSubmit={(e) => void handleIssueKey(e)}
              className="mt-5 space-y-4 rounded-2xl border border-line bg-paper p-5"
            >
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="new-key-name" className="block text-sm font-medium text-ink">
                    Key label
                  </label>
                  <input
                    id="new-key-name"
                    type="text"
                    required
                    maxLength={80}
                    placeholder="e.g. Production SDLT worker"
                    value={newKeyName}
                    onChange={(e) => setNewKeyName(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-line-strong bg-surface px-3.5 py-2 text-sm text-ink"
                  />
                </div>
                <div>
                  <label htmlFor="new-key-mode" className="block text-sm font-medium text-ink">
                    Mode
                  </label>
                  <select
                    id="new-key-mode"
                    value={newKeyMode}
                    onChange={(e) => setNewKeyMode(e.target.value as "test" | "live")}
                    className="mt-1.5 w-full rounded-xl border border-line-strong bg-surface px-3.5 py-2 text-sm text-ink"
                  >
                    <option value="live">Live (ts_live_)</option>
                    <option value="test">Test (ts_test_ — never billed)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="new-key-expiry" className="block text-sm font-medium text-ink">
                    Expires in days (1–400)
                  </label>
                  <input
                    id="new-key-expiry"
                    type="number"
                    min={1}
                    max={400}
                    value={newKeyExpiryDays}
                    onChange={(e) => setNewKeyExpiryDays(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-line-strong bg-surface px-3.5 py-2 text-sm text-ink"
                  />
                </div>
              </div>

              <fieldset>
                <legend className="text-sm font-medium text-ink">Granted scopes</legend>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {ALL_SCOPES.map((item) => (
                    <label
                      key={item.scope}
                      className="flex items-center gap-2.5 rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink"
                    >
                      <input
                        type="checkbox"
                        checked={newKeyScopes.includes(item.scope)}
                        onChange={() => toggleScope(item.scope)}
                        className="h-4 w-4 accent-accent"
                      />
                      <span className="font-mono text-xs">{item.scope}</span>
                      <span className="ml-auto text-xs text-ink-soft">{item.price}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <button
                type="submit"
                disabled={
                  !data.selfServiceKeysEnabled ||
                  newKeyScopes.length === 0 ||
                  busy === "issue-key"
                }
                className="inline-flex min-h-10 items-center rounded-full bg-accent px-5 text-sm font-semibold text-white hover:bg-accent-deep disabled:opacity-50"
              >
                {busy === "issue-key" ? "Issuing…" : "Issue scoped key"}
              </button>
            </form>

            {/* Key list */}
            <div className="mt-6 space-y-3">
              {activeWorkspace.keys.map((k) => {
                const isRevoked = Boolean(k.revokedAt);
                return (
                  <div
                    key={k.id}
                    className="rounded-2xl border border-line bg-paper p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-ink">{k.name}</span>
                          <code className="rounded bg-surface px-2 py-0.5 font-mono text-xs text-ink">
                            {k.prefix}…
                          </code>
                          <StatusStamp
                            kind={
                              isRevoked
                                ? "attention"
                                : k.mode === "test"
                                  ? "not-final"
                                  : "recorded"
                            }
                            label={
                              isRevoked
                                ? "REVOKED"
                                : k.mode === "test"
                                  ? "TEST KEY"
                                  : "Active live"
                            }
                          />
                        </div>
                        <p className="mt-1.5 text-xs text-ink-soft">
                          Scopes:{" "}
                          <span className="font-mono text-ink">{k.scopes.join(", ")}</span> ·
                          Expires: {formatDateShort(k.expiresAt)}
                          {k.revokedAt ? ` · Revoked: ${formatDateShort(k.revokedAt)}` : ""}
                        </p>
                      </div>

                      {!isRevoked ? (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={busy === `rotate:${k.id}`}
                            onClick={() => void handleRotateKey(k.id)}
                            className="inline-flex min-h-9 items-center rounded-full border border-line-strong bg-surface px-3.5 text-xs font-medium text-ink hover:bg-accent-soft disabled:opacity-50"
                          >
                            {busy === `rotate:${k.id}` ? "Rotating…" : "Rotate (overlap)"}
                          </button>

                          {confirmRevokeKeyId === k.id ? (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={busy === `revoke:${k.id}`}
                                onClick={() => void handleRevokeKey(k.id)}
                                className="inline-flex min-h-9 items-center rounded-full bg-warm px-3.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                              >
                                {busy === `revoke:${k.id}` ? "Revoking…" : "Confirm revoke"}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmRevokeKeyId(null)}
                                className="inline-flex min-h-9 items-center rounded-full border border-line-strong bg-surface px-3 text-xs font-medium text-ink"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmRevokeKeyId(k.id)}
                              className="inline-flex min-h-9 items-center rounded-full border border-warm/40 bg-warm/5 px-3.5 text-xs font-medium text-warm hover:bg-warm/10"
                            >
                              Revoke
                            </button>
                          )}
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Recent audit trail */}
          {activeWorkspace.recentAuditEvents.length > 0 ? (
            <section
              aria-labelledby="workspace-audit-heading"
              className="rounded-3xl border border-line bg-surface p-6 shadow-sm sm:p-8"
            >
              <h3
                id="workspace-audit-heading"
                className="text-xl font-bold tracking-tight text-ink"
              >
                Recent key-lifecycle audit log
              </h3>
              <ul className="mt-4 divide-y divide-line text-sm">
                {activeWorkspace.recentAuditEvents.map((ev) => (
                  <li
                    key={ev.id}
                    className="flex flex-wrap items-baseline justify-between gap-2 py-2.5"
                  >
                    <span className="font-mono text-xs font-semibold text-ink">
                      {ev.eventType}
                    </span>
                    <span className="text-xs text-ink-soft">
                      {ev.actorKind} · {ev.createdAt.replace("T", " ").slice(0, 19)} UTC
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
