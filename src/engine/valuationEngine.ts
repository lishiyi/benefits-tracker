import type { AppData, Benefit, ValuationMode, Voucher } from '../types/models';

export type { ValuationMode };

/** Rounds a numeric currency amount to 2 decimal places to avoid floating-point drift. */
export function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Computes the effective total valuation of a recurring benefit under the chosen mode.
 * - `'face'`: always uses `benefit.amount`.
 * - `'personal'`: uses `benefit.personalValue ?? benefit.amount` (preserving explicit `0`).
 */
export function getEffectiveBenefitTotal(
  benefit: Pick<Benefit, 'amount' | 'personalValue'>,
  mode: ValuationMode = 'personal',
): number {
  const raw = mode === 'personal' ? (benefit.personalValue ?? benefit.amount) : benefit.amount;
  return Math.max(0, roundCurrency(raw));
}

/**
 * Computes the effective valuation of a voucher under the chosen mode.
 * - `'face'`: always uses `voucher.value`.
 * - `'personal'`: uses `voucher.personalValue ?? voucher.value` (preserving explicit `0`).
 */
export function getEffectiveVoucherValue(
  voucher: Pick<Voucher, 'value' | 'personalValue'>,
  mode: ValuationMode = 'personal',
): number {
  const raw = mode === 'personal' ? (voucher.personalValue ?? voucher.value) : voucher.value;
  return Math.max(0, roundCurrency(raw));
}

/**
 * Computes the effective redeemed valuation for a benefit given its face `usedAmount`.
 * In `'personal'` mode, scales proportionally: `usedAmount * (effectiveTotal / benefit.amount)`,
 * safely returning `0` when `benefit.amount <= 0`.
 */
export function getEffectiveBenefitUsed(
  benefit: Pick<Benefit, 'amount' | 'personalValue'>,
  usedAmount: number,
  mode: ValuationMode = 'personal',
): number {
  const safeUsed = Math.max(0, usedAmount);
  if (safeUsed === 0) {
    return 0;
  }
  if (mode === 'face') {
    return roundCurrency(safeUsed);
  }
  if (benefit.amount <= 0) {
    return 0;
  }
  const effectiveTotal = Math.max(0, benefit.personalValue ?? benefit.amount);
  return roundCurrency(safeUsed * (effectiveTotal / benefit.amount));
}

/**
 * Computes the remaining unredeemed valuation for a benefit in the current cycle.
 * Clamped at `>= 0` after subtracting `effectiveUsed` from `effectiveTotal`.
 */
export function getEffectiveBenefitRemaining(
  benefit: Pick<Benefit, 'amount' | 'personalValue'>,
  usedAmount: number,
  mode: ValuationMode = 'personal',
): number {
  const effectiveTotal = getEffectiveBenefitTotal(benefit, mode);
  const effectiveUsed = getEffectiveBenefitUsed(benefit, usedAmount, mode);
  return Math.max(0, roundCurrency(effectiveTotal - effectiveUsed));
}

/** Returns true when `personalValue` is explicitly set and differs from `faceAmount`. */
export function hasCustomPersonalValue(faceAmount: number, personalValue?: number): boolean {
  if (personalValue === undefined) {
    return false;
  }
  return roundCurrency(Math.max(0, personalValue)) !== roundCurrency(Math.max(0, faceAmount));
}

/** Returns true if at least one benefit or voucher in `data` has a custom personal valuation differing from face value. */
export function hasAnyCustomPersonalValuation(
  data: Pick<AppData, 'benefits' | 'vouchers'>,
): boolean {
  return (
    data.benefits.some((benefit) => hasCustomPersonalValue(benefit.amount, benefit.personalValue)) ||
    data.vouchers.some((voucher) => hasCustomPersonalValue(voucher.value, voucher.personalValue))
  );
}
