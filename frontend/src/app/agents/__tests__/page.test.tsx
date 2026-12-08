// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import AgentsDoorwayPage from "../page";

describe("Machine doorway (/agents) page", () => {
  it("leaves the single main landmark to the shared site layout and has one h1", () => {
    const { container } = render(<AgentsDoorwayPage />);

    expect(container.querySelector("main")).toBeNull();
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    expect(
      screen.getByRole("heading", { level: 1, name: /one engine\. two worlds\./i }),
    ).toBeInTheDocument();
  });

  it("exposes all zero-auth machine discovery doors and OpenAPI specs", () => {
    render(<AgentsDoorwayPage />);

    expect(screen.getByRole("link", { name: /^GET \/v1\/wake$/i })).toHaveAttribute(
      "href",
      "https://api.taxsorted.io/v1/wake",
    );
    expect(
      screen.getByRole("link", { name: /^GET \/v1\/agent\/tools$/i }),
    ).toHaveAttribute("href", "https://api.taxsorted.io/v1/agent/tools");
    expect(screen.getByRole("link", { name: /read \/llms\.txt/i })).toHaveAttribute(
      "href",
      "/llms.txt",
    );
    expect(screen.getByRole("link", { name: /read \/agent\.txt/i })).toHaveAttribute(
      "href",
      "/agent.txt",
    );
    expect(
      screen.getByRole("link", { name: /open public read openapi 3\.1/i }),
    ).toHaveAttribute("href", "https://api.taxsorted.io/openapi-public.json");
    expect(
      screen.getByRole("link", { name: /open full openapi 3\.1/i }),
    ).toHaveAttribute("href", "https://api.taxsorted.io/openapi.json");
  });

  it("explains Both Worlds custody boundaries and hard walls honestly", () => {
    const { container } = render(<AgentsDoorwayPage />);
    const text = container.textContent ?? "";

    expect(screen.getByRole("link", { name: /get a free api key/i })).toHaveAttribute(
      "href",
      "/developers",
    );
    expect(text).toContain("MTD for Income Tax readiness");
    expect(text).toContain("Residential SDLT");
    expect(text).toContain("POST /v1/uk/personal-tax/thresholds");
    expect(text).toContain("POST /v1/uk/vat/validate");
    expect(text).toContain("Browser & desktop local only");
    expect(text).toContain("HMRC sandbox · not production filing");
    expect(text).toContain("source_review_required");
    expect(text).toContain("usedForTraining: false");
    expect(text).toContain("collaborator access");
  });

  it("links back to Services via the breadcrumb trail", () => {
    render(<AgentsDoorwayPage />);

    const trail = screen.getByRole("navigation", { name: /you are here/i });
    expect(trail).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Services" })).toHaveAttribute(
      "href",
      "/services",
    );
  });
});
