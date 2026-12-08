import type { PreparationDraft } from "./return-preparation";

export interface HandoverOption {
  id: "preparation-summary" | "tax-passport" | "workspace-backup";
  title: string;
  href: string;
  actionLabel: string;
  scope: string;
  format: string;
  custody: string;
  useWhen: string;
}

/**
 * Clarifies the three distinct local export/handover artifacts so people never
 * confuse a plaintext summary, a general Passport handover and an encrypted backup.
 */
export const HANDOVER_AND_COPY_OPTIONS: readonly HandoverOption[] = [
  {
    id: "preparation-summary",
    title: "Year-specific preparation summary",
    href: "/prepare",
    actionLabel: "Open return preparation",
    scope: "One tax year (2025–26 or 2026–27): circumstances, employment checks, tasks and questions.",
    format: "Plain-text file (.txt)",
    custody: "Unencrypted; not a restorable backup and not a filed return.",
    useWhen: "You want a readable note of what you checked and what questions remain for one tax year.",
  },
  {
    id: "tax-passport",
    title: "Tax Position Passport",
    href: "/passport",
    actionLabel: "Open Tax Position Passport",
    scope: "General income-source map, evidence notes and optional MTD Income Tax check (not tied to one year).",
    format: "Versioned JSON and printable handover",
    custody: "Unencrypted; carries no name, UTR or NINO, and does not grant adviser authority.",
    useWhen: "You want a structured handover for an accountant or your own records across income sources.",
  },
  {
    id: "workspace-backup",
    title: "Encrypted workspace backup",
    href: "/backups",
    actionLabel: "Open workspace backups",
    scope: "Restorable snapshot of saved Books, Tax Passport, both preparation years and your checklist.",
    format: "Password-protected encrypted file",
    custody: "Encrypted with your password for moving or recovering your workspace — not for emailing as a plain handover.",
    useWhen: "You want to keep a safe recovery copy or move your saved work to another browser or device.",
  },
] as const;

export interface P45CheckPrompt {
  id: string;
  label: string;
  detail: string;
}

/**
 * Bounded, plain-English prompts for a P45 entry in /prepare.
 * P45 documents remain intentionally unreviewable under taxsorted.return-preparation/1
 * because pay and tax can overlap with a later employer's P60.
 */
export const P45_FOLLOW_UP_CHECKS: readonly P45CheckPrompt[] = [
  {
    id: "p45-part",
    label: "Keep Part 1A for your records",
    detail: "Part 1A is the employee copy showing your leaving date, tax code, total pay to date and total tax to date.",
  },
  {
    id: "p45-leaving-date",
    label: "Check which tax year the leaving date falls in",
    detail: "A UK tax year runs from 6 April to 5 April. Make sure the leaving date matches the preparation year you selected.",
  },
  {
    id: "p45-overlap",
    label: "Watch for overlap with a later P60",
    detail: "If you started another job in the same tax year and gave them Parts 2 and 3, your later P60's 'Total for year' can include pay from the earlier job — compare both documents before adding figures together.",
  },
  {
    id: "p45-extra-items",
    label: "Note anything outside standard PAYE figures",
    detail: "Final holiday pay, termination/redundancy payments, benefits (P11D) or student loan deductions may need a separate check with HMRC or an adviser.",
  },
] as const;

export interface ContextualFlowLink {
  id: string;
  title: string;
  detail: string;
  href: string;
  actionLabel: string;
}

/**
 * Derives read-only links from the open preparation draft to sibling TaxSorted
 * tools without copying facts, mutating storage or implying filing readiness.
 */
export function contextualPreparationLinks(draft: PreparationDraft): ContextualFlowLink[] {
  const links: ContextualFlowLink[] = [];

  if (draft.circumstances.trading === "yes" || draft.circumstances.trading === "unknown") {
    links.push({
      id: "books-self-employment",
      title: "Organise sole-trader money records",
      detail: "Keep trading income and expenses separate in Money records. Nothing is copied automatically from this preparation draft.",
      href: "/books/workspace?activity=self-employment",
      actionLabel: "Open sole-trader Books",
    });
  }

  if (draft.circumstances.property === "yes" || draft.circumstances.property === "unknown") {
    links.push({
      id: "books-uk-property",
      title: "Organise UK property money records",
      detail: "Keep property rent and costs separate in Money records. Nothing is copied automatically from this preparation draft.",
      href: "/books/workspace?activity=uk-property",
      actionLabel: "Open UK property Books",
    });
  }

  links.push(
    {
      id: "passport-handover",
      title: "Build a general Tax Position Passport",
      detail: "Keep a year-independent income-source map, evidence notes and MTD check in a printable or JSON handover.",
      href: "/passport",
      actionLabel: "Open Tax Position Passport",
    },
    {
      id: "official-filing-routes",
      title: "Find the official HMRC filing route",
      detail: "TaxSorted does not file your annual return yet. See the exact official GOV.UK routes and filing state definitions.",
      href: "/file#official-filing",
      actionLabel: "View File and pay routes",
    },
  );

  return links;
}
