// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VATObligation } from "@taxsorted/engine/uk/vat";
import { VATReturnForm } from "../vat-return-form";

const routerPush = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: routerPush }),
}));

const periodA: VATObligation = {
  periodKey: "26A1",
  start: "2026-01-01",
  end: "2026-03-31",
  due: "2026-05-07",
  status: "O",
};

const periodB: VATObligation = {
  periodKey: "26A2",
  start: "2026-04-01",
  end: "2026-06-30",
  due: "2026-08-07",
  status: "O",
};

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("VATReturnForm PG-05 review-context binding", () => {
  it("rejects invalid raw figures instead of coercing them to 0", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(
      <VATReturnForm
        entityId="ent-1"
        entityName="Acme Ltd"
        vrn="123456789"
        obligation={periodA}
        onSubmit={onSubmit}
        mode="file"
      />,
    );

    fireEvent.change(screen.getByLabelText(/VAT you charged on sales/i), {
      target: { value: "12.345" },
    });
    fireEvent.change(screen.getByLabelText(/Total sales, before VAT/i), {
      target: { value: "500.5" },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: /tick to confirm/i }));
    fireEvent.click(screen.getByRole("button", { name: "Review figures" }));

    expect(await screen.findByText(/two decimal places/i)).toBeInTheDocument();
    expect(screen.getByText(/whole number of pounds/i)).toBeInTheDocument();
    expect(screen.queryByText(/Reviewed and ready to file/i)).not.toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("invalidates review confirmation whenever any box is edited after review", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(
      <VATReturnForm
        entityId="ent-1"
        entityName="Acme Ltd"
        vrn="123456789"
        hmrcEnv="sandbox"
        obligation={periodA}
        onSubmit={onSubmit}
        mode="file"
      />,
    );

    fireEvent.change(screen.getByLabelText(/VAT you charged on sales/i), {
      target: { value: "200.00" },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: /tick to confirm/i }));
    fireEvent.click(screen.getByRole("button", { name: "Review figures" }));

    const reviewBanner = await screen.findByRole("status");
    expect(reviewBanner).toHaveTextContent(/Reviewed and ready to file/i);
    expect(reviewBanner).toHaveTextContent(/123456789/);
    expect(screen.getByRole("button", { name: "File with HMRC" })).toBeEnabled();

    // Edit Box 1 after review -> confirmation must immediately clear and require re-review.
    fireEvent.change(screen.getByLabelText(/VAT you charged on sales/i), {
      target: { value: "250.00" },
    });

    expect(screen.queryByText(/Reviewed and ready to file/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Review figures" })).toBeInTheDocument();

    // Re-review then submit passes the exact new revision & values.
    fireEvent.click(screen.getByRole("button", { name: "Review figures" }));
    fireEvent.click(screen.getByRole("button", { name: "File with HMRC" }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    const [submittedData, reviewCtx] = onSubmit.mock.calls[0];
    expect(submittedData.vatDueSales).toBe(250);
    expect(submittedData.netVatDue).toBe(250);
    expect(submittedData.periodKey).toBe("26A1");
    expect(reviewCtx).toMatchObject({
      entityId: "ent-1",
      vrn: "123456789",
      periodKey: "26A1",
    });
  });

  it("resets draft values, finalised tick and review state when switching period or entity", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const view = render(
      <VATReturnForm
        entityId="ent-1"
        entityName="Acme Ltd"
        vrn="123456789"
        obligation={periodA}
        onSubmit={onSubmit}
        mode="file"
      />,
    );

    fireEvent.change(screen.getByLabelText(/VAT you charged on sales/i), {
      target: { value: "999.99" },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: /tick to confirm/i }));
    fireEvent.click(screen.getByRole("button", { name: "Review figures" }));
    expect(screen.getByText(/Reviewed and ready to file/i)).toBeInTheDocument();

    // Switch to period B without unmounting: everything must reset cleanly.
    view.rerender(
      <VATReturnForm
        entityId="ent-1"
        entityName="Acme Ltd"
        vrn="123456789"
        obligation={periodB}
        onSubmit={onSubmit}
        mode="file"
      />,
    );

    expect(screen.getByLabelText(/VAT you charged on sales/i)).toHaveValue("0");
    expect(screen.getByRole("checkbox", { name: /tick to confirm/i })).not.toBeChecked();
    expect(screen.queryByText(/Reviewed and ready to file/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Review figures" })).toBeDisabled();
  });

  it("pauses filing when submissionBlocked is active", () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(
      <VATReturnForm
        entityId="ent-1"
        obligation={periodA}
        onSubmit={onSubmit}
        mode="file"
        submissionBlocked
        submissionBlockedReason="Check your VAT home page before retrying."
      />,
    );

    fireEvent.click(screen.getByRole("checkbox", { name: /tick to confirm/i }));
    expect(screen.getByText(/Resending paused for safety/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Review figures" })).toBeDisabled();
  });
});
