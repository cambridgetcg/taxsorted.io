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

export const personalTaxThresholdRequestExample = {
  taxYear: "2026-27",
  individual: {
    totalTaxableIncomePence: 11_200_000,
    netIncomeDeductionsPence: 0,
    reliefAtSourcePensionContributionsNetPence: 960_000,
    giftAidDonationsNetPence: 0,
    tradeUnionOrPoliceReliefAddBackPence: 0,
  },
  hicbcPartner: { status: "none" },
  taxFreeChildcarePartner: { status: "none" },
  annualChildBenefitPence: 225_160,
  childBenefitClaimant: "individual",
  taxFreeChildcareChildren: { ordinary: 2, disabled: 0 },
} as const;

export const vatValidationRequestExample = {
  periodKey: "24A1",
  vatDueSales: 1250.4,
  vatDueAcquisitions: 0,
  totalVatDue: 1250.4,
  vatReclaimedCurrPeriod: 420.15,
  netVatDue: 830.25,
  totalValueSalesExVAT: 6252,
  totalValuePurchasesExVAT: 2101,
  totalValueGoodsSuppliedExVAT: 0,
  totalAcquisitionsExVAT: 0,
  finalised: true,
} as const;
