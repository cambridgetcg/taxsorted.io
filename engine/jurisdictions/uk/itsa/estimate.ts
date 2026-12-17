// rUK Self Assessment liability estimator: income tax (with PA taper), Class 4 + Class 2 NIC,
// Section 24 residential finance cost credit, and payments-on-account forecast. This is an
// ESTIMATE for planning purposes — HMRC's own calculation is authoritative. M1 covers a single
// taxpayer, rest-of-UK (non-Scottish, non-Welsh-devolved) rates only; savings/dividend income,
// pension contributions and Gift Aid extension of bands are out of scope (documented below).
//
// THE BAND-EDGE SUBTLETY: the basic/higher/additional rate bands apply to TAXABLE income (income
// after Personal Allowance). The higher-rate taxable band runs through £125,140; it is not
// £125,140 minus the full Personal Allowance, because that allowance has already tapered to zero
// at this income. This estimator delegates that shared calculation to uk/personal so the teaching
// page and ITSA estimate cannot drift apart again.
//
// PA TAPER: HMRC rounds the £1-for-every-£2 allowance reduction down to a whole pound, capped at
// [0, fullPA]. Shared handling matters when ANI includes pounds-and-pence values.

import type { Pence, TaxYear } from './types'
import { configFor } from './config'
import { computeRestOfUkNonSavingsIncomeTaxPence } from '../personal/threshold-engine'
import { residentialFinanceCostReduction } from './residential-finance-costs'
import { paymentsOnAccountFromPreviousBill } from './payments-on-account'

export interface EstimateInput {
  taxYear: TaxYear
  tradingProfit: Pence           // cash-basis profit (records already netted by caller)
  propertyIncome: Pence          // property receipts
  propertyExpenses: Pence        // allowable, EXCLUDING residential finance costs
  residentialFinanceCosts: Pence
  /**
   * Other non-savings income for the year, such as a salary or pension, taxed at rUK bands.
   * Required, because unknown is never zero: 0 means the person said there is none; null means
   * nobody has asked yet. With null, every figure that depends on total income stays null and
   * `missing` names the fact still needed.
   */
  otherNonSavingsIncome: Pence | null
  priorYearSaBill?: Pence        // for POA forecast
}

/** A fact the estimate still needs before the figures that depend on it can be worked out. */
export type EstimateMissingFact = 'otherNonSavingsIncome'

export interface Estimate {
  kind: 'estimate'; scope: 'rUK'
  /** Facts still needed. While one is missing, every figure that depends on it is null. */
  missing: EstimateMissingFact[]
  personalAllowance: Pence | null       // after taper
  incomeTax: Pence | null; class4: Pence; class2: Pence
  s24Credit: Pence | null; s24CarriedForward: Pence | null
  totalLiability: Pence | null
  paymentsOnAccount: null | { each: Pence; dates: [string, string] }
  lines: Array<{ label: string; amount: Pence; cite: string }>
}

const round = (n: number): Pence => Math.round(n)

/** Pence -> "£X,XXX" for a whole-pound amount, "£X,XXX.XX" when it isn't — band-line labels only. */
function poundsLabel(p: Pence): string {
  const isWhole = p % 100 === 0
  return `£${(p / 100).toLocaleString('en-GB', {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: isWhole ? 0 : 2,
  })}`
}

export function estimateLiability(input: EstimateInput): Estimate {
  const config = configFor(input.taxYear)
  const lines: Estimate['lines'] = []
  const missing: EstimateMissingFact[] = []

  // --- Step 1: property profit (residential finance costs NOT deducted here — that's Section 24) ---
  const propertyProfit = Math.max(0, input.propertyIncome - input.propertyExpenses)

  // --- Steps 2 to 4 need every non-savings income, so they wait until other income is known. ---
  // `== null` also catches an untyped caller that leaves the field out: unknown is never zero.
  let incomeTaxPart: null | { totalIncome: Pence; personalAllowance: Pence; incomeTax: Pence } = null
  if (input.otherNonSavingsIncome == null) {
    missing.push('otherNonSavingsIncome')
  } else if (!Number.isSafeInteger(input.otherNonSavingsIncome) || input.otherNonSavingsIncome < 0) {
    throw new RangeError('otherNonSavingsIncome must be a non-negative whole number of pence, or null when unknown')
  } else {
    // --- Step 2: total income / ANI. M1 has no pension or Gift Aid inputs, so ANI == total income. ---
    const totalIncome = input.tradingProfit + propertyProfit + input.otherNonSavingsIncome
    const ani = totalIncome
    lines.push({
      label: 'Adjusted net income (M1: no pension contributions or Gift Aid inputs, so ANI = total income)',
      amount: ani,
      cite: config.paTaperThreshold.source,
    })

    // --- Steps 3 and 4: canonical Personal Allowance + rUK non-savings bands ---
    const bandResult = computeRestOfUkNonSavingsIncomeTaxPence({
      totalIncomePence: totalIncome,
      adjustedNetIncomePence: ani,
    })
    const personalAllowance = bandResult.personalAllowancePence
    lines.push({ label: 'Personal Allowance (after taper)', amount: personalAllowance, cite: config.personalAllowance.source })

    const basicSlice = bandResult.basicRateSlicePence
    const higherSlice = bandResult.higherRateSlicePence
    const additionalSlice = bandResult.additionalRateSlicePence
    if (basicSlice > 0) lines.push({ label: `Basic rate: ${poundsLabel(basicSlice)} @ ${config.basicRate.value * 100}%`, amount: bandResult.basicTaxPence, cite: config.basicRate.source })
    if (higherSlice > 0) lines.push({ label: `Higher rate: ${poundsLabel(higherSlice)} @ ${config.higherRate.value * 100}%`, amount: bandResult.higherTaxPence, cite: config.higherRate.source })
    if (additionalSlice > 0) lines.push({ label: `Additional rate: ${poundsLabel(additionalSlice)} @ ${config.additionalRate.value * 100}%`, amount: bandResult.additionalTaxPence, cite: config.additionalRate.source })

    incomeTaxPart = { totalIncome, personalAllowance, incomeTax: bandResult.totalIncomeTaxPence }
  }

  // --- Step 5: Class 4 and Class 2 NIC (trading profit only — property income is not NICable) ---
  const c4Lower = config.class4LowerLimit.value
  const c4Upper = config.class4UpperLimit.value
  const c4MainBand = Math.max(0, Math.min(input.tradingProfit, c4Upper) - c4Lower)
  const c4UpperBand = Math.max(0, input.tradingProfit - c4Upper)
  const c4Main = round(c4MainBand * config.class4MainRate.value)
  const c4UpperTax = round(c4UpperBand * config.class4UpperRate.value)
  const class4 = c4Main + c4UpperTax
  if (class4 > 0) lines.push({ label: 'Class 4 NIC', amount: class4, cite: config.class4MainRate.source })

  const spt = config.class2SmallProfitsThreshold.value
  let class2: Pence = 0
  if (input.tradingProfit >= spt) {
    lines.push({ label: 'Class 2 NIC: treated as paid (profits at or above the Small Profits Threshold)', amount: 0, cite: config.class2SmallProfitsThreshold.source })
  } else {
    const voluntaryAnnual = 52 * config.class2VoluntaryWeekly.value
    lines.push({
      label: `Class 2 NIC: below the Small Profits Threshold, not charged — voluntary Class 2 available at £${(config.class2VoluntaryWeekly.value / 100).toFixed(2)}/week (52 × £${(config.class2VoluntaryWeekly.value / 100).toFixed(2)} = £${(voluntaryAnnual / 100).toFixed(2)}/yr) to protect state pension record`,
      amount: 0,
      cite: config.class2VoluntaryWeekly.source,
    })
  }

  // --- Step 6: Section 24 residential finance cost credit ---
  // The third amount is adjusted TOTAL income: non-savings, non-dividend income above the
  // Personal Allowance (after losses and reliefs). M1 has only non-savings income and no loss
  // or relief inputs, so it is total income less the allowance actually given — not ANI.
  // It depends on total income, so it stays open while other income is unknown.
  let s24Credit: Pence | null = null
  let s24CarriedForward: Pence | null = null
  let totalLiability: Pence | null = null
  if (incomeTaxPart) {
    const { totalIncome, personalAllowance, incomeTax } = incomeTaxPart
    const adjustedTotalIncome = Math.max(0, totalIncome - personalAllowance)
    const s24 = residentialFinanceCostReduction({
      financeCosts: input.residentialFinanceCosts,
      propertyProfits: propertyProfit,
      adjustedTotalIncome,
      rate: config.s24CreditRate.value,
    })
    // Carry-forward is the lowest-of-three remainder — computed before the income-tax cap
    // below, and untouched by it (see residential-finance-costs.ts).
    s24CarriedForward = s24.carriedForward

    // --- liability before the S24 cap ---
    const liabilityBeforeS24 = incomeTax + class4 + class2
    // STATUTORY RULE: the Section 24 credit is a reduction against INCOME TAX only — it never
    // offsets Class 4 or Class 2 NIC (gov.uk "how it's worked out", config.s24CreditRate.source).
    // Cap against incomeTax alone, not against liabilityBeforeS24, so the credit can never exceed
    // the income tax actually due and can never create a refund against NIC.
    s24Credit = Math.min(s24.reduction, incomeTax)

    if (s24.relievableAmount > 0) {
      lines.push({ label: `Section 24 finance cost credit: ${config.s24CreditRate.value * 100}% × min(finance costs, property profit, adjusted total income)`, amount: s24Credit, cite: config.s24CreditRate.source })
    }
    if (s24CarriedForward > 0) {
      lines.push({ label: `Section 24 finance costs carried forward to next year: £${(s24CarriedForward / 100).toFixed(2)}`, amount: s24CarriedForward, cite: config.s24CreditRate.source })
    }

    totalLiability = Math.max(0, liabilityBeforeS24 - s24Credit)
  }

  // --- Step 7: payments on account ---
  // Last year's bill sets the two payments towards THIS tax year: 31 January inside it and
  // 31 July after it ('2026-27' -> 2027-01-31 and 2027-07-31). See payments-on-account.ts.
  const poaThreshold = config.poaThreshold.value
  let paymentsOnAccount: Estimate['paymentsOnAccount'] = null
  const priorYearSaBill = input.priorYearSaBill ?? 0
  const poa = paymentsOnAccountFromPreviousBill(input.taxYear, priorYearSaBill, poaThreshold)
  if (poa) {
    paymentsOnAccount = poa
    lines.push({
      label: 'Payments on account forecast assumes no income is taxed at source (the 80% at-source test is not evaluated — M1 input has no at-source data)',
      amount: poa.each,
      cite: config.poaAtSourceFraction.source,
    })
  } else if (priorYearSaBill > 0) {
    lines.push({ label: `No payments on account: prior year bill below the £${(poaThreshold / 100).toLocaleString('en-GB')} threshold`, amount: 0, cite: config.poaThreshold.source })
  }

  return {
    kind: 'estimate',
    scope: 'rUK',
    missing,
    personalAllowance: incomeTaxPart?.personalAllowance ?? null,
    incomeTax: incomeTaxPart?.incomeTax ?? null,
    class4,
    class2,
    s24Credit,
    s24CarriedForward,
    totalLiability,
    paymentsOnAccount,
    lines,
  }
}
