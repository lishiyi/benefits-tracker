import { describe, expect, it } from 'vitest';
import {
  getEffectiveBenefitRemaining,
  getEffectiveBenefitTotal,
  getEffectiveBenefitUsed,
  getEffectiveVoucherValue,
  hasAnyCustomPersonalValuation,
  hasCustomPersonalValue,
} from './valuationEngine';

describe('valuationEngine', () => {
  it('distinguishes undefined (falls back to face amount) from explicit 0', () => {
    expect(getEffectiveBenefitTotal({ amount: 50, personalValue: undefined }, 'personal')).toBe(50);
    expect(getEffectiveBenefitTotal({ amount: 50, personalValue: 0 }, 'personal')).toBe(0);
    expect(getEffectiveBenefitTotal({ amount: 50, personalValue: 30 }, 'personal')).toBe(30);
    expect(getEffectiveBenefitTotal({ amount: 50, personalValue: 0 }, 'face')).toBe(50);

    expect(getEffectiveVoucherValue({ value: 250, personalValue: undefined }, 'personal')).toBe(250);
    expect(getEffectiveVoucherValue({ value: 250, personalValue: 0 }, 'personal')).toBe(0);
    expect(getEffectiveVoucherValue({ value: 250, personalValue: 180 }, 'personal')).toBe(180);
    expect(getEffectiveVoucherValue({ value: 250, personalValue: 180 }, 'face')).toBe(250);
  });

  it('scales partial benefit redemptions proportionally and avoids floating-point drift', () => {
    // $50 face valued at $30 (60%): redeeming $25 face -> $15 used, $15 remaining
    const benefit = { amount: 50, personalValue: 30 };
    expect(getEffectiveBenefitUsed(benefit, 25, 'personal')).toBe(15);
    expect(getEffectiveBenefitRemaining(benefit, 25, 'personal')).toBe(15);

    // Non-terminating ratio: $30 face valued at $10 (1/3): redeeming $10 -> $3.33 used, $6.67 remaining
    const tricky = { amount: 30, personalValue: 10 };
    expect(getEffectiveBenefitUsed(tricky, 10, 'personal')).toBe(3.33);
    expect(getEffectiveBenefitRemaining(tricky, 10, 'personal')).toBe(6.67);

    // Explicit $0 personal valuation: partial or full redemption still yields $0 used and $0 remaining
    const zeroValued = { amount: 100, personalValue: 0 };
    expect(getEffectiveBenefitUsed(zeroValued, 40, 'personal')).toBe(0);
    expect(getEffectiveBenefitRemaining(zeroValued, 40, 'personal')).toBe(0);

    // Over-redemption clamps remaining at 0
    expect(getEffectiveBenefitRemaining(benefit, 75, 'personal')).toBe(0);
  });

  it('protects against division by zero when benefit.amount is 0', () => {
    const zeroAmount = { amount: 0, personalValue: 20 };
    expect(getEffectiveBenefitUsed(zeroAmount, 10, 'personal')).toBe(0);
    expect(getEffectiveBenefitUsed(zeroAmount, 0, 'personal')).toBe(0);
    expect(getEffectiveBenefitRemaining(zeroAmount, 10, 'personal')).toBe(20);
  });

  it('detects custom personal valuations accurately', () => {
    expect(hasCustomPersonalValue(50, undefined)).toBe(false);
    expect(hasCustomPersonalValue(50, 50)).toBe(false);
    expect(hasCustomPersonalValue(50, 30)).toBe(true);
    expect(hasCustomPersonalValue(50, 0)).toBe(true);

    expect(
      hasAnyCustomPersonalValuation({
        benefits: [
          {
            id: 'b1',
            cardId: 'c1',
            title: 'Sample',
            category: '购物',
            amount: 50,
            currency: 'USD',
            frequency: 'semi-annual',
          },
        ],
        vouchers: [],
      }),
    ).toBe(false);

    expect(
      hasAnyCustomPersonalValuation({
        benefits: [],
        vouchers: [
          {
            id: 'v1',
            title: 'Sample FNC',
            type: 'fnc',
            value: 300,
            personalValue: 200,
            currency: 'USD',
            expirationDate: '2026-12-31',
            status: 'active',
          },
        ],
      }),
    ).toBe(true);
  });
});
