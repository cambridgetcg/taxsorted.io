import { describe, expect, it } from "vitest";
import { createPreparationDraft } from "../return-preparation";
import {
  HANDOVER_AND_COPY_OPTIONS,
  P45_FOLLOW_UP_CHECKS,
  contextualPreparationLinks,
} from "../tax-flow-guidance";

describe("tax flow guidance", () => {
  it("distinguishes preparation summary, Tax Position Passport and encrypted workspace backup", () => {
    expect(HANDOVER_AND_COPY_OPTIONS.map((o) => o.id)).toEqual([
      "preparation-summary",
      "tax-passport",
      "workspace-backup",
    ]);
    expect(HANDOVER_AND_COPY_OPTIONS.map((o) => o.href)).toEqual([
      "/prepare",
      "/passport",
      "/backups",
    ]);
    expect(HANDOVER_AND_COPY_OPTIONS[0].custody).toMatch(/unencrypted/i);
    expect(HANDOVER_AND_COPY_OPTIONS[1].custody).toMatch(/unencrypted/i);
    expect(HANDOVER_AND_COPY_OPTIONS[2].custody).toMatch(/encrypted/i);
  });

  it("includes bounded P45 follow-up prompts covering Part 1A, tax year and P60 overlap", () => {
    const text = P45_FOLLOW_UP_CHECKS.map((item) => `${item.label} ${item.detail}`).join(" ");
    expect(text).toMatch(/Part 1A/i);
    expect(text).toMatch(/6 April to 5 April/i);
    expect(text).toMatch(/overlap/i);
    expect(text).toMatch(/P60/i);
  });

  it("derives contextual Books links only when trading or property is Yes or Not sure", () => {
    const empty = createPreparationDraft("2025-26", "prepare-return", "2026-09-30T12:00:00.000Z");
    const baseLinks = contextualPreparationLinks(empty);
    expect(baseLinks.map((l) => l.href)).toEqual(["/passport", "/file#official-filing"]);

    const withTrading = structuredClone(empty);
    withTrading.circumstances.trading = "yes";
    withTrading.circumstances.property = "no";
    expect(contextualPreparationLinks(withTrading).map((l) => l.href)).toEqual([
      "/books/workspace?activity=self-employment",
      "/passport",
      "/file#official-filing",
    ]);

    const withBoth = structuredClone(empty);
    withBoth.circumstances.trading = "unknown";
    withBoth.circumstances.property = "yes";
    const before = structuredClone(withBoth);
    expect(contextualPreparationLinks(withBoth).map((l) => l.href)).toEqual([
      "/books/workspace?activity=self-employment",
      "/books/workspace?activity=uk-property",
      "/passport",
      "/file#official-filing",
    ]);
    expect(withBoth).toEqual(before);
  });
});
