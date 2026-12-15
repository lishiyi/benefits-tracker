import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  evaluateCardRenewal,
  evaluateCardRenewals,
  getLatestRecordActivityDate,
  resolveRenewalWindow,
} from './renewalEngine';
import {
  CURRENT_SCHEMA_VERSION,
  makeBenefitRecordKey,
  type AppData,
  type Benefit,
  type BenefitRecord,
  type Card,
  type Voucher,
} from '../types/models';

function createCard(overrides: Partial<Card> = {}): Card {
  return {
    id: 'card-demo-1',
    name: 'Sample Travel Platinum',
    issuer: 'Demo Bank',
    nickname: '0000',
    annualFee: 695,
    anniversaryDate: '06-15',
    color: '#334155',
    archived: false,
    createdAt: '2024-06-15T00:00:00.000Z',
    ...overrides,
  };
}

function createAppData(overrides: Partial<AppData> = {}): AppData {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    lastModified: '2026-06-15T00:00:00.000Z',
    cards: [],
    benefits: [],
    benefitRecords: {},
    vouchers: [],
    ...overrides,
  };
}

describe('renewalEngine — window boundaries', () => {
  it('detects upcoming window 30 days before anniversary and outside at 31 days before', () => {
    const at31Before = resolveRenewalWindow('06-15', '2026-05-15');
    expect(at31Before.phase).toBe('outside');
    expect(at31Before.daysUntilAnniversary).toBe(31);

    const at30Before = resolveRenewalWindow('06-15', '2026-05-16');
    expect(at30Before.phase).toBe('upcoming');
    expect(at30Before.cycleYear).toBe(2026);
    expect(at30Before.anniversaryDate).toBe('2026-06-15');
    expect(at30Before.daysUntilAnniversary).toBe(30);

    const at1Before = resolveRenewalWindow('06-15', '2026-06-14');
    expect(at1Before.phase).toBe('upcoming');
    expect(at1Before.daysUntilAnniversary).toBe(1);
  });

  it('transitions to grace-window on anniversary day through +30 days, and exits at +31 days', () => {
    const onAnniversary = resolveRenewalWindow('06-15', '2026-06-15');
    expect(onAnniversary.phase).toBe('grace-window');
    expect(onAnniversary.cycleYear).toBe(2026);
    expect(onAnniversary.daysUntilAnniversary).toBe(0);
    expect(onAnniversary.daysSinceAnniversary).toBe(0);
    expect(onAnniversary.graceDaysRemaining).toBe(30);

    const at30After = resolveRenewalWindow('06-15', '2026-07-15');
    expect(at30After.phase).toBe('grace-window');
    expect(at30After.cycleYear).toBe(2026);
    expect(at30After.daysSinceAnniversary).toBe(30);
    expect(at30After.graceDaysRemaining).toBe(0);

    const at31After = resolveRenewalWindow('06-15', '2026-07-16');
    expect(at31After.phase).toBe('outside');
    expect(at31After.cycleYear).toBe(2027);
    expect(at31After.anniversaryDate).toBe('2027-06-15');
  });

  it('handles cross-year anniversaries in both directions (Dec -> Jan grace-window & Jan -> Dec upcoming)', () => {
    // Anniversary 12-20 checked on 2026-01-05 -> 16 days after 2025-12-20 (grace-window, 14 days left).
    const crossYearGrace = resolveRenewalWindow('12-20', '2026-01-05');
    expect(crossYearGrace.phase).toBe('grace-window');
    expect(crossYearGrace.cycleYear).toBe(2025);
    expect(crossYearGrace.anniversaryDate).toBe('2025-12-20');
    expect(crossYearGrace.daysSinceAnniversary).toBe(16);
    expect(crossYearGrace.graceDaysRemaining).toBe(14);

    // Anniversary 01-10 checked on 2025-12-20 -> 21 days before 2026-01-10 (upcoming).
    const crossYearUpcoming = resolveRenewalWindow('01-10', '2025-12-20');
    expect(crossYearUpcoming.phase).toBe('upcoming');
    expect(crossYearUpcoming.cycleYear).toBe(2026);
    expect(crossYearUpcoming.anniversaryDate).toBe('2026-01-10');
    expect(crossYearUpcoming.daysUntilAnniversary).toBe(21);
  });

  it('clamps leap-day 02-29 anniversaries to 02-28 in non-leap years and preserves 02-29 in leap years', () => {
    // 2025 is non-leap: 02-29 resolves to 2025-02-28.
    const nonLeapDay = resolveRenewalWindow('02-29', '2025-02-28');
    expect(nonLeapDay.phase).toBe('grace-window');
    expect(nonLeapDay.anniversaryDate).toBe('2025-02-28');
    expect(nonLeapDay.graceDaysRemaining).toBe(30);

    const nonLeapGraceEnd = resolveRenewalWindow('02-29', '2025-03-30');
    expect(nonLeapGraceEnd.phase).toBe('grace-window');
    expect(nonLeapGraceEnd.daysSinceAnniversary).toBe(30);
    expect(nonLeapGraceEnd.graceDaysRemaining).toBe(0);

    const nonLeapExited = resolveRenewalWindow('02-29', '2025-03-31');
    expect(nonLeapExited.phase).toBe('outside');

    // 2028 is leap: 02-29 stays 2028-02-29.
    const leapUpcoming = resolveRenewalWindow('02-29', '2028-02-28');
    expect(leapUpcoming.phase).toBe('upcoming');
    expect(leapUpcoming.anniversaryDate).toBe('2028-02-29');
    expect(leapUpcoming.daysUntilAnniversary).toBe(1);
  });
});

describe('renewalEngine — ROI checkup & resolution filtering', () => {
  it('aggregates trailing 12-month posted benefits, personal valuations, vouchers, and retention bonus', () => {
    const card = createCard({
      id: 'card-travel',
      annualFee: 500,
      anniversaryDate: '12-20',
      renewalReviews: [
        {
          id: 'rev-2025',
          cycleYear: 2025,
          anniversaryDate: '2025-12-20',
          annualFee: 500,
          decision: 'undecided',
          retentionOffer: {
            summary: 'Spend $3,000 in 3 months for 30k pts',
            bonusValue: 300,
            minSpend: 3000,
            deadline: '2026-04-05',
          },
        },
      ],
    });

    const benefits: Benefit[] = [
      {
        id: 'ben-dining',
        cardId: card.id,
        title: 'Dining Credit',
        category: '餐饮',
        amount: 200,
        personalValue: 150,
        currency: 'USD',
        frequency: 'annual-calendar',
      },
      {
        id: 'ben-travel',
        cardId: card.id,
        title: 'Travel Credit',
        category: '旅行',
        amount: 300,
        currency: 'USD',
        frequency: 'annual-cardmember',
      },
    ];

    const benefitRecords: Record<string, BenefitRecord> = {
      [makeBenefitRecordKey('ben-dining', '2025')]: {
        benefitId: 'ben-dining',
        cycleKey: '2025',
        usedAmount: 200,
        status: 'posted',
        skipped: false,
        updatedAt: '2025-07-01T00:00:00.000Z',
      },
      // Pending credit should NOT count toward confirmed redeemedTotal.
      [makeBenefitRecordKey('ben-travel', 'CM-2025-12-20')]: {
        benefitId: 'ben-travel',
        cycleKey: 'CM-2025-12-20',
        usedAmount: 300,
        entries: [
          { amount: 200, status: 'posted', updatedAt: '2025-12-28T00:00:00.000Z' },
          { amount: 100, status: 'pending', spentDate: '2026-01-02' },
        ],
        skipped: false,
        updatedAt: '2026-01-02T00:00:00.000Z',
      },
    };

    const vouchers: Voucher[] = [
      {
        id: 'vch-fnc',
        cardId: card.id,
        title: 'Free Night Award',
        type: 'fnc',
        value: 250,
        personalValue: 200,
        currency: 'USD',
        expirationDate: '2025-11-30',
        status: 'used',
      },
      {
        id: 'vch-exp',
        cardId: card.id,
        title: 'Expired Coupon',
        type: 'coupon',
        value: 50,
        currency: 'USD',
        expirationDate: '2025-10-01',
        status: 'expired',
      },
    ];

    const state = createAppData({
      cards: [card],
      benefits,
      benefitRecords,
      vouchers,
    });

    // Face valuation mode on 2026-01-05 (cross-year grace-window for 2025-12-20).
    const faceResult = evaluateCardRenewals(state, '2026-01-05', 'face');
    expect(faceResult).toHaveLength(1);
    const evalFace = faceResult[0]!;
    expect(evalFace.phase).toBe('grace-window');
    expect(evalFace.cycleYear).toBe(2025);
    expect(evalFace.metrics.benefitRedeemedTotal).toBe(400); // 200 dining + 200 posted travel
    expect(evalFace.metrics.pendingCreditTotal).toBe(100);
    expect(evalFace.metrics.voucherRedeemedTotal).toBe(250);
    expect(evalFace.metrics.redeemedTotal).toBe(650);
    expect(evalFace.metrics.netValue).toBe(150); // 650 - 500
    expect(evalFace.metrics.retentionBonusValue).toBe(300);
    expect(evalFace.metrics.netValueWithRetention).toBe(450); // 650 + 300 - 500
    expect(evalFace.metrics.recoveryRate).toBe(130);
    expect(evalFace.metrics.expiredVoucherCount).toBe(1);
    expect(evalFace.metrics.expiredVoucherValue).toBe(50);
    expect(evalFace.isResolved).toBe(false);
    expect(evalFace.needsAttention).toBe(true);

    // Personal valuation mode: dining 150 + travel 200 + voucher 200 = 550.
    const evalPersonal = evaluateCardRenewal(card, state, '2026-01-05', 'personal')!;
    expect(evalPersonal.metrics.redeemedTotal).toBe(550);
    expect(evalPersonal.metrics.faceRedeemedTotal).toBe(650);
    expect(evalPersonal.metrics.personalRedeemedTotal).toBe(550);
    expect(evalPersonal.metrics.netValue).toBe(50);
  });

  it('marks card as resolved once a non-undecided decision is recorded for the current cycleYear', () => {
    const decidedCard = createCard({
      id: 'card-decided',
      name: 'Decided Card',
      annualFee: 550,
      anniversaryDate: '06-15',
      renewalReviews: [
        {
          id: 'rev-2026',
          cycleYear: 2026,
          anniversaryDate: '2026-06-15',
          annualFee: 550,
          decision: 'keep',
          decidedAt: '2026-06-10T10:00:00.000Z',
        },
      ],
    });
    const pendingCard = createCard({
      id: 'card-pending',
      name: 'Pending Card',
      annualFee: 395,
      anniversaryDate: '06-20',
    });
    const freeCard = createCard({
      id: 'card-free',
      name: 'No Annual Fee Card',
      annualFee: 0,
      anniversaryDate: '06-15',
    });
    const archivedCard = createCard({
      id: 'card-archived',
      name: 'Archived Card',
      annualFee: 550,
      anniversaryDate: '06-15',
      archived: true,
    });

    const state = createAppData({
      cards: [decidedCard, pendingCard, freeCard, archivedCard],
    });

    const results = evaluateCardRenewals(state, '2026-06-10', 'face');
    // Only non-archived cards with annualFee > 0 in-window are included.
    expect(results.map((r) => r.card.id)).toEqual(['card-pending', 'card-decided']);

    const pendingEval = results.find((r) => r.card.id === 'card-pending')!;
    expect(pendingEval.isResolved).toBe(false);
    expect(pendingEval.needsAttention).toBe(true);

    const decidedEval = results.find((r) => r.card.id === 'card-decided')!;
    expect(decidedEval.isResolved).toBe(true);
    expect(decidedEval.needsAttention).toBe(false);

    // Home radar unresolved list should exclude decidedCard.
    const unresolved = results.filter((r) => r.needsAttention);
    expect(unresolved.map((r) => r.card.id)).toEqual(['card-pending']);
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

describe('renewalEngine — local calendar activity date invariants', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('resolves getLatestRecordActivityDate in local calendar time when falling back to updatedAt', () => {
    const record: BenefitRecord = {
      benefitId: 'ben-year-end',
      cycleKey: 'CM-2026-01-15',
      usedAmount: 200,
      skipped: false,
      updatedAt: '2027-01-01T05:00:00.000Z', // 2026-12-31 21:00 in UTC-8
    };

    withSimulatedUtcOffsetHours(-8, () => {
      expect(getLatestRecordActivityDate(record)).toBe('2026-12-31');
    });
  });

  it('prefers explicit business spentDate over updatedAt and keeps year-end boundary records inside lookback', () => {
    const card = createCard({
      id: 'card-year-end',
      annualFee: 500,
      anniversaryDate: '01-15',
    });
    const benefit: Benefit = {
      id: 'ben-annual',
      cardId: card.id,
      title: 'Annual Travel Credit',
      category: 'travel',
      amount: 300,
      currency: 'USD',
      frequency: 'annual-cardmember',
    };

    const recordWithExplicitSpentDate: BenefitRecord = {
      benefitId: benefit.id,
      cycleKey: 'CM-2025-01-15',
      usedAmount: 150,
      status: 'posted',
      entries: [
        {
          amount: 150,
          status: 'posted',
          spentDate: '2026-12-31',
          updatedAt: '2027-01-04T15:00:00.000Z',
        },
      ],
      skipped: false,
      updatedAt: '2027-01-04T15:00:00.000Z',
    };
    expect(getLatestRecordActivityDate(recordWithExplicitSpentDate)).toBe('2026-12-31');

    // Boundary-overlapping cycle (CM-2025-01-15 starts before 2025-12-31 lookback start)
    // with only a UTC-next-year updatedAt timestamp at local 2026-12-31 21:00 (UTC-8).
    const state = createAppData({
      cards: [card],
      benefits: [benefit],
      benefitRecords: {
        [makeBenefitRecordKey(benefit.id, 'CM-2025-01-15')]: {
          benefitId: benefit.id,
          cycleKey: 'CM-2025-01-15',
          usedAmount: 200,
          skipped: false,
          updatedAt: '2027-01-01T05:00:00.000Z',
        },
      },
    });

    withSimulatedUtcOffsetHours(-8, () => {
      const evaluation = evaluateCardRenewal(card, state, '2026-12-31', 'face')!;
      expect(evaluation.metrics.benefitRedeemedTotal).toBe(200);
    });
  });
});
