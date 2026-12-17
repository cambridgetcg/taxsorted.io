// Payments on account: two advance payments towards a tax year's Self Assessment bill, each
// usually half of the previous year's bill. gov.uk's worked example: a 2023-24 bill of £3,000
// means £1,500 due 31 January 2025 and £1,500 due 31 July 2025, both towards 2024-25.
// Source: https://www.gov.uk/understand-self-assessment-bill/payments-on-account
//
// So the payments towards tax year YYYY-YY fall on 31 January INSIDE that year and 31 July
// after it ends. The first one shares its 31 January with the previous year's balancing
// payment.
//
// None are due when last year's bill was under £1,000, or when more than 80% of last year's
// tax was paid outside Self Assessment. This step is not given tax-at-source figures, so the
// 80% test stays with the caller, which must say it was not evaluated.

import type { Pence, TaxYear } from './types'

export interface PaymentsOnAccount {
  each: Pence
  /** [first payment, second payment], ISO yyyy-mm-dd. */
  dates: [string, string]
}

/** The two payment dates for payments towards `towardsTaxYear` ('2026-27' → 2027-01-31, 2027-07-31). */
export function paymentsOnAccountDates(towardsTaxYear: TaxYear): [string, string] {
  const match = /^(\d{4})-(\d{2})$/.exec(towardsTaxYear)
  const startYear = match ? Number(match[1]) : NaN
  if (!match || (startYear + 1) % 100 !== Number(match[2])) {
    throw new RangeError(`tax year must look like 2026-27, got ${towardsTaxYear}`)
  }
  return [`${startYear + 1}-01-31`, `${startYear + 1}-07-31`]
}

/**
 * Payments on account towards `towardsTaxYear`, worked out from the previous tax year's bill.
 * Returns null when that bill is under `threshold` (£1,000).
 */
export function paymentsOnAccountFromPreviousBill(
  towardsTaxYear: TaxYear,
  previousYearBill: Pence,
  threshold: Pence,
): PaymentsOnAccount | null {
  if (!Number.isSafeInteger(previousYearBill) || previousYearBill < 0) {
    throw new RangeError('previousYearBill must be a non-negative whole number of pence')
  }
  if (previousYearBill < threshold) return null
  return {
    each: Math.round(previousYearBill / 2),
    dates: paymentsOnAccountDates(towardsTaxYear),
  }
}
