// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FileClient from "../file-client";

const apiMocks = vi.hoisted(() => ({
  railStatus: vi.fn(),
  getEntity: vi.fn(),
  obligations: vi.fn(),
  fileReturn: vi.fn(),
}));

const navMocks = vi.hoisted(() => ({
  query: "",
  push: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(navMocks.query),
  useRouter: () => ({ push: navMocks.push }),
}));

vi.mock("@/lib/api", () => {
  class MockApiError extends Error {
    constructor(
      public status: number,
      public code: string,
      message: string,
      public detail?: unknown,
    ) {
      super(message);
    }
  }
  return {
    api: apiMocks,
    ApiError: MockApiError,
  };
});

import { ApiError } from "@/lib/api";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const ENTITY_A = {
  id: "ent-a",
  name: "Alpha Bakery Ltd",
  kind: "business" as const,
  vrn: "111111111",
  created_at: "2026-01-01T00:00:00.000Z",
  connected: true,
  connections: { vat: true, itsa: false },
  hmrc_env: "sandbox",
};

const ENTITY_B = {
  id: "ent-b",
  name: "Beta Books Ltd",
  kind: "business" as const,
  vrn: "222222222",
  created_at: "2026-01-01T00:00:00.000Z",
  connected: true,
  connections: { vat: true, itsa: false },
  hmrc_env: "sandbox",
};

const OBLIGATION_A = {
  periodKey: "26A1",
  start: "2026-01-01",
  end: "2026-03-31",
  due: "2026-05-07",
  status: "O" as const,
};

const OBLIGATION_B = {
  periodKey: "26A2",
  start: "2026-04-01",
  end: "2026-06-30",
  due: "2026-08-07",
  status: "O" as const,
};

async function reviewAndSubmit() {
  fireEvent.change(screen.getByLabelText(/VAT you charged on sales/i), {
    target: { value: "400.00" },
  });
  fireEvent.click(screen.getByRole("checkbox", { name: /tick to confirm/i }));
  fireEvent.click(screen.getByRole("button", { name: "Review figures" }));
  fireEvent.click(await screen.findByRole("button", { name: "File with HMRC" }));
}

beforeEach(() => {
  vi.clearAllMocks();
  navMocks.query = "e=ent-a&period=26A1";
  apiMocks.railStatus.mockResolvedValue({ configured: true, env: "sandbox", modules: [] });
  apiMocks.getEntity.mockImplementation(async (id: string) => ({
    entity: id === "ent-b" ? ENTITY_B : ENTITY_A,
  }));
  apiMocks.obligations.mockImplementation(async (id: string) => ({
    obligations: id === "ent-b" ? [OBLIGATION_B] : [OBLIGATION_A],
  }));
});

afterEach(() => {
  cleanup();
});

describe("VAT FileClient PG-05 context safety and honest outcomes", () => {
  it("discards a delayed submission receipt after switching to another entity and period", async () => {
    const delayedSubmit = deferred<{ filed: true; submission: Record<string, unknown> }>();
    apiMocks.fileReturn.mockReturnValueOnce(delayedSubmit.promise);

    const view = render(<FileClient />);
    await screen.findByText(/Alpha Bakery Ltd/);

    await reviewAndSubmit();
    await waitFor(() => expect(apiMocks.fileReturn).toHaveBeenCalledTimes(1));

    // Switch to Entity B / Period 26A2 while Entity A's submission is still in flight.
    navMocks.query = "e=ent-b&period=26A2";
    view.rerender(<FileClient />);
    await screen.findByText(/Beta Books Ltd/);

    // Now Entity A's stale submission resolves with a receipt: it must NEVER render on Entity B.
    await act(async () => {
      delayedSubmit.resolve({
        filed: true,
        submission: {
          id: "sub-stale-a",
          period_key: "26A1",
          hmrc_env: "sandbox",
          receipt: {
            processingDate: "2026-05-01T10:00:00.000Z",
            formBundleNumber: "STALE-REF-A",
          },
          submitted_at: "2026-05-01T10:00:00.000Z",
        },
      });
    });

    expect(screen.queryByText(/Filed\. Receipted\./i)).not.toBeInTheDocument();
    expect(screen.queryByText(/STALE-REF-A/)).not.toBeInTheDocument();
    expect(screen.getByText(/Beta Books Ltd/)).toBeInTheDocument();
    expect(screen.getByText(/222222222/)).toBeInTheDocument();
  });

  it("discards a delayed obligation response from an earlier entity after switching context", async () => {
    const slowObligationsA = deferred<{ obligations: (typeof OBLIGATION_A)[] }>();
    apiMocks.obligations.mockImplementation((id: string) => {
      if (id === "ent-a") return slowObligationsA.promise;
      return Promise.resolve({ obligations: [OBLIGATION_B] });
    });

    const view = render(<FileClient />);
    expect(screen.getByText(/Loading the period/i)).toBeInTheDocument();

    navMocks.query = "e=ent-b&period=26A2";
    view.rerender(<FileClient />);
    await screen.findByText(/Beta Books Ltd/);

    await act(async () => {
      slowObligationsA.resolve({ obligations: [OBLIGATION_A] });
    });

    expect(screen.getByText(/HMRC period 26A2/)).toBeInTheDocument();
    expect(screen.queryByText(/HMRC period 26A1/)).not.toBeInTheDocument();
  });

  it("renders delivery_unknown honestly without calling it 'Not filed' and blocks blind resend", async () => {
    apiMocks.fileReturn.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    render(<FileClient />);
    await screen.findByText(/Alpha Bakery Ltd/);
    await reviewAndSubmit();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveAttribute("data-outcome-kind", "delivery_unknown");
    expect(alert).toHaveTextContent(/Delivery outcome unknown/i);
    expect(screen.queryByText(/^Not filed$/i)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Go to VAT home and check receipts/i })).toHaveAttribute(
      "href",
      "/vat?e=ent-a",
    );
    expect(screen.getByRole("button", { name: /Review figures|File with HMRC/i })).toBeDisabled();
  });

  it("renders structured PG-08 accepted_unrecorded with HMRC correlation and blocks resend", async () => {
    apiMocks.fileReturn.mockRejectedValueOnce(
      new ApiError(500, "receipt_write_failed", "HMRC accepted the return, but local save failed.", {
        deliveryOutcome: "accepted_unrecorded",
        intentId: "intent_007",
        hmrcCorrelationId: "hmrc-corr-999",
      }),
    );

    render(<FileClient />);
    await screen.findByText(/Alpha Bakery Ltd/);
    await reviewAndSubmit();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveAttribute("data-outcome-kind", "accepted_unrecorded");
    expect(alert).toHaveTextContent(/Accepted by HMRC — receipt not saved locally/i);
    expect(alert).toHaveTextContent(/hmrc-corr-999/);
    expect(alert).toHaveTextContent(/intent_007/);
    expect(screen.queryByText(/^Not filed$/i)).not.toBeInTheDocument();
  });

  it("renders validation failure and proven non-delivery separately while allowing correction", async () => {
    apiMocks.fileReturn.mockRejectedValueOnce(
      new ApiError(422, "engine_rejected", "Box 6 must be a whole number.", {
        deliveryOutcome: "validation_failed",
        issues: [{ field: "totalValueSalesExVAT", message: "Must be a whole number" }],
      }),
    );

    render(<FileClient />);
    await screen.findByText(/Alpha Bakery Ltd/);
    await reviewAndSubmit();

    const validationAlert = await screen.findByRole("alert");
    expect(validationAlert).toHaveAttribute("data-outcome-kind", "validation_failed");
    expect(validationAlert).toHaveTextContent(/Figures need checking — nothing was sent/i);
    expect(screen.getByRole("button", { name: "File with HMRC" })).toBeEnabled();

    // Next attempt returns proven non-delivery (428 not connected).
    apiMocks.fileReturn.mockRejectedValueOnce(
      new ApiError(428, "hmrc_not_connected", "Connect to HMRC before filing."),
    );
    fireEvent.click(screen.getByRole("button", { name: "File with HMRC" }));

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveAttribute("data-outcome-kind", "proven_non_delivery"),
    );
    expect(screen.getByRole("alert")).toHaveTextContent(/Not sent to HMRC/i);
  });

  it("refuses to display a receipt whose period_key does not match the active period", async () => {
    apiMocks.fileReturn.mockResolvedValueOnce({
      filed: true,
      submission: {
        id: "sub-wrong-period",
        period_key: "26A9",
        hmrc_env: "sandbox",
        receipt: { formBundleNumber: "WRONG-PERIOD-REF" },
        submitted_at: "2026-05-01T10:00:00.000Z",
      },
    });

    render(<FileClient />);
    await screen.findByText(/Alpha Bakery Ltd/);
    await reviewAndSubmit();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveAttribute("data-outcome-kind", "delivery_unknown");
    expect(screen.queryByText(/WRONG-PERIOD-REF/)).not.toBeInTheDocument();
  });
});
