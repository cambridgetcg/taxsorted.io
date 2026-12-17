import { describe, it, expect } from 'vitest'
import { paymentsOnAccountDates, paymentsOnAccountFromPreviousBill } from '../payments-on-account'
import type { TaxYear } from '../types'

// gov.uk, "Understand your Self Assessment tax bill: payments on account" (checked 2026-12-17):
// https://www.gov.uk/understand-self-assessment-bill/payments-on-account
const THRESHOLD = 100000 // £1,000

describe('payments on account: gov.uk worked example', () => {
  it('a 2023 to 2024 bill of £3,000 → £1,500 due 31 January 2025 and £1,500 due 31 July 2025, towards 2024 to 2025', () => {
    expect(paymentsOnAccountFromPreviousBill('2024-25', 300000, THRESHOLD)).toEqual({
      each: 150000,
      dates: ['2025-01-31', '2025-07-31'],
    })
  })

  it('payments towards 2026-27 fall on 31 January 2027 and 31 July 2027', () => {
    expect(paymentsOnAccountDates('2026-27')).toEqual(['2027-01-31', '2027-07-31'])
  })

  it('carries the century correctly', () => {
    expect(paymentsOnAccountDates('2099-00')).toEqual(['2100-01-31', '2100-07-31'])
  })
})

describe('payments on account: the £1,000 condition', () => {
  it('needs none when last year\'s bill was under £1,000', () => {
    expect(paymentsOnAccountFromPreviousBill('2026-27', 99999, THRESHOLD)).toBeNull()
  })

  it('still needs them when last year\'s bill was exactly £1,000', () => {
    expect(paymentsOnAccountFromPreviousBill('2026-27', 100000, THRESHOLD)).toEqual({
      each: 50000,
      dates: ['2027-01-31', '2027-07-31'],
    })
  })
})

describe('payments on account: malformed input fails loudly', () => {
  it.each(['2026-28', '26-27', '2026/27', '2026-2027'])('rejects tax year %s', (taxYear) => {
    expect(() => paymentsOnAccountDates(taxYear as TaxYear)).toThrow(RangeError)
  })

  it.each([-1, 10.5, Number.NaN])('rejects a previous bill of %s pence', (bill) => {
    expect(() => paymentsOnAccountFromPreviousBill('2026-27', bill, THRESHOLD)).toThrow(RangeError)
  })
})
