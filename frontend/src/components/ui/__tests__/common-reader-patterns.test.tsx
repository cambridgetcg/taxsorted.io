// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { StatusStamp, STATUS_PRESETS } from "../status-stamp";
import { BoundaryNote } from "../boundary-note";
import { AttentionNote } from "../attention-note";
import { ProvenanceFigure, TaxAmount } from "../tax-amount";
import { Badge } from "../badge";
import { Alert, AlertDescription, AlertTitle } from "../alert";
import { ActionError } from "../action-error";
import { DemoNotice } from "@/components/demo-notice";
import { ServiceCard, SERVICE_STATUS } from "@/components/services/service-card";
import { ComplianceScore } from "@/components/dashboard/compliance-score";
import { HMRCConnections } from "@/components/dashboard/hmrc-connections";
import { RecentSubmissions } from "@/components/dashboard/recent-submissions";
import { AttentionRequired } from "@/components/dashboard/attention-required";

describe("Common Reader patterns and status vocabulary (BRAND.md §4 & §12)", () => {
  it("renders dashed edges for not-final states and solid edges for recorded states without heather or green", () => {
    const { container } = render(
      <div>
        <StatusStamp {...STATUS_PRESETS.prepared} />
        <StatusStamp
          kind="recorded"
          label="Received by HMRC on 3 February 2027. Reference XYZ123."
        />
        <StatusStamp kind="attention" label="NEEDS ATTENTION" detail="Check your figures." block />
      </div>,
    );

    const notFinal = container.querySelector('[data-status-kind="not-final"]');
    const recorded = container.querySelector('[data-status-kind="recorded"]');
    const attention = container.querySelector('[data-status-kind="attention"]');

    expect(notFinal?.className).toContain("border-dashed");
    expect(notFinal?.className).toContain("border-line-strong");
    expect(notFinal?.textContent).toContain("PREPARED");
    expect(notFinal?.textContent).toContain("Worked out on this device. Nothing sent.");

    expect(recorded?.className).toContain("border-solid");
    expect(recorded?.className).toContain("border-line-strong");
    expect(recorded?.className).not.toContain("border-dashed");
    expect(recorded?.textContent).toContain("Received by HMRC on 3 February 2027");

    expect(attention?.className).toContain("bg-warm/5");
    expect(attention?.className).toContain("border-warm/40");
    expect(container.innerHTML).not.toMatch(/bg-accent-soft|bg-green-|text-green-|bg-emerald-/);
  });

  it("renders BoundaryNote and DemoNotice with dashed line-strong edges rather than amber or heather washes", () => {
    const { container } = render(
      <div>
        <BoundaryNote label="NOT LIVE" surface="muted">
          Production filing with HMRC is not live.
        </BoundaryNote>
        <DemoNotice title="Example only">
          Sample books only. Nothing is sent to HMRC.
        </DemoNotice>
      </div>,
    );

    const notes = container.querySelectorAll('[data-pattern="boundary-note"]');
    expect(notes).toHaveLength(2);
    for (const note of notes) {
      expect(note.className).toContain("border-dashed");
      expect(note.className).toContain("border-line-strong");
      expect(note.className).not.toMatch(/bg-amber-|bg-accent-soft/);
    }
    expect(screen.getByRole("complementary", { name: "NOT LIVE" })).toBeInTheDocument();
    expect(screen.getByRole("complementary", { name: "Example only" })).toBeInTheDocument();
  });

  it("unifies AttentionNote, Alert destructive, and ActionError on brick (warm) instead of stock red", () => {
    const { container } = render(
      <div>
        <AttentionNote title="Needs attention" technical="HTTP 503">
          HMRC did not respond.
        </AttentionNote>
        <Alert variant="destructive">
          <AlertTitle>Problem saving</AlertTitle>
          <AlertDescription>Try again shortly.</AlertDescription>
        </Alert>
        <ActionError message="Could not reach the server." technical="ECONNREFUSED" />
      </div>,
    );

    expect(screen.getAllByRole("alert")).toHaveLength(3);
    expect(container.innerHTML).toContain("border-warm/40");
    expect(container.innerHTML).toContain("bg-warm/5");
    expect(container.innerHTML).toContain("text-warm");
    expect(container.innerHTML).not.toMatch(/(?:bg|text|border)-red-/);
  });

  it("keeps TaxAmount figures in ink with direction in words and overdue beside the figure", () => {
    const { container } = render(
      <TaxAmount
        direction="You owe HMRC"
        amount="£1,240"
        dueNote="due 31 January 2027"
        overdueSince="Overdue since 1 February"
      />,
    );

    const amountEl = screen.getByText("£1,240");
    expect(amountEl.className).toContain("text-ink");
    expect(amountEl.className).toContain("tabular-nums");
    expect(amountEl.className).not.toMatch(/text-warm|text-red-|text-green-/);
    expect(screen.getByText("You owe HMRC")).toBeInTheDocument();
    expect(screen.getByText(/due 31 January 2027/)).toBeInTheDocument();
    const overdue = screen.getByText("Overdue since 1 February");
    expect(overdue.className).toContain("text-warm");
    expect(container.innerHTML).not.toMatch(/text-red-|text-green-/);
  });

  it("renders ProvenanceFigure with primrose band behind ink and separates any action link", () => {
    const { container } = render(
      <ProvenanceFigure
        label="Quarterly profit"
        amount="£14,200"
        provenance="From your records, not typed in · derived from 12 entries"
        howHref="/books/workspace"
      />,
    );

    const figure = screen.getByText("£14,200");
    expect(figure.className).toContain("ts-provenance");
    expect(screen.getByText(/From your records, not typed in/)).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "See how" });
    expect(link).toHaveAttribute("href", "/books/workspace");
    expect(link.className).toContain("ts-link");
    // Primrose element never sits inside the link or touches heather classes.
    expect(figure.closest("a")).toBeNull();
    expect(container.innerHTML).not.toContain("bg-warm");
  });

  it("moves ServiceCard and Badge off heather-as-status and stock traffic-light washes", () => {
    expect(SERVICE_STATUS.available).not.toContain("accent");
    expect(SERVICE_STATUS.available).toContain("border-solid");
    expect(SERVICE_STATUS.sandbox).toContain("border-dashed");
    expect(SERVICE_STATUS.sandbox).not.toContain("amber");

    const { container } = render(
      <div>
        <ServiceCard
          service={{
            id: "vat-sandbox",
            name: "VAT test return",
            description: "Try the VAT filing journey.",
            href: "/vat",
            action: "Open VAT workspace",
            availability: "sandbox",
            boundary: "Sandbox test only.",
          }}
        />
        <Badge variant="success">Recorded</Badge>
        <Badge variant="warning">Draft</Badge>
        <Badge variant="error">Problem</Badge>
      </div>,
    );

    expect(container.innerHTML).not.toMatch(/bg-(?:green|yellow|red|blue|amber)-/);
  });

  it("renders dashboard cards on Common Reader tokens without stock traffic-light colours", () => {
    const { container } = render(
      <div>
        <ComplianceScore
          data={{ score: 85, onTimeCount: 5, totalCount: 6, overdueCount: 1, period: "year" }}
        />
        <HMRCConnections
          connections={[
            { type: "vat-mtd", displayName: "VAT", status: "connected", identifier: "GB123456789" },
            { type: "sa", displayName: "MTD Income Tax", status: "expiring", daysUntilExpiry: 5 },
          ]}
        />
        <RecentSubmissions
          submissions={[
            {
              id: "sub-1",
              filingType: "vat-return",
              displayName: "VAT Return",
              periodDescription: "Q1 2026",
              submittedAt: "2026-08-01T10:00:00Z",
              status: "accepted",
              hmrcReference: "REF-123456",
            },
          ]}
        />
        <AttentionRequired
          filings={[
            {
              id: "att-1",
              filingType: "vat-return",
              displayName: "VAT Return",
              periodDescription: "Q2 2026",
              dueDate: "2026-11-07",
              status: "overdue",
              urgency: "overdue",
              daysRemaining: -2,
              amount: 1240,
              amountLabel: "Estimated VAT due",
              actionHref: "/vat",
            },
          ]}
        />
      </div>,
    );

    expect(screen.getByText("85%")).toBeInTheDocument();
    expect(screen.getByText("Connected — GB123456789")).toBeInTheDocument();
    expect(screen.getByText("Accepted by HMRC")).toBeInTheDocument();
    expect(screen.getByText("2 days overdue")).toBeInTheDocument();
    expect(container.innerHTML).not.toMatch(/(?:bg|text|border|stroke|fill)-(?:green|yellow|red|blue|amber)-/);
    // Button with asChild renders the Link anchor directly without wrapping a <button> or leaking asChild.
    expect(container.querySelector("button a")).toBeNull();
    expect(container.querySelector("[aschild]")).toBeNull();
    expect(screen.getByRole("link", { name: /file now/i })).toHaveAttribute("href", "/vat");
  });
});
