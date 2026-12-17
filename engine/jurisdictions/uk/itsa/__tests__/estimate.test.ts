import { describe, it, expect } from 'vitest'
import { estimateLiability } from '../estimate'

describe('2026-27 liability estimate (rUK)', () => {
  it('sole trader £60,000 profit: IT £11,432, C4 £2,456.60, C2 nil', () => {
    const e = estimateLiability({ taxYear: '2026-27', tradingProfit: 6000000, propertyIncome: 0, propertyExpenses: 0, residentialFinanceCosts: 0, otherNonSavingsIncome: 0 })
    expect(e.incomeTax).toBe(1143200)     // 37700×20% + 9730×40%
    expect(e.class4).toBe(245660)         // 37700×6% + 9730×2%
    expect(e.class2).toBe(0)              // ≥ £7,105 → treated as paid
    expect(e.totalLiability).toBe(1143200 + 245660)
  })
  it('£60,000 case: band-line labels show pounds, never raw pence', () => {
    const e = estimateLiability({ taxYear: '2026-27', tradingProfit: 6000000, propertyIncome: 0, propertyExpenses: 0, residentialFinanceCosts: 0, otherNonSavingsIncome: 0 })
    const basicLine = e.lines.find((l) => l.label.startsWith('Basic rate'))
    expect(basicLine?.label).toContain('£37,700')
    expect(basicLine?.label).not.toMatch(/p @/)
  })
  it('PA tapers at £110,000: PA £7,570, IT £33,432', () => {
    const e = estimateLiability({ taxYear: '2026-27', tradingProfit: 11000000, propertyIncome: 0, propertyExpenses: 0, residentialFinanceCosts: 0, otherNonSavingsIncome: 0 })
    expect(e.personalAllowance).toBe(757000)
    expect(e.incomeTax).toBe(3343200)
  })
  it('does not charge additional rate early at the £125,140 taper endpoint', () => {
    const e = estimateLiability({ taxYear: '2026-27', tradingProfit: 12514000, propertyIncome: 0, propertyExpenses: 0, residentialFinanceCosts: 0, otherNonSavingsIncome: 0 })
    expect(e.personalAllowance).toBe(0)
    expect(e.incomeTax).toBe(4251600)
    expect(e.lines.some((line) => line.label.startsWith('Additional rate'))).toBe(false)
  })
  it('landlord S24: £18,000 rents, £3,000 expenses, £5,000 residential finance → credit £1,000, no carry-forward', () => {
    const e = estimateLiability({ taxYear: '2026-27', tradingProfit: 0, propertyIncome: 1800000, propertyExpenses: 300000, residentialFinanceCosts: 500000, otherNonSavingsIncome: 3000000 })
    expect(e.s24Credit).toBe(100000)      // 20% × min(5000, 15000, adjusted total income 32,430)
    expect(e.s24CarriedForward).toBe(0)
    expect(e.class4).toBe(0)              // property is not trading profit
  })
  it('S24 credit is capped by property profits, remainder carries forward', () => {
    const e = estimateLiability({ taxYear: '2026-27', tradingProfit: 0, propertyIncome: 700000, propertyExpenses: 500000, residentialFinanceCosts: 900000, otherNonSavingsIncome: 3000000 })
    // property profit £2,000 < finance £9,000 → credit 20%×2,000 = £400; £7,000 c/f
    expect(e.s24Credit).toBe(40000)
    expect(e.s24CarriedForward).toBe(700000)
  })
  it('S24 credit is capped by income tax alone, never by NIC (statutory invariant)', () => {
    const e = estimateLiability({ taxYear: '2026-27', tradingProfit: 0, propertyIncome: 200000, propertyExpenses: 0, residentialFinanceCosts: 5000000, otherNonSavingsIncome: 0 })
    expect(e.incomeTax).not.toBeNull()
    expect(e.s24Credit).toBeLessThanOrEqual(e.incomeTax!)
    // £2,000 of income sits inside the Personal Allowance, so adjusted total income is nil:
    // nothing is relieved this year and every pound of finance costs carries forward.
    expect(e.s24Credit).toBe(0)
    expect(e.s24CarriedForward).toBe(5000000)
    expect(e.lines.some(l => /carried forward/i.test(l.label))).toBe(true)
  })
  it('S24 uses adjusted TOTAL income (above the Personal Allowance), not adjusted net income', () => {
    // £15,000 rents, £10,000 mortgage interest, no other income. Adjusted total income is
    // £15,000 − £12,570 = £2,430, the lowest of the three amounts: reduction 20% × £2,430 = £486,
    // and the other £7,570 of finance costs carries forward. Using ANI (£15,000) instead
    // relieved £10,000 on paper and carried nothing forward.
    const e = estimateLiability({ taxYear: '2026-27', tradingProfit: 0, propertyIncome: 1500000, propertyExpenses: 0, residentialFinanceCosts: 1000000, otherNonSavingsIncome: 0 })
    expect(e.incomeTax).toBe(48600)
    expect(e.s24Credit).toBe(48600)
    expect(e.s24CarriedForward).toBe(757000)
    expect(e.totalLiability).toBe(0)
  })
  it('sub-SPT profits: Class 2 voluntary flagged, not charged', () => {
    const e = estimateLiability({ taxYear: '2026-27', tradingProfit: 600000, propertyIncome: 0, propertyExpenses: 0, residentialFinanceCosts: 0, otherNonSavingsIncome: 0 })
    expect(e.class2).toBe(0)
    expect(e.lines.map(l => l.label).join(' ')).toMatch(/voluntary/i)
  })
  it('POA: prior bill £3,000 → two × £1,500 towards 2026-27, on 31 Jan 2027 and 31 Jul 2027', () => {
    // gov.uk's worked example: last year's £3,000 bill → £1,500 due 31 January inside this
    // tax year and £1,500 due 31 July after it ends — not a year later.
    const e = estimateLiability({ taxYear: '2026-27', tradingProfit: 6000000, propertyIncome: 0, propertyExpenses: 0, residentialFinanceCosts: 0, otherNonSavingsIncome: 0, priorYearSaBill: 300000 })
    expect(e.paymentsOnAccount).toEqual({ each: 150000, dates: ['2027-01-31', '2027-07-31'] })
  })
  it('POA: prior bill £900 → none (under £1,000)', () => {
    const e = estimateLiability({ taxYear: '2026-27', tradingProfit: 6000000, propertyIncome: 0, propertyExpenses: 0, residentialFinanceCosts: 0, otherNonSavingsIncome: 0, priorYearSaBill: 90000 })
    expect(e.paymentsOnAccount).toBeNull()
  })
  it('labels itself an estimate', () => {
    const e = estimateLiability({ taxYear: '2026-27', tradingProfit: 100000, propertyIncome: 0, propertyExpenses: 0, residentialFinanceCosts: 0, otherNonSavingsIncome: 0 })
    expect(e.kind).toBe('estimate'); expect(e.scope).toBe('rUK')
  })
})

describe('other income not known yet: unknown is never zero', () => {
  const soleTrader = { taxYear: '2026-27', tradingProfit: 2000000, propertyIncome: 0, propertyExpenses: 0, residentialFinanceCosts: 0 } as const

  it('leaves Income Tax and the total open, and says which fact is missing', () => {
    const e = estimateLiability({ ...soleTrader, otherNonSavingsIncome: null })
    expect(e.missing).toEqual(['otherNonSavingsIncome'])
    expect(e.incomeTax).toBeNull()
    expect(e.personalAllowance).toBeNull()
    expect(e.totalLiability).toBeNull()
    expect(e.lines.some((l) => /Basic rate|Personal Allowance|Adjusted net income/.test(l.label))).toBe(false)
  })

  it('still works out what does not depend on other income: Class 4 and payments on account', () => {
    const e = estimateLiability({ ...soleTrader, otherNonSavingsIncome: null, priorYearSaBill: 300000 })
    const known = estimateLiability({ ...soleTrader, otherNonSavingsIncome: 0, priorYearSaBill: 300000 })
    expect(e.class4).toBe(known.class4)
    expect(e.class4).toBeGreaterThan(0)
    expect(e.class2).toBe(known.class2)
    expect(e.paymentsOnAccount).toEqual({ each: 150000, dates: ['2027-01-31', '2027-07-31'] })
  })

  it('keeps the landlord finance-cost relief open too, because it depends on income above the allowance', () => {
    const e = estimateLiability({ taxYear: '2026-27', tradingProfit: 0, propertyIncome: 1500000, propertyExpenses: 0, residentialFinanceCosts: 1000000, otherNonSavingsIncome: null })
    expect(e.s24Credit).toBeNull()
    expect(e.s24CarriedForward).toBeNull()
    expect(e.lines.some((l) => /Section 24/.test(l.label))).toBe(false)
  })

  it('a salary changes the answer: the same £20,000 profit costs more with a £40,000 salary', () => {
    const alone = estimateLiability({ ...soleTrader, otherNonSavingsIncome: 0 })
    const withSalary = estimateLiability({ ...soleTrader, otherNonSavingsIncome: 4000000 })
    expect(alone.missing).toEqual([])
    expect(alone.totalLiability).toBe(193180)          // £1,486 Income Tax + £445.80 Class 4
    // £60,000 total: Income Tax £11,432. Without the business, a £40,000 salary alone bears
    // £5,486, so the business adds £5,946 Income Tax + £445.80 Class 4 = £6,391.80.
    expect(withSalary.incomeTax).toBe(1143200)
    expect(withSalary.totalLiability! - 548600).toBe(639180)
  })

  it.each([-1, 10.5, Number.NaN, Number.POSITIVE_INFINITY])('rejects other income of %s pence instead of guessing', (bad) => {
    expect(() => estimateLiability({ ...soleTrader, otherNonSavingsIncome: bad })).toThrow(RangeError)
  })

  it('treats a caller that leaves the field out as unknown, never as zero', () => {
    const untyped = { ...soleTrader } as unknown as Parameters<typeof estimateLiability>[0]
    const e = estimateLiability(untyped)
    expect(e.missing).toEqual(['otherNonSavingsIncome'])
    expect(e.totalLiability).toBeNull()
  })
})
