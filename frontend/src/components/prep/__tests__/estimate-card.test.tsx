// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { EstimateCard } from "../estimate-card";

// Other income decides which bands the business profit falls into, so the card
// never fills a blank answer with zero: blank leaves the total open, 0 means none.
describe("EstimateCard: other taxable income", () => {
  const renderCard = () =>
    render(<EstimateCard records={[]} taxYear="2026-27" election="standard" />);
  const otherIncome = () => screen.getByLabelText(/other taxable income this tax year/i);

  it("leaves the total open until other income is answered", () => {
    renderCard();
    expect(screen.getByText("Not worked out yet")).toBeInTheDocument();
    expect(screen.getByText(/what we can already work out/i)).toBeInTheDocument();
    expect(screen.queryByText("£0.00")).not.toBeInTheDocument();
  });

  it("shows the total once the person says they have none", () => {
    renderCard();
    fireEvent.change(otherIncome(), { target: { value: "0" } });
    expect(screen.queryByText("Not worked out yet")).not.toBeInTheDocument();
    expect(screen.getByText("£0.00")).toBeInTheDocument();
  });

  it("counts a salary: £40,000 alone is £5,486 Income Tax", () => {
    renderCard();
    fireEvent.change(otherIncome(), { target: { value: "40,000" } });
    expect(screen.getByText("£5,486.00")).toBeInTheDocument();
  });

  it("with a salary, says PAYE is not taken off yet and shows what the records add", () => {
    const records = [
      { id: "1", date: "2026-05-01", amount: 2000000, kind: "income" as const, category: "turnover", source: "self-employment" as const },
    ];
    render(<EstimateCard records={records} taxYear="2026-27" election="standard" />);
    fireEvent.change(otherIncome(), { target: { value: "40000" } });
    // £60,000 together: £11,432 Income Tax + £445.80 Class 4. The salary alone bears £5,486.
    expect(screen.getByText("£11,877.80")).toBeInTheDocument();
    expect(screen.getByText(/before taking off any tax already paid through PAYE/i)).toBeInTheDocument();
    // Only self-employed (Class 4) National Insurance is in the figure, never a salary's Class 1.
    expect(screen.getByText(/National Insurance on\s+your self-employed profits/i)).toBeInTheDocument();
    expect(screen.getByText(/records add £6,391\.80 of this/i)).toBeInTheDocument();
  });

  it("with no other income, shows no PAYE note", () => {
    renderCard();
    fireEvent.change(otherIncome(), { target: { value: "0" } });
    expect(screen.queryByText(/already paid through PAYE/i)).toBeNull();
  });

  it("keeps the total open and says why when the amount cannot be read", () => {
    renderCard();
    fireEvent.change(otherIncome(), { target: { value: "forty" } });
    expect(screen.getByText(/enter a number, like 40000/i)).toBeInTheDocument();
    expect(screen.getByText("Not worked out yet")).toBeInTheDocument();
  });
});
