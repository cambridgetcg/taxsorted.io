export const sdltCalculationRequestExample = {
  effectiveDate: "2026-07-10",
  chargeableConsiderationPence: 29_500_000,
  land: {
    jurisdiction: "england",
    use: "residential",
    interest: "freehold",
    dwellingCount: 1,
  },
  buyerKind: "individual",
  treatment: {
    firstTimeBuyerRelief: "do-not-claim",
    higherRates: "standard",
    nonResidentSurcharge: "do-not-apply",
  },
  specialCases: {
    linkedTransactions: false,
    sharedOwnership: false,
    otherReliefClaimed: false,
    complexConsideration: false,
    transitionalContractMayApply: false,
  },
} as const;

export const mtdIncomeTaxAssessmentRequestExample = {
  schema: "taxsorted.uk.mtd-income-tax.request/1",
  asOfDate: "2026-07-11",
  person: {
    relevantReturnPosition: "required-and-submitted",
    hadNationalInsuranceNumberAtStartOf2026To27: true,
  },
  income: {
    taxYears: {
      "2024-25": {
        basis: "submitted-return",
        residence: "uk-resident",
        selfEmploymentGrossPence: 5_000_001,
        ukPropertyGrossPence: 0,
        foreignPropertyGrossPence: 0,
      },
      "2025-26": {
        basis: "working-estimate",
        residence: "uk-resident",
        selfEmploymentGrossPence: 0,
        ukPropertyGrossPence: 0,
        foreignPropertyGrossPence: 0,
      },
      "2026-27": {
        basis: "working-estimate",
        residence: "uk-resident",
        selfEmploymentGrossPence: 0,
        ukPropertyGrossPence: 0,
        foreignPropertyGrossPence: 0,
      },
    },
    atLeastOneRelevantReturnActivityContinuedAtEntry: true,
    lastRelevantActivityCessationDate: "at-least-one-continues",
    relevantReturnWasAmended: false,
    annualisationOrOtherSpecialRulesMayApply: false,
  },
  exemption: {
    returnIndicators: [],
    digitalExclusion: "not-approved-or-pending",
    otherExemptionApplication: "none",
  },
  reporting: { updatePeriod: "standard" },
} as const;

export const personalTaxThresholdsRequestExample = {
  taxYear: "2026-27",
  individual: {
    totalTaxableIncomePence: 10_500_000,
    reliefAtSourcePensionContributionsNetPence: 400_000,
  },
  hicbcPartner: { status: "none" },
  taxFreeChildcarePartner: { status: "none" },
  annualChildBenefitPence: 143_365,
  taxFreeChildcareChildren: { ordinary: 1, disabled: 0 },
} as const;

export const vatReturnValidateRequestExample = {
  periodKey: "26A1",
  vatDueSales: 1200.5,
  vatDueAcquisitions: 0,
  totalVatDue: 1200.5,
  vatReclaimedCurrPeriod: 450.25,
  netVatDue: 750.25,
  totalValueSalesExVAT: 6003,
  totalValuePurchasesExVAT: 2251,
  totalValueGoodsSuppliedExVAT: 0,
  totalAcquisitionsExVAT: 0,
  finalised: true,
} as const;
