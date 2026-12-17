import { describe, it, expect } from 'vitest'
import { residentialFinanceCostReduction } from '../residential-finance-costs'

// gov.uk, "Changes to tax relief for residential landlords: how it's worked out, including case
// studies" (checked 2026-12-17):
// https://www.gov.uk/guidance/changes-to-tax-relief-for-residential-landlords-how-its-worked-out-including-case-studies
//
// The page's examples use an illustrative £11,000 Personal Allowance and, for Jennifer, the
// 2017-18 transition (25% of finance costs not deducted). This step is year-independent, so the
// page's own three amounts go in and the page's own reductions come out. Carry-forwards the page
// does not state are nil because finance costs were the lowest amount.
const pounds = (n: number) => n * 100

describe('residential finance cost reduction: gov.uk worked examples', () => {
  it.each([
    // [example, finance costs, brought forward, property profits, adjusted total income, reduction, carried forward, limited by]
    ['Example 1, Sophia, 2020 to 2021', 20_000, 0, 43_000, 32_000, 4_000, 0, 'finance-costs'],
    ['Example 2, John, 2020 to 2021', 8_000, 0, 16_000, 40_000, 1_600, 0, 'finance-costs'],
    ['Example 3, Jennifer, 2017 to 2018', 2_000, 0, 4_500, 18_500, 400, 0, 'finance-costs'],
    ['Example 4, Brian, 2020 to 2021', 15_000, 0, 13_000, 38_000, 2_600, 2_000, 'property-profits'],
    ['Example 4, Brian, 2021 to 2022', 15_000, 2_000, 22_000, 47_000, 3_400, 0, 'finance-costs'],
  ] as const)('%s', (_example, financeCosts, broughtForward, propertyProfits, adjustedTotalIncome, reduction, carriedForward, limitedBy) => {
    const result = residentialFinanceCostReduction({
      financeCosts: pounds(financeCosts),
      broughtForward: pounds(broughtForward),
      propertyProfits: pounds(propertyProfits),
      adjustedTotalIncome: pounds(adjustedTotalIncome),
      rate: 0.2,
    })
    expect(result.reduction).toBe(pounds(reduction))
    expect(result.carriedForward).toBe(pounds(carriedForward))
    expect(result.limitedBy).toBe(limitedBy)
  })
})

describe('residential finance cost reduction: the adjusted total income limit', () => {
  it('limits the reduction to income above the Personal Allowance and carries the rest forward', () => {
    // gov.uk has no example where adjusted total income is lowest, so this follows its
    // definition: £15,000 rents, £10,000 interest, no other income, £12,570 allowance.
    const result = residentialFinanceCostReduction({
      financeCosts: pounds(10_000),
      propertyProfits: pounds(15_000),
      adjustedTotalIncome: pounds(15_000 - 12_570),
      rate: 0.2,
    })
    expect(result).toEqual({
      relievableAmount: pounds(2_430),
      limitedBy: 'adjusted-total-income',
      reduction: pounds(486),
      carriedForward: pounds(7_570),
    })
  })

  it('relieves nothing and carries everything forward when income is inside the allowance', () => {
    const result = residentialFinanceCostReduction({
      financeCosts: pounds(9_000),
      propertyProfits: pounds(2_000),
      adjustedTotalIncome: pounds(2_000 - 12_570),
      rate: 0.2,
    })
    expect(result.reduction).toBe(0)
    expect(result.carriedForward).toBe(pounds(9_000))
  })

  it('treats a property loss as nil profits', () => {
    const result = residentialFinanceCostReduction({
      financeCosts: pounds(3_000),
      broughtForward: pounds(1_000),
      propertyProfits: pounds(-500),
      adjustedTotalIncome: pounds(20_000),
      rate: 0.2,
    })
    expect(result.limitedBy).toBe('property-profits')
    expect(result.reduction).toBe(0)
    expect(result.carriedForward).toBe(pounds(4_000))
  })
})

describe('residential finance cost reduction: malformed input fails loudly', () => {
  const base = { financeCosts: 100, propertyProfits: 100, adjustedTotalIncome: 100, rate: 0.2 }
  it.each([
    ['negative finance costs', { financeCosts: -1 }],
    ['fractional finance costs', { financeCosts: 10.5 }],
    ['negative brought-forward costs', { broughtForward: -1 }],
    ['fractional property profits', { propertyProfits: 0.1 }],
    ['non-finite adjusted total income', { adjustedTotalIncome: Number.NaN }],
    ['a rate above 100%', { rate: 2 }],
  ])('rejects %s', (_label, change) => {
    expect(() => residentialFinanceCostReduction({ ...base, ...change })).toThrow(RangeError)
  })
})
