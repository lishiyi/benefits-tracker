import { describe, expect, it } from 'vitest';
import { createDemoAppData } from '../data/demoData';
import {
  CURRENT_SCHEMA_VERSION,
  makeBenefitRecordKey,
  type AppData,
} from '../types/models';
import { buildDashboardSnapshot } from './dashboardEngine';

function createFixtureData(): AppData {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    lastModified: '2026-06-26T00:00:00.000Z',
    cards: [
      {
        id: 'card-active',
        name: 'Sample Travel Card',
        issuer: 'Demo Bank',
        nickname: '0000',
        annualFee: 500,
        anniversaryDate: '07-01',
        color: '#1e293b',
        archived: false,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'card-archived',
        name: 'Closed Sample Card',
        issuer: 'Demo Bank',
        nickname: '9999',
        annualFee: 300,
        anniversaryDate: '01-01',
        color: '#64748b',
        archived: true,
        createdAt: '2025-01-01T00:00:00.000Z',
      },
    ],
    benefits: [
      {
        id: 'ben-monthly-urgent',
        cardId: 'card-active',
        title: 'Monthly Rideshare',
        category: 'travel',
        amount: 20,
        currency: 'USD',
        frequency: 'monthly',
      },
      {
        id: 'ben-annual-normal',
        cardId: 'card-active',
        title: 'Annual Airline Credit',
        category: 'travel',
        amount: 200,
        currency: 'USD',
        frequency: 'annual-calendar',
      },
      {
        id: 'ben-skipped',
        cardId: 'card-active',
        title: 'Monthly Streaming',
        category: 'entertainment',
        amount: 15,
        currency: 'USD',
        frequency: 'monthly',
      },
      {
        id: 'ben-completed',
        cardId: 'card-active',
        title: 'Semi-Annual Hotel',
        category: 'hotel',
        amount: 100,
        currency: 'USD',
        frequency: 'semi-annual',
      },
      {
        id: 'ben-archived-card',
        cardId: 'card-archived',
        title: 'Archived Card Perk',
        category: 'dining',
        amount: 50,
        currency: 'USD',
        frequency: 'monthly',
      },
    ],
    benefitRecords: {
      // Partial usage on annual credit ($60 of $200)
      [makeBenefitRecordKey('ben-annual-normal', '2026')]: {
        benefitId: 'ben-annual-normal',
        cycleKey: '2026',
        usedAmount: 60,
        skipped: false,
        updatedAt: '2026-03-10T00:00:00.000Z',
      },
      // Skipped benefit should NOT count toward annual redeemed even if usedAmount > 0
      [makeBenefitRecordKey('ben-skipped', '2026-06')]: {
        benefitId: 'ben-skipped',
        cycleKey: '2026-06',
        usedAmount: 5,
        skipped: true,
        updatedAt: '2026-06-05T00:00:00.000Z',
      },
      // Completed semi-annual benefit ($100 of $100)
      [makeBenefitRecordKey('ben-completed', '2026-H1')]: {
        benefitId: 'ben-completed',
        cycleKey: '2026-H1',
        usedAmount: 100,
        skipped: false,
        updatedAt: '2026-04-01T00:00:00.000Z',
      },
      // Earlier month redemption in 2026 ($20)
      [makeBenefitRecordKey('ben-monthly-urgent', '2026-05')]: {
        benefitId: 'ben-monthly-urgent',
        cycleKey: '2026-05',
        usedAmount: 20,
        skipped: false,
        updatedAt: '2026-05-12T00:00:00.000Z',
      },
    },
    vouchers: [
      {
        id: 'vch-warning',
        cardId: 'card-active',
        title: 'Sample Hotel FNC',
        type: 'fnc',
        value: 250,
        currency: 'USD',
        expirationDate: '2026-07-10', // 14 days from 2026-06-26 -> warning
        status: 'active',
      },
      {
        id: 'vch-used',
        cardId: 'card-active',
        title: 'Sample Used Coupon',
        type: 'coupon',
        value: 50,
        currency: 'USD',
        expirationDate: '2026-08-01',
        status: 'used',
      },
      {
        id: 'vch-expired',
        title: 'Expired Voucher',
        type: 'other',
        value: 40,
        currency: 'USD',
        expirationDate: '2026-01-10',
        status: 'expired',
      },
    ],
  };
}

describe('buildDashboardSnapshot', () => {
  it('excludes archived cards, computes KPI totals, and groups active items by urgency', () => {
    const snapshot = buildDashboardSnapshot(createFixtureData(), '2026-06-26');

    expect(snapshot.activeCards).toHaveLength(1);
    expect(snapshot.kpi.totalAnnualFee).toBe(500);
    // Annual redeemed = 60 (annual) + 100 (H1) + 20 (May) + 50 (used voucher) = 230 (skipped excluded)
    expect(snapshot.kpi.annualRedeemedTotal).toBe(230);
    expect(snapshot.kpi.netValue).toBe(-270);
    expect(snapshot.kpi.recoveryRate).toBe(46);

    // Active remaining = 20 (monthly urgent) + 140 (annual remaining) + 250 (warning voucher) = 410
    expect(snapshot.kpi.currentCycleRemainingTotal).toBe(410);
    expect(snapshot.kpi.activeItemCount).toBe(3);
    expect(snapshot.kpi.urgentItemCount).toBe(1);

    // Urgency buckets
    expect(snapshot.activeGroups.urgent).toHaveLength(1);
    expect(snapshot.activeGroups.urgent[0]?.kind).toBe('benefit');
    expect(snapshot.activeGroups.urgent[0]?.daysRemaining).toBe(4);

    expect(snapshot.activeGroups.warning).toHaveLength(1);
    expect(snapshot.activeGroups.warning[0]?.kind).toBe('voucher');
    expect(snapshot.activeGroups.warning[0]?.daysRemaining).toBe(14);

    expect(snapshot.activeGroups.normal).toHaveLength(1);
    expect(snapshot.activeGroups.normal[0]?.kind).toBe('benefit');

    // Resolved items: completed benefit + skipped benefit + used voucher (expired voucher excluded)
    expect(snapshot.resolvedItems).toHaveLength(3);
  });

  it('respects status filters while keeping portfolio KPI stable', () => {
    const availableOnly = buildDashboardSnapshot(createFixtureData(), '2026-06-26', {
      cardId: 'all',
      status: 'available',
    });
    expect(availableOnly.totalActiveCount).toBe(3);
    expect(availableOnly.totalResolvedCount).toBe(0);
    expect(availableOnly.kpi.annualRedeemedTotal).toBe(230);

    const completedOnly = buildDashboardSnapshot(createFixtureData(), '2026-06-26', {
      cardId: 'all',
      status: 'completed',
    });
    expect(completedOnly.totalActiveCount).toBe(0);
    expect(completedOnly.totalResolvedCount).toBe(3);
  });

  it('produces valid urgency buckets from synthetic demo data', () => {
    const demo = createDemoAppData('2026-05-10');
    const snapshot = buildDashboardSnapshot(demo, '2026-05-10');

    expect(snapshot.activeCards.length).toBeGreaterThanOrEqual(3);
    expect(snapshot.activeGroups.urgent.length).toBeGreaterThanOrEqual(1);
    expect(snapshot.activeGroups.warning.length).toBeGreaterThanOrEqual(1);
    expect(snapshot.activeGroups.normal.length).toBeGreaterThanOrEqual(1);
    expect(snapshot.resolvedItems.length).toBeGreaterThanOrEqual(2);
    expect(snapshot.availableCategories).toContain('机票');
  });

  it('filters benefits and vouchers together by normalized category and exposes ordered availableCategories', () => {
    const fixture = createFixtureData();
    // Add an airline-credit voucher and a flight benefit to verify unified 机票 matching
    fixture.vouchers.push({
      id: 'vch-airline',
      cardId: 'card-active',
      title: 'Sample Airline Credit',
      type: 'airline-credit',
      value: 100,
      currency: 'USD',
      expirationDate: '2026-07-01', // 5 days -> urgent
      status: 'active',
    });
    fixture.benefits[1]!.category = 'airline';

    const full = buildDashboardSnapshot(fixture, '2026-06-26');
    // Present categories: hotel (ben-completed + vch-warning), flight (ben-annual-normal + vch-airline),
    // travel (ben-monthly-urgent), shopping (vch-used coupon), entertainment (ben-skipped)
    expect(full.availableCategories).toEqual(['酒店', '机票', '旅行', '购物', '娱乐']);

    // Filter by 酒店 -> matches active FNC voucher + completed hotel benefit
    const hotelOnly = buildDashboardSnapshot(fixture, '2026-06-26', {
      cardId: 'all',
      status: 'all',
      category: '酒店',
    });
    expect(hotelOnly.totalActiveCount).toBe(1);
    expect(hotelOnly.activeGroups.warning[0]?.kind).toBe('voucher');
    expect(hotelOnly.totalResolvedCount).toBe(1);
    expect(hotelOnly.resolvedItems[0]?.kind).toBe('benefit');
    // KPI stays portfolio-wide
    expect(hotelOnly.kpi.annualRedeemedTotal).toBe(230);

    // Filter by 机票 -> matches active airline benefit (normalized from 'airline') + active airline-credit voucher
    const flightOnly = buildDashboardSnapshot(fixture, '2026-06-26', {
      cardId: 'all',
      status: 'all',
      category: '机票',
    });
    expect(flightOnly.totalActiveCount).toBe(2);
    expect(flightOnly.activeGroups.urgent[0]?.kind).toBe('voucher');
    expect(flightOnly.activeGroups.normal[0]?.kind).toBe('benefit');
    expect(flightOnly.totalResolvedCount).toBe(0);

    // Filter by 购物 -> matches used coupon voucher
    const shoppingOnly = buildDashboardSnapshot(fixture, '2026-06-26', {
      cardId: 'all',
      status: 'all',
      category: '购物',
    });
    expect(shoppingOnly.totalActiveCount).toBe(0);
    expect(shoppingOnly.totalResolvedCount).toBe(1);
    expect(shoppingOnly.resolvedItems[0]?.kind).toBe('voucher');
  });
});
