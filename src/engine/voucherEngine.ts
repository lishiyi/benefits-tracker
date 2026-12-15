import {
  calculateDaysRemaining,
  formatCalendarDate,
  getUrgencyLevel,
  parseDateInput,
  type DateInput,
} from './cycleEngine';
import type {
  AppData,
  Card,
  UrgencyLevel,
  ValuationMode,
  Voucher,
  VoucherStatus,
  VoucherType,
} from '../types/models';
import { getEffectiveVoucherValue, roundCurrency } from './valuationEngine';

export type VoucherTypeFilter = 'all' | VoucherType;

export interface VoucherWalletItem {
  voucher: Voucher;
  card?: Card;
  daysRemaining: number;
  urgency: UrgencyLevel;
  /** Effective status after automatically marking overdue active vouchers as expired. */
  effectiveStatus: VoucherStatus;
  /** True when the voucher is still stored as `active` but its expiration date has passed. */
  autoExpired: boolean;
}

export interface VoucherWalletSummary {
  totalCount: number;
  activeCount: number;
  urgentCount: number;
  usedCount: number;
  expiredCount: number;
  /** Sum of face values across all currently active (non-expired, non-used) vouchers. */
  activeTotalValue: number;
  /** Counts per voucher type across all vouchers (active + history) for filter chips. */
  countsByType: Record<VoucherType, number>;
  /** Active counts per voucher type. */
  activeCountsByType: Record<VoucherType, number>;
}

export interface VoucherWalletSnapshot {
  todayIso: string;
  activeVouchers: VoucherWalletItem[];
  historyVouchers: VoucherWalletItem[];
  summary: VoucherWalletSummary;
}

const ALL_VOUCHER_TYPES: readonly VoucherType[] = [
  'fnc',
  'airline-credit',
  'gift-card',
  'coupon',
  'other',
];

/**
 * Resolves a voucher's effective status against `today`:
 * an `active` voucher whose `expirationDate` is strictly before `today` (`daysRemaining < 0`)
 * is automatically treated as `expired`.
 */
export function resolveEffectiveVoucherStatus(
  voucher: Pick<Voucher, 'status' | 'expirationDate'>,
  today: DateInput = new Date(),
): { effectiveStatus: VoucherStatus; daysRemaining: number; autoExpired: boolean } {
  const daysRemaining = calculateDaysRemaining(voucher.expirationDate, today);
  if (voucher.status === 'active' && daysRemaining < 0) {
    return {
      effectiveStatus: 'expired',
      daysRemaining,
      autoExpired: true,
    };
  }
  return {
    effectiveStatus: voucher.status,
    daysRemaining,
    autoExpired: false,
  };
}

/**
 * Returns an updated voucher list with overdue `active` vouchers transitioned to `expired`.
 * Preserves array/object identity when no voucher needs updating.
 */
export function expireOverdueVouchers(
  vouchers: readonly Voucher[],
  today: DateInput = new Date(),
): { vouchers: Voucher[]; expiredIds: string[] } {
  const parsedToday = parseDateInput(today);
  const todayIso = formatCalendarDate(parsedToday);
  const expiredIds: string[] = [];

  const nextVouchers = vouchers.map((voucher) => {
    if (voucher.status === 'active' && calculateDaysRemaining(voucher.expirationDate, todayIso) < 0) {
      expiredIds.push(voucher.id);
      return { ...voucher, status: 'expired' as const };
    }
    return voucher;
  });

  return {
    vouchers: expiredIds.length > 0 ? nextVouchers : [...vouchers],
    expiredIds,
  };
}

function compareActiveVouchers(a: VoucherWalletItem, b: VoucherWalletItem): number {
  if (a.daysRemaining !== b.daysRemaining) {
    return a.daysRemaining - b.daysRemaining;
  }
  if (b.voucher.value !== a.voucher.value) {
    return b.voucher.value - a.voucher.value;
  }
  return a.voucher.title.localeCompare(b.voucher.title);
}

function compareHistoryVouchers(a: VoucherWalletItem, b: VoucherWalletItem): number {
  // Show most recently expiring / used items first.
  if (a.voucher.expirationDate !== b.voucher.expirationDate) {
    return b.voucher.expirationDate.localeCompare(a.voucher.expirationDate);
  }
  if (a.effectiveStatus !== b.effectiveStatus) {
    return a.effectiveStatus === 'used' ? -1 : 1;
  }
  return a.voucher.title.localeCompare(b.voucher.title);
}

/**
 * Pure voucher wallet builder.
 * - Filters by `typeFilter`
 * - Automatically classifies overdue active vouchers as `expired` into `historyVouchers`
 * - Sorts `activeVouchers` ascending by `daysRemaining`
 */
export function buildVoucherWalletSnapshot(
  data: Pick<AppData, 'cards' | 'vouchers'>,
  today: DateInput = new Date(),
  typeFilter: VoucherTypeFilter = 'all',
  valuationMode: ValuationMode = 'face',
): VoucherWalletSnapshot {
  const parsedToday = parseDateInput(today);
  const todayIso = formatCalendarDate(parsedToday);
  const cardById = new Map<string, Card>(data.cards.map((card) => [card.id, card]));

  const countsByType: Record<VoucherType, number> = {
    fnc: 0,
    'airline-credit': 0,
    'gift-card': 0,
    coupon: 0,
    other: 0,
  };
  const activeCountsByType: Record<VoucherType, number> = {
    fnc: 0,
    'airline-credit': 0,
    'gift-card': 0,
    coupon: 0,
    other: 0,
  };

  let activeCount = 0;
  let urgentCount = 0;
  let usedCount = 0;
  let expiredCount = 0;
  let activeTotalValue = 0;

  const activeVouchers: VoucherWalletItem[] = [];
  const historyVouchers: VoucherWalletItem[] = [];

  for (const voucher of data.vouchers) {
    const { effectiveStatus, daysRemaining, autoExpired } = resolveEffectiveVoucherStatus(
      voucher,
      todayIso,
    );
    const urgency = getUrgencyLevel(daysRemaining);
    const card = voucher.cardId ? cardById.get(voucher.cardId) : undefined;

    countsByType[voucher.type] += 1;

    if (effectiveStatus === 'active') {
      activeCount += 1;
      activeCountsByType[voucher.type] += 1;
      activeTotalValue += getEffectiveVoucherValue(voucher, valuationMode);
      if (urgency === 'urgent') {
        urgentCount += 1;
      }
    } else if (effectiveStatus === 'used') {
      usedCount += 1;
    } else {
      expiredCount += 1;
    }

    if (typeFilter !== 'all' && voucher.type !== typeFilter) {
      continue;
    }

    const item: VoucherWalletItem = {
      voucher: autoExpired ? { ...voucher, status: 'expired' } : voucher,
      card,
      daysRemaining,
      urgency,
      effectiveStatus,
      autoExpired,
    };

    if (effectiveStatus === 'active') {
      activeVouchers.push(item);
    } else {
      historyVouchers.push(item);
    }
  }

  activeVouchers.sort(compareActiveVouchers);
  historyVouchers.sort(compareHistoryVouchers);

  return {
    todayIso,
    activeVouchers,
    historyVouchers,
    summary: {
      totalCount: data.vouchers.length,
      activeCount,
      urgentCount,
      usedCount,
      expiredCount,
      activeTotalValue: roundCurrency(activeTotalValue),
      countsByType,
      activeCountsByType,
    },
  };
}

export { ALL_VOUCHER_TYPES };
