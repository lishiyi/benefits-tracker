import { describe, expect, it } from 'vitest';
import type { BenefitRadarItem, VoucherRadarItem } from '../engine/dashboardEngine';
import {
  COLLAPSED_SECTIONS_STORAGE_KEY,
  RADAR_GROUP_BY_STORAGE_KEY,
  computePendingSubtotal,
  computeSectionSubtotal,
  isSectionCollapsed,
  readCollapsedSections,
  readRadarGroupBy,
  writeCollapsedSections,
  writeRadarGroupBy,
} from './DashboardView';

function createMockBenefitItem(
  remainingAmount: number,
  pendingAmount: number = 0,
): BenefitRadarItem {
  const usedAmount = 100 - remainingAmount;
  const postedAmount = Math.max(0, usedAmount - pendingAmount);
  const postedProgressPercent = Math.round((postedAmount / 100) * 100);
  const progressPercent = Math.round((usedAmount / 100) * 100);
  return {
    kind: 'benefit',
    id: `benefit::b1::2026-Q4`,
    benefit: {
      id: 'b1',
      cardId: 'c1',
      title: 'Sample Quarterly Credit',
      category: 'Dining',
      amount: 100,
      currency: 'USD',
      frequency: 'quarterly',
    },
    card: {
      id: 'c1',
      name: 'Sample Travel Card',
      issuer: 'Sample Bank',
      nickname: '0000',
      annualFee: 95,
      anniversaryDate: '01-15',
      color: '#2563eb',
      archived: false,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    cycle: {
      cycleKey: '2026-Q4',
      startDate: '2026-10-01',
      endDate: '2026-12-31',
      daysRemaining: 18,
      urgency: 'warning',
    },
    postedAmount,
    pendingAmount,
    usedAmount,
    remainingAmount,
    pendingDays: pendingAmount > 0 ? 5 : 0,
    isPendingOverdue: false,
    effectiveTotalAmount: 100,
    effectivePostedAmount: postedAmount,
    effectivePendingAmount: pendingAmount,
    effectiveUsedAmount: usedAmount,
    effectiveRemainingAmount: remainingAmount,
    personalTotalAmount: 100,
    postedProgressPercent,
    pendingProgressPercent: Math.max(0, progressPercent - postedProgressPercent),
    progressPercent,
    status:
      remainingAmount === 0 && pendingAmount > 0
        ? 'awaiting-credit'
        : remainingAmount < 100
          ? 'partial'
          : 'pending',
    daysRemaining: 18,
    urgency: 'warning',
  };
}

function createMockVoucherItem(value: number): VoucherRadarItem {
  return {
    kind: 'voucher',
    id: 'voucher::v1',
    voucher: {
      id: 'v1',
      title: 'Sample Hotel Certificate',
      type: 'fnc',
      value,
      currency: 'USD',
      expirationDate: '2026-12-31',
      status: 'active',
    },
    effectiveValue: value,
    personalValueTotal: value,
    daysRemaining: 18,
    urgency: 'warning',
    status: 'active',
  };
}

describe('DashboardView radar helpers', () => {
  it('computes section subtotal across benefits (remainingAmount) and vouchers (value)', () => {
    const items = [
      createMockBenefitItem(75.5),
      createMockBenefitItem(24.5),
      createMockVoucherItem(220),
    ];
    expect(computeSectionSubtotal(items)).toBe(320);
    expect(computeSectionSubtotal([])).toBe(0);
    expect(
      computePendingSubtotal([
        createMockBenefitItem(0, 40),
        createMockBenefitItem(50, 25.5),
      ]),
    ).toBe(65.5);
  });

  it('persists and reads collapsed sections defensively', () => {
    const map = new Map<string, string>();
    const mockStorage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, value);
      },
    };

    expect(readCollapsedSections(mockStorage)).toEqual([]);

    writeCollapsedSections(['warning', 'normal'], mockStorage);
    expect(map.get(COLLAPSED_SECTIONS_STORAGE_KEY)).toBe('["warning","normal"]');
    expect(readCollapsedSections(mockStorage)).toEqual(['warning', 'normal']);

    // Filters unknown / duplicate values
    map.set(
      COLLAPSED_SECTIONS_STORAGE_KEY,
      JSON.stringify(['urgent', 'invalid', 'urgent', 123]),
    );
    expect(readCollapsedSections(mockStorage)).toEqual(['urgent']);

    // Handles corrupted JSON gracefully
    map.set(COLLAPSED_SECTIONS_STORAGE_KEY, '{broken');
    expect(readCollapsedSections(mockStorage)).toEqual([]);

    // Handles throwing storage gracefully
    const throwingStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(readCollapsedSections(throwingStorage)).toEqual([]);
    expect(() => writeCollapsedSections(['normal'], throwingStorage)).not.toThrow();
  });

  it('ignores collapsed state when filtering by a single card or specific category', () => {
    const collapsed = ['warning', 'normal'] as const;
    expect(isSectionCollapsed('warning', collapsed, 'all')).toBe(true);
    expect(isSectionCollapsed('urgent', collapsed, 'all')).toBe(false);
    expect(isSectionCollapsed('warning', collapsed, 'card-1')).toBe(false);
    expect(isSectionCollapsed('normal', collapsed, 'card-1')).toBe(false);
    expect(isSectionCollapsed('warning', collapsed, 'all', '机票')).toBe(false);
    expect(isSectionCollapsed('normal', collapsed, 'all', 'all')).toBe(true);
  });

  it('persists and reads radar groupBy mode defensively', () => {
    const map = new Map<string, string>();
    const mockStorage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, value);
      },
    };

    expect(readRadarGroupBy(mockStorage)).toBe('urgency');
    writeRadarGroupBy('category', mockStorage);
    expect(map.get(RADAR_GROUP_BY_STORAGE_KEY)).toBe('category');
    expect(readRadarGroupBy(mockStorage)).toBe('category');

    map.set(RADAR_GROUP_BY_STORAGE_KEY, 'unknown-mode');
    expect(readRadarGroupBy(mockStorage)).toBe('urgency');

    const throwingStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(readRadarGroupBy(throwingStorage)).toBe('urgency');
    expect(() => writeRadarGroupBy('category', throwingStorage)).not.toThrow();
  });
});
