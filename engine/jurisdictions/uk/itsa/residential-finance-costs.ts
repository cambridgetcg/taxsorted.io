// Residential finance costs ("Section 24"). An individual landlord cannot deduct mortgage
// interest and other residential finance costs from property profits. Instead, Income Tax is
// reduced by the basic rate of the LOWEST of three amounts:
//
//   1. finance costs not deducted this year, plus any brought forward;
//   2. property profits for the year;
//   3. adjusted total income — "the income (after losses and reliefs, and excluding savings
//      and dividends income) that exceeds your personal allowance".
//
// When the reduction is limited by property profits or adjusted total income, "the difference
// between that figure and 'finance costs' is carried forward" to later years.
// Source: https://www.gov.uk/guidance/changes-to-tax-relief-for-residential-landlords-how-its-worked-out-including-case-studies
//
// Adjusted TOTAL income is not adjusted NET income: it is measured after the Personal
// Allowance. Using adjusted net income overstates the third amount and silently drops the
// carry-forward for landlords whose income sits near the allowance.
//
// This step is year-independent: the caller supplies the year's basic rate, and its own
// measure of adjusted total income. The reduction "can't be used to create a tax refund", so
// the caller still caps it at the Income Tax actually due.

import type { Pence } from './types'

export interface FinanceCostReductionInput {
  /** Residential finance costs for this year that were not deducted from rental income. */
  financeCosts: Pence
  /** Unrelieved finance costs carried forward from earlier years. Default 0. */
  broughtForward?: Pence
  /** Property business profits for the year. A loss counts as nil. */
  propertyProfits: Pence
  /** Non-savings, non-dividend income above the Personal Allowance. Negative counts as nil. */
  adjustedTotalIncome: Pence
  /** The basic rate the reduction is given at, e.g. 0.2. */
  rate: number
}

export interface FinanceCostReduction {
  /** The lowest of the three amounts. */
  relievableAmount: Pence
  /** Which amount was lowest. Ties go to finance costs, so nothing is carried forward. */
  limitedBy: 'finance-costs' | 'property-profits' | 'adjusted-total-income'
  /** rate × relievable amount, before the caller caps it at the Income Tax due. */
  reduction: Pence
  /** Finance costs (including any brought forward) not covered by the relievable amount. */
  carriedForward: Pence
}

function wholePence(value: number, label: string, { allowNegative }: { allowNegative: boolean }): Pence {
  if (!Number.isSafeInteger(value) || (!allowNegative && value < 0)) {
    throw new RangeError(
      `${label} must be ${allowNegative ? 'a whole' : 'a non-negative whole'} number of pence`,
    )
  }
  return value
}

export function residentialFinanceCostReduction(input: FinanceCostReductionInput): FinanceCostReduction {
  if (!Number.isFinite(input.rate) || input.rate < 0 || input.rate > 1) {
    throw new RangeError('rate must be a fraction between 0 and 1')
  }
  const financeCosts =
    wholePence(input.financeCosts, 'financeCosts', { allowNegative: false })
    + wholePence(input.broughtForward ?? 0, 'broughtForward', { allowNegative: false })
  const propertyProfits = Math.max(0, wholePence(input.propertyProfits, 'propertyProfits', { allowNegative: true }))
  const adjustedTotalIncome = Math.max(
    0,
    wholePence(input.adjustedTotalIncome, 'adjustedTotalIncome', { allowNegative: true }),
  )

  let limitedBy: FinanceCostReduction['limitedBy'] = 'finance-costs'
  let relievableAmount = financeCosts
  if (propertyProfits < relievableAmount) {
    limitedBy = 'property-profits'
    relievableAmount = propertyProfits
  }
  if (adjustedTotalIncome < relievableAmount) {
    limitedBy = 'adjusted-total-income'
    relievableAmount = adjustedTotalIncome
  }

  return {
    relievableAmount,
    limitedBy,
    reduction: Math.round(relievableAmount * input.rate),
    carriedForward: financeCosts - relievableAmount,
  }
}
