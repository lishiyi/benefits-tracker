import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDemoAppData } from '../data/demoData';
import {
  CURRENT_SCHEMA_VERSION,
  makeBenefitRecordKey,
  type AppData,
  type BenefitRecord,
} from '../types/models';
import {
  buildDashboardSnapshot,
  isRecordInYear,
  resolveBenefitRecordBreakdown,
} from './dashboardEngine';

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

  it('switches KPI and radar item values between face and personal valuation modes and hides $0 items when requested', () => {
    const fixture = createFixtureData();
    const withValuations: AppData = {
      ...fixture,
      cards: [fixture.cards[0]!], // id: 'card-active', annualFee: 500
      benefits: [
        {
          id: 'ben-partial',
          cardId: 'card-active',
          title: 'Sample Shopping Credit',
          category: '购物',
          amount: 100,
          personalValue: 60, // 60% valuation
          currency: 'USD',
          frequency: 'semi-annual',
        },
        {
          id: 'ben-zero',
          cardId: 'card-active',
          title: 'Sample Unused Perk',
          category: '娱乐',
          amount: 50,
          personalValue: 0, // $0 personal valuation
          currency: 'USD',
          frequency: 'monthly',
        },
      ],
      benefitRecords: {
        [makeBenefitRecordKey('ben-partial', '2026-H1')]: {
          benefitId: 'ben-partial',
          cycleKey: '2026-H1',
          usedAmount: 50, // 50% redeemed -> face $50, personal $30
          skipped: false,
          updatedAt: '2026-06-10T00:00:00.000Z',
        },
      },
      vouchers: [
        {
          id: 'vch-active',
          cardId: 'card-active',
          title: 'Sample Active Cert',
          type: 'fnc',
          value: 200,
          personalValue: 120,
          currency: 'USD',
          expirationDate: '2026-07-10',
          status: 'active',
        },
        {
          id: 'vch-used',
          cardId: 'card-active',
          title: 'Sample Used Cert',
          type: 'coupon',
          value: 100,
          personalValue: 40,
          currency: 'USD',
          expirationDate: '2026-06-30',
          status: 'used',
        },
      ],
    };

    const faceSnap = buildDashboardSnapshot(withValuations, '2026-06-26', {
      cardId: 'all',
      status: 'all',
      valuationMode: 'face',
    });
    expect(faceSnap.hasCustomValuation).toBe(true);
    // Face redeemed: 50 (benefit) + 100 (used voucher) = 150
    expect(faceSnap.kpi.annualRedeemedTotal).toBe(150);
    expect(faceSnap.kpi.netValue).toBe(-350);
    // Face remaining: 50 (ben-partial) + 50 (ben-zero) + 200 (vch-active) = 300
    expect(faceSnap.kpi.currentCycleRemainingTotal).toBe(300);

    const personalSnap = buildDashboardSnapshot(withValuations, '2026-06-26', {
      cardId: 'all',
      status: 'all',
      valuationMode: 'personal',
      hideZeroValued: false,
    });
    // Personal redeemed: 30 (benefit 50*0.6) + 40 (used voucher) = 70
    expect(personalSnap.kpi.annualRedeemedTotal).toBe(70);
    expect(personalSnap.kpi.netValue).toBe(-430);
    expect(personalSnap.kpi.recoveryRate).toBe(14);
    // Personal remaining: 30 (ben-partial) + 0 (ben-zero) + 120 (vch-active) = 150
    expect(personalSnap.kpi.currentCycleRemainingTotal).toBe(150);
    expect(personalSnap.zeroValuedActiveCount).toBe(1);
    expect(personalSnap.hiddenZeroValuedCount).toBe(0);
    expect(personalSnap.totalActiveCount).toBe(3);

    const hiddenZeroSnap = buildDashboardSnapshot(withValuations, '2026-06-26', {
      cardId: 'all',
      status: 'all',
      valuationMode: 'personal',
      hideZeroValued: true,
    });
    expect(hiddenZeroSnap.zeroValuedActiveCount).toBe(1);
    expect(hiddenZeroSnap.hiddenZeroValuedCount).toBe(1);
    expect(hiddenZeroSnap.totalActiveCount).toBe(2);
    const activeIds = [
      ...hiddenZeroSnap.activeGroups.urgent,
      ...hiddenZeroSnap.activeGroups.warning,
      ...hiddenZeroSnap.activeGroups.normal,
    ].map((item) => item.id);
    expect(activeIds.some((id) => id.includes('ben-zero'))).toBe(false);
  });

  it('treats legacy benefit records without status as posted with zero pending amount', () => {
    const breakdown = resolveBenefitRecordBreakdown(
      {
        benefitId: 'ben-legacy',
        cycleKey: '2026-06',
        usedAmount: 75,
        skipped: false,
        updatedAt: '2026-06-05T10:00:00.000Z',
      },
      '2026-06-26',
    );
    expect(breakdown).toEqual({
      postedAmount: 75,
      pendingAmount: 0,
      usedAmount: 75,
      pendingDays: 0,
      isPendingOverdue: false,
    });
  });

  it('distinguishes pendingDays === 13 (normal pending) vs pendingDays === 14 (isPendingOverdue alert)', () => {
    const fixture = createFixtureData();
    const baseData: AppData = {
      ...fixture,
      cards: [fixture.cards[0]!],
      benefits: [
        {
          id: 'ben-full-pending',
          cardId: 'card-active',
          title: 'Monthly Dining Credit',
          category: '餐饮',
          amount: 50,
          currency: 'USD',
          frequency: 'monthly',
        },
      ],
      benefitRecords: {
        [makeBenefitRecordKey('ben-full-pending', '2026-06')]: {
          benefitId: 'ben-full-pending',
          cycleKey: '2026-06',
          usedAmount: 50,
          status: 'pending',
          spentDate: '2026-06-01',
          entries: [
            {
              amount: 50,
              status: 'pending',
              spentDate: '2026-06-01',
              updatedAt: '2026-06-01T12:00:00.000Z',
            },
          ],
          skipped: false,
          updatedAt: '2026-06-01T12:00:00.000Z',
        },
      },
      vouchers: [],
    };

    // Day 13: 2026-06-01 -> 2026-06-14 === 13 days -> normal pending (not overdue)
    const day13 = buildDashboardSnapshot(baseData, '2026-06-14', {
      cardId: 'all',
      status: 'available',
    });
    expect(day13.pendingCreditCount).toBe(1);
    expect(day13.overduePendingCount).toBe(0);
    expect(day13.overduePendingItems).toHaveLength(0);
    expect(day13.awaitingCreditItems).toHaveLength(1);
    // In 'available' filter, non-overdue fully-spent awaiting-credit item is not mixed into urgent countdown
    expect(day13.totalActiveCount).toBe(0);
    expect(day13.kpi.annualRedeemedTotal).toBe(0);
    expect(day13.kpi.annualPendingTotal).toBe(50);
    expect(day13.kpi.currentCycleRemainingTotal).toBe(0);

    const item13 = day13.pendingCreditItems[0]!;
    expect(item13.postedAmount).toBe(0);
    expect(item13.pendingAmount).toBe(50);
    expect(item13.remainingAmount).toBe(0);
    expect(item13.oldestPendingDate).toBe('2026-06-01');
    expect(item13.pendingDays).toBe(13);
    expect(item13.isPendingOverdue).toBe(false);
    expect(item13.status).toBe('awaiting-credit');

    // Day 14: 2026-06-01 -> 2026-06-15 === 14 days -> triggers isPendingOverdue alert!
    const day14 = buildDashboardSnapshot(baseData, '2026-06-15', {
      cardId: 'all',
      status: 'available',
    });
    expect(day14.pendingCreditCount).toBe(1);
    expect(day14.overduePendingCount).toBe(1);
    expect(day14.overduePendingItems).toHaveLength(1);
    expect(day14.awaitingCreditItems).toHaveLength(0);

    const item14 = day14.overduePendingItems[0]!;
    expect(item14.pendingDays).toBe(14);
    expect(item14.isPendingOverdue).toBe(true);
    expect(item14.status).toBe('awaiting-credit');
  });

  it('computes mixed posted + pending + remaining amounts accurately across face and personal valuation modes', () => {
    const fixture = createFixtureData();
    const mixedData: AppData = {
      ...fixture,
      cards: [fixture.cards[0]!], // annualFee: 500
      benefits: [
        {
          id: 'ben-mixed',
          cardId: 'card-active',
          title: 'Semi-Annual Hotel Credit',
          category: '酒店',
          amount: 100,
          personalValue: 60, // 60% personal valuation
          currency: 'USD',
          frequency: 'semi-annual',
        },
      ],
      benefitRecords: {
        [makeBenefitRecordKey('ben-mixed', '2026-H1')]: {
          benefitId: 'ben-mixed',
          cycleKey: '2026-H1',
          usedAmount: 50,
          status: 'pending',
          spentDate: '2026-06-05',
          entries: [
            {
              amount: 20,
              status: 'posted',
              spentDate: '2026-05-01',
              updatedAt: '2026-05-05T10:00:00.000Z',
            },
            {
              amount: 10,
              status: 'pending',
              spentDate: '2026-06-12',
              updatedAt: '2026-06-12T10:00:00.000Z',
            },
            {
              amount: 20,
              status: 'pending',
              spentDate: '2026-06-05', // earliest pending date -> 10 days on 2026-06-15
              updatedAt: '2026-06-05T10:00:00.000Z',
            },
          ],
          skipped: false,
          updatedAt: '2026-06-12T10:00:00.000Z',
        },
      },
      vouchers: [],
    };

    // Face valuation mode
    const faceSnap = buildDashboardSnapshot(mixedData, '2026-06-15', {
      cardId: 'all',
      status: 'all',
      valuationMode: 'face',
    });
    expect(faceSnap.kpi.annualRedeemedTotal).toBe(20); // strictly posted only
    expect(faceSnap.kpi.annualPendingTotal).toBe(30); // pending footnote
    expect(faceSnap.kpi.recoveryRate).toBe(4); // 20 / 500 = 4%
    expect(faceSnap.kpi.currentCycleRemainingTotal).toBe(50); // unspent remaining only

    const faceItem = faceSnap.pendingCreditItems[0]!;
    expect(faceItem.postedAmount).toBe(20);
    expect(faceItem.pendingAmount).toBe(30);
    expect(faceItem.remainingAmount).toBe(50);
    expect(faceItem.oldestPendingDate).toBe('2026-06-05');
    expect(faceItem.pendingDays).toBe(10);
    expect(faceItem.isPendingOverdue).toBe(false);
    expect(faceItem.status).toBe('partial');
    expect(faceItem.postedProgressPercent).toBe(20);
    expect(faceItem.pendingProgressPercent).toBe(30);
    expect(faceItem.progressPercent).toBe(50);

    // Personal valuation mode (60% ratio): posted = $12, pending = $18, remaining = $30
    const personalSnap = buildDashboardSnapshot(mixedData, '2026-06-15', {
      cardId: 'all',
      status: 'pending-credit',
      valuationMode: 'personal',
    });
    expect(personalSnap.kpi.annualRedeemedTotal).toBe(12);
    expect(personalSnap.kpi.annualPendingTotal).toBe(18);
    expect(personalSnap.kpi.recoveryRate).toBe(2.4); // 12 / 500 = 2.4%
    expect(personalSnap.kpi.currentCycleRemainingTotal).toBe(30);
    expect(personalSnap.totalActiveCount).toBe(0);
    expect(personalSnap.totalResolvedCount).toBe(0);
    expect(personalSnap.pendingCreditItems).toHaveLength(1);
    expect(personalSnap.pendingCreditItems[0]?.effectivePostedAmount).toBe(12);
    expect(personalSnap.pendingCreditItems[0]?.effectivePendingAmount).toBe(18);
    expect(personalSnap.pendingCreditItems[0]?.effectiveRemainingAmount).toBe(30);
  });
});

function withSimulatedUtcOffsetHours<T>(offsetHours: number, run: () => T): T {
  const offsetMs = offsetHours * 60 * 60 * 1000;
  vi.spyOn(Date.prototype, 'getFullYear').mockImplementation(function (this: Date) {
    return new Date(this.getTime() + offsetMs).getUTCFullYear();
  });
  vi.spyOn(Date.prototype, 'getMonth').mockImplementation(function (this: Date) {
    return new Date(this.getTime() + offsetMs).getUTCMonth();
  });
  vi.spyOn(Date.prototype, 'getDate').mockImplementation(function (this: Date) {
    return new Date(this.getTime() + offsetMs).getUTCDate();
  });
  try {
    return run();
  } finally {
    vi.restoreAllMocks();
  }
}

describe('dashboardEngine — local calendar date invariants (no UTC truncation)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('attributes CM-* year-end late-evening UTC+next-year timestamps to the local calendar year', () => {
    // 2026-12-31 21:00 in UTC-8 corresponds to 2027-01-01T05:00:00.000Z in UTC.
    const lateYearEndRecord: BenefitRecord = {
      benefitId: 'ben-cm-travel',
      cycleKey: 'CM-2026-06-01',
      usedAmount: 300,
      skipped: false,
      updatedAt: '2027-01-01T05:00:00.000Z',
    };

    withSimulatedUtcOffsetHours(-8, () => {
      expect(isRecordInYear(lateYearEndRecord, 2026)).toBe(true);
      expect(isRecordInYear(lateYearEndRecord, 2027)).toBe(false);
    });
  });

  it('prefers explicit business spentDate over later updatedAt when classifying CM-* records', () => {
    const confirmedNextYearRecord: BenefitRecord = {
      benefitId: 'ben-cm-travel',
      cycleKey: 'CM-2026-06-01',
      usedAmount: 300,
      status: 'posted',
      entries: [
        {
          amount: 300,
          status: 'posted',
          spentDate: '2026-12-31',
          updatedAt: '2027-01-03T18:00:00.000Z',
        },
      ],
      skipped: false,
      updatedAt: '2027-01-03T18:00:00.000Z',
    };

    expect(isRecordInYear(confirmedNextYearRecord, 2026)).toBe(true);
    expect(isRecordInYear(confirmedNextYearRecord, 2027)).toBe(false);
  });

  it('resolves pending fallback date from updatedAt in local calendar time instead of UTC slice', () => {
    const pendingRecord: BenefitRecord = {
      benefitId: 'ben-pending-tz',
      cycleKey: '2026-12',
      usedAmount: 25,
      status: 'pending',
      skipped: false,
      updatedAt: '2027-01-01T05:00:00.000Z',
    };

    withSimulatedUtcOffsetHours(-8, () => {
      const breakdown = resolveBenefitRecordBreakdown(pendingRecord, '2026-12-31');
      expect(breakdown.oldestPendingDate).toBe('2026-12-31');
      expect(breakdown.pendingDays).toBe(0);
    });
  });
});
