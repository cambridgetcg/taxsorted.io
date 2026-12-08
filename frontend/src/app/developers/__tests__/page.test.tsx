// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiMocks = vi.hoisted(() => ({
  developerWorkspaces: vi.fn(),
  createDeveloperWorkspace: vi.fn(),
  issueDeveloperKey: vi.fn(),
  rotateDeveloperKey: vi.fn(),
  revokeDeveloperKey: vi.fn(),
  updateDeveloperBillingSettings: vi.fn(),
  startDeveloperCheckout: vi.fn(),
  openDeveloperBillingPortal: vi.fn(),
}));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: {
      ...actual.api,
      ...apiMocks,
    },
  };
});

import { ApiError } from "@/lib/api";
import DevelopersPage from "../page";
import { DevelopersClient } from "../developers-client";

const sampleReadyPayload = {
  selfServiceKeysEnabled: true,
  stripeBillingEnabled: false,
  plans: [],
  scopePricing: [],
  creditPacks: [
    { id: "credits_1000" as const, amountPence: 1_000, label: "£10 API credit pack" },
  ],
  workspaces: [
    {
      id: "11111111-1111-4111-8111-111111111111",
      name: "Acme Tax Agent",
      role: "owner",
      status: "active",
      plan: "sandbox" as const,
      planLabel: "Developer Sandbox",
      billingEmail: "dev@acme.test",
      hasBillingCustomer: false,
      subscriptionStatus: null,
      currentPeriodEnd: null,
      creditBalancePence: 0,
      allowCreditFallback: false,
      monthlySpendCapPence: null,
      createdAt: "2026-12-08T10:00:00.000Z",
      usage: {
        periodYm: "2026-12",
        resetsAt: "2027-01-01T00:00:00.000Z",
        liveBillableCalls: 4,
        liveMonthlyLimit: 50,
        testBillableCalls: 12,
        testMonthlyLimit: 250,
        rateLimitPerMinute: 10,
        byScope: [],
      },
      keys: [
        {
          id: "22222222-2222-4222-8222-222222222222",
          name: "Default live key",
          mode: "live" as const,
          prefix: "ts_live_12345678",
          scopes: ["personal-tax:assess", "sdlt:calculate", "tax-expert:assess", "vat:validate"],
          expiresAt: "2027-12-08T10:00:00.000Z",
          revokedAt: null,
          createdAt: "2026-12-08T10:00:00.000Z",
        },
      ],
      recentAuditEvents: [
        {
          id: "ev-1",
          keyId: "22222222-2222-4222-8222-222222222222",
          actorKind: "passkey_user",
          eventType: "workspace_created",
          metadata: {},
          createdAt: "2026-12-08T10:00:00.000Z",
        },
      ],
    },
  ],
};

beforeEach(() => {
  Object.values(apiMocks).forEach((mock) => mock.mockReset());
});

describe("Developer API (/developers) page", () => {
  it("leaves the single main landmark to the site layout and renders pricing and legal disclosures", async () => {
    apiMocks.developerWorkspaces.mockRejectedValueOnce(
      new ApiError(401, "passkey_required", "Sign in with a passkey"),
    );
    const { container } = render(<DevelopersPage />);

    expect(container.querySelector("main")).toBeNull();
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    expect(
      screen.getByRole("heading", { level: 1, name: /deterministic uk tax api\./i }),
    ).toBeInTheDocument();

    const text = container.textContent ?? "";
    expect(text).toContain("/v1/uk/sdlt/calculations");
    expect(text).toContain("/v1/uk/vat/validate");
    expect(text).toContain("/v1/uk/tax-expert/mtd-income-tax/assessments");
    expect(text).toContain("/v1/uk/personal-tax/thresholds");
    expect(text).toContain("Mindicraft Limited");
    expect(text).toContain("13782045");
    expect(text).toContain("TaxSorted.io is not connected to taxsorted.co.uk");

    await waitFor(() => {
      expect(screen.getByText(/passkey required/i)).toBeInTheDocument();
    });
    expect(screen.getByRole("link", { name: /sign in or create a passkey/i })).toHaveAttribute(
      "href",
      "/account",
    );
  });

  it("explains recovery-only sessions cannot manage API keys", async () => {
    apiMocks.developerWorkspaces.mockRejectedValueOnce(
      new ApiError(403, "recovery_session_insufficient", "Recovery session insufficient"),
    );
    render(<DevelopersClient />);

    await waitFor(() => {
      expect(screen.getByText(/passkey sign-in required for api keys/i)).toBeInTheDocument();
    });
  });

  it("renders workspace usage, fail-closed Stripe notice, workspace creation reveal and revoke confirmation", async () => {
    apiMocks.developerWorkspaces
      .mockResolvedValueOnce(sampleReadyPayload)
      .mockResolvedValueOnce(sampleReadyPayload)
      .mockResolvedValueOnce({
        ...sampleReadyPayload,
        workspaces: [
          {
            ...sampleReadyPayload.workspaces[0],
            keys: [
              {
                ...sampleReadyPayload.workspaces[0].keys[0],
                revokedAt: "2026-12-08T12:00:00.000Z",
              },
            ],
          },
        ],
      });

    apiMocks.createDeveloperWorkspace.mockResolvedValueOnce({
      workspace: {
        id: "11111111-1111-4111-8111-111111111111",
        name: "Second Workspace",
        plan: "sandbox",
        billingEmail: null,
        createdAt: "2026-12-08T12:00:00.000Z",
      },
      issuedKeys: [
        {
          id: "k-test",
          name: "Default test key",
          mode: "test",
          prefix: "ts_test_aaaaaaaa",
          scopes: ["sdlt:calculate"],
          expiresAt: "2027-12-08T12:00:00.000Z",
          plaintextKey: `ts_test_${"a".repeat(43)}`,
        },
      ],
      notice: "Copy once now.",
    });

    apiMocks.revokeDeveloperKey.mockResolvedValueOnce({
      revoked: true,
      keyId: "22222222-2222-4222-8222-222222222222",
      prefix: "ts_live_12345678",
      revokedAt: "2026-12-08T12:00:00.000Z",
    });

    render(<DevelopersClient />);

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Acme Tax Agent" })).toBeInTheDocument();
    });
    expect(screen.getByText(/stripe billing not live yet/i)).toBeInTheDocument();

    // Create a workspace -> reveals plaintext key once
    fireEvent.change(screen.getByLabelText(/new workspace name/i), {
      target: { value: "Second Workspace" },
    });
    fireEvent.click(screen.getByRole("button", { name: /create workspace & mint keys/i }));

    await waitFor(() => {
      expect(screen.getByText(`ts_test_${"a".repeat(43)}`)).toBeInTheDocument();
    });
    expect(screen.getByText(/shown once only/i)).toBeInTheDocument();

    // Two-step revoke confirmation
    fireEvent.click(screen.getByRole("button", { name: /^revoke$/i }));
    fireEvent.click(screen.getByRole("button", { name: /confirm revoke/i }));

    await waitFor(() => {
      expect(apiMocks.revokeDeveloperKey).toHaveBeenCalledWith(
        "11111111-1111-4111-8111-111111111111",
        "22222222-2222-4222-8222-222222222222",
      );
    });
  });
});
