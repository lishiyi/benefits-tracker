import { describe, expect, it } from 'vitest';
import {
  buildCardsPortfolio,
  calculateCardAnnualRoi,
  calculateDaysUntilNextAnniversary,
  getCyclesPerYear,
} from './cardRoiEngine';
import { buildDashboardSnapshot } from './dashboardEngine';
import {
  CURRENT_SCHEMA_VERSION,
  makeBenefitRecordKey,
  type AppData,
  type Benefit,
  type BenefitRecord,
  type Card,
  type Voucher,
} from '../types/models';

function makeSampleCard(overrides: Partial<Card> = {}): Card {
  return {
    id: 'card-sample-1',
    name: 'Sample Platinum Card',
    issuer: 'Demo Bank',
    nickname: '0000',
    annualFee: 600,
    anniversaryDate: '06-15',
    color: '#334155',
    archived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('cardRoiEngine — calculateDaysUntilNextAnniversary', () => {
  it('computes days until an upcoming anniversary in the same year', () => {
    const result = calculateDaysUntilNextAnniversary('06-15', '2026-06-05');
    expect(result).toEqual({
      daysUntil: 10,
      nextAnniversaryDate: '2026-06-15',
      isToday: false,
    });
  });

  it('returns 0 days and isToday=true on the exact anniversary date', () => {
    const result = calculateDaysUntilNextAnniversary('06-15', '2026-06-15');
    expect(result).toEqual({
      daysUntil: 0,
      nextAnniversaryDate: '2026-06-15',
      isToday: true,
    });
  });

  it('wraps to the following calendar year when the anniversary has already passed', () => {
    const result = calculateDaysUntilNextAnniversary('03-10', '2026-03-11');
    expect(result).toEqual({
      daysUntil: 364,
      nextAnniversaryDate: '2027-03-10',
      isToday: false,
    });
  });

  it('handles leap-day 02-29 anniversaries cleanly in non-leap and leap years', () => {
    // Non-leap year 2026: 02-29 clamps to 2026-02-28
    expect(calculateDaysUntilNextAnniversary('02-29', '2026-02-20')).toEqual({
      daysUntil: 8,
      nextAnniversaryDate: '2026-02-28',
      isToday: false,
    });

    // After 2026-02-28, wraps to 2027-02-28 (also non-leap)
    expect(calculateDaysUntilNextAnniversary('02-29', '2026-03-01')).toEqual({
      daysUntil: 364,
      nextAnniversaryDate: '2027-02-28',
      isToday: false,
    });

    // Leap year 2028: resolves to 2028-02-29
    expect(calculateDaysUntilNextAnniversary('02-29', '2028-02-20')).toEqual({
      daysUntil: 9,
      nextAnniversaryDate: '2028-02-29',
      isToday: false,
    });
  });
});

describe('cardRoiEngine — calculateCardAnnualRoi', () => {
  const card = makeSampleCard({ annualFee: 600 });
  const otherCard = makeSampleCard({ id: 'card-other', name: 'Other Card', annualFee: 95 });

  const benefits: Benefit[] = [
    {
      id: 'ben-monthly',
      cardId: card.id,
      title: 'Monthly Rideshare',
      category: 'Travel',
      amount: 15,
      currency: 'USD',
      frequency: 'monthly',
    },
    {
      id: 'ben-annual',
      cardId: card.id,
      title: 'Annual Airline Fee',
      category: 'Travel',
      amount: 200,
      currency: 'USD',
      frequency: 'annual-calendar',
    },
    {
      id: 'ben-cm',
      cardId: card.id,
      title: 'Cardmember Travel Credit',
      category: 'Travel',
      amount: 300,
      currency: 'USD',
      frequency: 'annual-cardmember',
    },
    {
      id: 'ben-other-card',
      cardId: otherCard.id,
      title: 'Other Card Benefit',
      category: 'Dining',
      amount: 100,
      currency: 'USD',
      frequency: 'annual-calendar',
    },
  ];

  it('calculates partial annual fee recovery accurately and ignores skipped, prior-year, and other-card records', () => {
    const records: Record<string, BenefitRecord> = {
      // Current year monthly redemptions: 15 + 15 = 30
      [makeBenefitRecordKey('ben-monthly', '2026-01')]: {
        benefitId: 'ben-monthly',
        cycleKey: '2026-01',
        usedAmount: 15,
        skipped: false,
        updatedAt: '2026-01-10T00:00:00.000Z',
      },
      [makeBenefitRecordKey('ben-monthly', '2026-02')]: {
        benefitId: 'ben-monthly',
        cycleKey: '2026-02',
        usedAmount: 15,
        skipped: false,
        updatedAt: '2026-02-10T00:00:00.000Z',
      },
      // Skipped record with partial amount -> must be excluded
      [makeBenefitRecordKey('ben-monthly', '2026-03')]: {
        benefitId: 'ben-monthly',
        cycleKey: '2026-03',
        usedAmount: 10,
        skipped: true,
        updatedAt: '2026-03-10T00:00:00.000Z',
      },
      // Prior-year record -> must be excluded
      [makeBenefitRecordKey('ben-monthly', '2025-12')]: {
        benefitId: 'ben-monthly',
        cycleKey: '2025-12',
        usedAmount: 15,
        skipped: false,
        updatedAt: '2025-12-20T00:00:00.000Z',
      },
      // Current year annual calendar partial: 150
      [makeBenefitRecordKey('ben-annual', '2026')]: {
        benefitId: 'ben-annual',
        cycleKey: '2026',
        usedAmount: 150,
        skipped: false,
        updatedAt: '2026-04-01T00:00:00.000Z',
      },
      // Cardmember cycle started in 2025 but redeemed in 2026 -> attributed to 2026 (+200)
      [makeBenefitRecordKey('ben-cm', 'CM-2025-06-15')]: {
        benefitId: 'ben-cm',
        cycleKey: 'CM-2025-06-15',
        usedAmount: 200,
        skipped: false,
        updatedAt: '2026-02-15T00:00:00.000Z',
      },
      // Other card's benefit -> must be excluded
      [makeBenefitRecordKey('ben-other-card', '2026')]: {
        benefitId: 'ben-other-card',
        cycleKey: '2026',
        usedAmount: 100,
        skipped: false,
        updatedAt: '2026-02-01T00:00:00.000Z',
      },
    };

    const roi = calculateCardAnnualRoi(card, benefits, records, [], '2026-05-01');

    expect(roi.currentYear).toBe(2026);
    expect(roi.benefitRedeemedTotal).toBe(380); // 15 + 15 + 150 + 200
    expect(roi.voucherRedeemedTotal).toBe(0);
    expect(roi.annualRedeemedTotal).toBe(380);
    expect(roi.annualFee).toBe(600);
    expect(roi.netValue).toBe(-220);
    expect(roi.remainingToBreakEven).toBe(220);
    expect(roi.recoveryRate).toBe(63.3);
    expect(roi.progressPercent).toBe(63);
    expect(roi.isBrokenEven).toBe(false);
    // 15*12 + 200*1 + 300*1 = 680
    expect(roi.annualPotentialTotal).toBe(680);
  });

  it('marks card as broken even and caps progressPercent at 100 when redemptions + used vouchers exceed annual fee', () => {
    const records: Record<string, BenefitRecord> = {
      [makeBenefitRecordKey('ben-annual', '2026')]: {
        benefitId: 'ben-annual',
        cycleKey: '2026',
        usedAmount: 200,
        skipped: false,
        updatedAt: '2026-03-01T00:00:00.000Z',
      },
      [makeBenefitRecordKey('ben-cm', 'CM-2026-06-15')]: {
        benefitId: 'ben-cm',
        cycleKey: 'CM-2026-06-15',
        usedAmount: 300,
        skipped: false,
        updatedAt: '2026-07-01T00:00:00.000Z',
      },
    };

    const vouchers: Voucher[] = [
      {
        id: 'vch-used',
        cardId: card.id,
        title: 'Demo Free Night',
        type: 'fnc',
        value: 250,
        currency: 'USD',
        expirationDate: '2026-11-30',
        status: 'used',
      },
      {
        id: 'vch-active',
        cardId: card.id,
        title: 'Unused Airline Credit',
        type: 'airline-credit',
        value: 100,
        currency: 'USD',
        expirationDate: '2026-12-31',
        status: 'active',
      },
      {
        id: 'vch-other-card',
        cardId: otherCard.id,
        title: 'Other Card Used Voucher',
        type: 'gift-card',
        value: 50,
        currency: 'USD',
        expirationDate: '2026-10-01',
        status: 'used',
      },
    ];

    const roi = calculateCardAnnualRoi(card, benefits, records, vouchers, '2026-08-15');

    expect(roi.benefitRedeemedTotal).toBe(500);
    expect(roi.voucherRedeemedTotal).toBe(250);
    expect(roi.annualRedeemedTotal).toBe(750);
    expect(roi.netValue).toBe(150);
    expect(roi.remainingToBreakEven).toBe(0);
    expect(roi.isBrokenEven).toBe(true);
    expect(roi.recoveryRate).toBe(125);
    expect(roi.progressPercent).toBe(100);
  });

  it('handles zero-annual-fee cards without division by zero', () => {
    const noFeeCard = makeSampleCard({ id: 'card-free', annualFee: 0 });
    const noFeeBenefit: Benefit = {
      id: 'ben-free',
      cardId: noFeeCard.id,
      title: 'Quarterly Cashback',
      category: 'Dining',
      amount: 25,
      currency: 'USD',
      frequency: 'quarterly',
    };

    const emptyRoi = calculateCardAnnualRoi(noFeeCard, [noFeeBenefit], {}, [], '2026-05-01');
    expect(emptyRoi.annualFee).toBe(0);
    expect(emptyRoi.recoveryRate).toBe(0);
    expect(emptyRoi.progressPercent).toBe(0);
    expect(emptyRoi.isBrokenEven).toBe(true);
    expect(emptyRoi.netValue).toBe(0);
    expect(emptyRoi.annualPotentialTotal).toBe(100);

    const usedRoi = calculateCardAnnualRoi(
      noFeeCard,
      [noFeeBenefit],
      {
        [makeBenefitRecordKey('ben-free', '2026-Q2')]: {
          benefitId: 'ben-free',
          cycleKey: '2026-Q2',
          usedAmount: 25,
          skipped: false,
          updatedAt: '2026-05-01T00:00:00.000Z',
        },
      },
      [],
      '2026-05-01',
    );
    expect(usedRoi.annualRedeemedTotal).toBe(25);
    expect(usedRoi.netValue).toBe(25);
    expect(usedRoi.recoveryRate).toBe(100);
    expect(usedRoi.progressPercent).toBe(100);
    expect(usedRoi.isBrokenEven).toBe(true);
  });

  it('returns accurate cycle multipliers for all five frequencies', () => {
    expect(getCyclesPerYear('monthly')).toBe(12);
    expect(getCyclesPerYear('quarterly')).toBe(4);
    expect(getCyclesPerYear('semi-annual')).toBe(2);
    expect(getCyclesPerYear('annual-calendar')).toBe(1);
    expect(getCyclesPerYear('annual-cardmember')).toBe(1);
  });
});

describe('cardRoiEngine — buildCardsPortfolio & anniversary reactivity', () => {
  it('separates active vs archived cards and immediately reflects anniversaryDate changes in radar countdowns', () => {
    const activeCard = makeSampleCard({
      id: 'card-active',
      anniversaryDate: '06-20',
      annualFee: 550,
    });
    const archivedCard = makeSampleCard({
      id: 'card-archived',
      name: 'Closed Legacy Card',
      anniversaryDate: '01-10',
      annualFee: 95,
      archived: true,
    });
    const cmBenefit: Benefit = {
      id: 'ben-cm-travel',
      cardId: activeCard.id,
      title: 'Cardmember Travel Credit',
      category: 'Travel',
      amount: 300,
      currency: 'USD',
      frequency: 'annual-cardmember',
    };

    const data: AppData = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      lastModified: '2026-06-15T00:00:00.000Z',
      cards: [activeCard, archivedCard],
      benefits: [cmBenefit],
      benefitRecords: {},
      vouchers: [],
    };

    const portfolio = buildCardsPortfolio(data, '2026-06-15');
    expect(portfolio.activeCards).toHaveLength(1);
    expect(portfolio.archivedCards).toHaveLength(1);
    expect(portfolio.totalActiveAnnualFee).toBe(550);
    // Next anniversary 2026-06-20 is 5 days away; current CM cycle ends 2026-06-19 (4 days remaining)
    expect(portfolio.activeCards[0]?.anniversary.daysUntil).toBe(5);
    expect(portfolio.activeCards[0]?.benefitItems[0]?.daysRemaining).toBe(4);

    // Simulate editing anniversaryDate to 07-15 -> both portfolio & dashboard radar immediately recalculate
    const updatedData: AppData = {
      ...data,
      cards: data.cards.map((c) =>
        c.id === activeCard.id ? { ...c, anniversaryDate: '07-15' } : c,
      ),
    };
    const updatedRadar = buildDashboardSnapshot(updatedData, '2026-06-15');
    const radarBenefit = updatedRadar.activeGroups.warning[0];
    expect(radarBenefit?.kind).toBe('benefit');
    expect(radarBenefit?.daysRemaining).toBe(29); // ends 2026-07-14
  });

  it('calculates single-card ROI using personal valuation when valuationMode is personal', () => {
    const sampleCard = makeSampleCard({ id: 'card-pv', annualFee: 500 });
    const sampleBenefits: Benefit[] = [
      {
        id: 'ben-pv-1',
        cardId: sampleCard.id,
        title: 'Sample Credit A',
        category: '购物',
        amount: 200,
        personalValue: 100, // 50%
        currency: 'USD',
        frequency: 'annual-calendar',
      },
      {
        id: 'ben-pv-zero',
        cardId: sampleCard.id,
        title: 'Sample Credit B',
        category: '娱乐',
        amount: 100,
        personalValue: 0, // $0
        currency: 'USD',
        frequency: 'annual-calendar',
      },
    ];
    const records: Record<string, BenefitRecord> = {
      [makeBenefitRecordKey('ben-pv-1', '2026')]: {
        benefitId: 'ben-pv-1',
        cycleKey: '2026',
        usedAmount: 100, // 50% redeemed -> face $100, personal $50
        skipped: false,
        updatedAt: '2026-04-01T00:00:00.000Z',
      },
      [makeBenefitRecordKey('ben-pv-zero', '2026')]: {
        benefitId: 'ben-pv-zero',
        cycleKey: '2026',
        usedAmount: 100, // face $100, personal $0
        skipped: false,
        updatedAt: '2026-04-01T00:00:00.000Z',
      },
    };
    const vouchers: Voucher[] = [
      {
        id: 'vch-pv',
        cardId: sampleCard.id,
        title: 'Sample Used Voucher',
        type: 'fnc',
        value: 300,
        personalValue: 200,
        currency: 'USD',
        expirationDate: '2026-11-01',
        status: 'used',
      },
    ];

    const faceRoi = calculateCardAnnualRoi(
      sampleCard,
      sampleBenefits,
      records,
      vouchers,
      '2026-06-15',
      'face',
    );
    expect(faceRoi.annualRedeemedTotal).toBe(500);
    expect(faceRoi.netValue).toBe(0);
    expect(faceRoi.isBrokenEven).toBe(true);

    const personalRoi = calculateCardAnnualRoi(
      sampleCard,
      sampleBenefits,
      records,
      vouchers,
      '2026-06-15',
      'personal',
    );
    expect(personalRoi.benefitRedeemedTotal).toBe(50);
    expect(personalRoi.voucherRedeemedTotal).toBe(200);
    expect(personalRoi.annualRedeemedTotal).toBe(250);
    expect(personalRoi.netValue).toBe(-250);
    expect(personalRoi.isBrokenEven).toBe(false);
    expect(personalRoi.recoveryRate).toBe(50);
    expect(personalRoi.annualPotentialTotal).toBe(100);
  });

  it('counts only posted amounts in annualRedeemedTotal and tracks pendingCreditTotal separately', () => {
    const sampleCard = makeSampleCard({ id: 'card-pending-roi', annualFee: 500 });
    const sampleBenefits: Benefit[] = [
      {
        id: 'ben-pending-roi',
        cardId: sampleCard.id,
        title: 'Annual Hotel Credit',
        category: '酒店',
        amount: 200,
        personalValue: 100, // 50%
        currency: 'USD',
        frequency: 'annual-calendar',
      },
    ];
    const records: Record<string, BenefitRecord> = {
      [makeBenefitRecordKey('ben-pending-roi', '2026')]: {
        benefitId: 'ben-pending-roi',
        cycleKey: '2026',
        usedAmount: 150,
        status: 'pending',
        spentDate: '2026-06-01',
        entries: [
          { amount: 50, status: 'posted', spentDate: '2026-03-01', updatedAt: '2026-03-05T00:00:00.000Z' },
          { amount: 100, status: 'pending', spentDate: '2026-06-01', updatedAt: '2026-06-01T00:00:00.000Z' },
        ],
        skipped: false,
        updatedAt: '2026-06-01T00:00:00.000Z',
      },
    };

    const faceRoi = calculateCardAnnualRoi(sampleCard, sampleBenefits, records, [], '2026-06-15', 'face');
    expect(faceRoi.benefitRedeemedTotal).toBe(50);
    expect(faceRoi.pendingCreditTotal).toBe(100);
    expect(faceRoi.annualRedeemedTotal).toBe(50);
    expect(faceRoi.recoveryRate).toBe(10);

    const personalRoi = calculateCardAnnualRoi(
      sampleCard,
      sampleBenefits,
      records,
      [],
      '2026-06-15',
      'personal',
    );
    expect(personalRoi.benefitRedeemedTotal).toBe(25);
    expect(personalRoi.pendingCreditTotal).toBe(50);
    expect(personalRoi.annualRedeemedTotal).toBe(25);
    expect(personalRoi.recoveryRate).toBe(5);
  });
});
