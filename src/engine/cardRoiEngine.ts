import {
  calculateBenefitCycle,
  calculateDaysRemaining,
  diffCalendarDays,
  formatCalendarDate,
  getDaysInMonth,
  parseAnniversaryDate,
  parseDateInput,
  type DateInput,
} from './cycleEngine';
import type { BenefitRadarItem, BenefitRadarStatus } from './dashboardEngine';
import {
  makeBenefitRecordKey,
  type AppData,
  type Benefit,
  type BenefitFrequency,
  type BenefitRecord,
  type Card,
  type ValuationMode,
  type Voucher,
} from '../types/models';
import {
  getEffectiveBenefitRemaining,
  getEffectiveBenefitTotal,
  getEffectiveBenefitUsed,
  getEffectiveVoucherValue,
  roundCurrency,
} from './valuationEngine';

export interface AnniversaryCountdown {
  /** Whole calendar days until the next cardmember anniversary (`0` when today is the anniversary). */
  daysUntil: number;
  /** Resolved next anniversary date in `YYYY-MM-DD` format. */
  nextAnniversaryDate: string;
  /** True when `today` falls on the resolved anniversary date. */
  isToday: boolean;
}

export interface CardAnnualRoiSummary {
  cardId: string;
  currentYear: number;
  /** Non-skipped benefit redemptions attributed to `currentYear`. */
  benefitRedeemedTotal: number;
  /** Used vouchers linked to this card attributed to `currentYear`. */
  voucherRedeemedTotal: number;
  /** Combined annual redeemed value (`benefitRedeemedTotal + voucherRedeemedTotal`). */
  annualRedeemedTotal: number;
  /** Card annual fee clamped at >= 0. */
  annualFee: number;
  /** Net value (`annualRedeemedTotal - annualFee`). Positive means profit above annual fee. */
  netValue: number;
  /** Remaining amount needed to break even (`0` once broken even). */
  remainingToBreakEven: number;
  /** Recovery percentage (e.g., 125.5 for 125.5%). `0` when annualFee is 0 and nothing redeemed, `100` when annualFee is 0 and redeemed > 0. */
  recoveryRate: number;
  /** Progress bar fill percentage clamped to `[0, 100]`. */
  progressPercent: number;
  /** Whether the card has recovered its annual fee (`annualRedeemedTotal >= annualFee`). */
  isBrokenEven: boolean;
  /** Annualized potential value across all configured benefits for this card. */
  annualPotentialTotal: number;
}

export interface CardPortfolioItem {
  card: Card;
  anniversary: AnniversaryCountdown;
  roi: CardAnnualRoiSummary;
  benefitItems: BenefitRadarItem[];
  pendingBenefitCount: number;
  totalBenefitCount: number;
}

export interface CardsPortfolioSnapshot {
  todayIso: string;
  currentYear: number;
  activeCards: CardPortfolioItem[];
  archivedCards: CardPortfolioItem[];
  totalActiveAnnualFee: number;
  totalActiveRedeemed: number;
}

function isRecordInYear(record: BenefitRecord, currentYear: number): boolean {
  const yearStr = String(currentYear);
  if (record.cycleKey.startsWith(yearStr)) {
    return true;
  }
  if (record.cycleKey.startsWith('CM-') && record.updatedAt.startsWith(yearStr)) {
    return true;
  }
  return false;
}

export function getCyclesPerYear(frequency: BenefitFrequency): number {
  switch (frequency) {
    case 'monthly':
      return 12;
    case 'quarterly':
      return 4;
    case 'semi-annual':
      return 2;
    case 'annual-calendar':
    case 'annual-cardmember':
      return 1;
  }
}

/**
 * Pure calculation for days remaining until a card's next anniversary date (`MM-DD`).
 * Leap-day anniversaries (`02-29`) clamp to `02-28` in non-leap years.
 */
export function calculateDaysUntilNextAnniversary(
  anniversaryDate: string,
  today: DateInput = new Date(),
): AnniversaryCountdown {
  const current = parseDateInput(today);
  const { month, day } = parseAnniversaryDate(anniversaryDate);

  const resolveInYear = (year: number) => ({
    year,
    month,
    day: Math.min(day, getDaysInMonth(year, month)),
  });

  const thisYearAnniversary = resolveInYear(current.year);
  const diffThisYear = diffCalendarDays(current, thisYearAnniversary);

  if (diffThisYear >= 0) {
    return {
      daysUntil: diffThisYear,
      nextAnniversaryDate: formatCalendarDate(thisYearAnniversary),
      isToday: diffThisYear === 0,
    };
  }

  const nextYearAnniversary = resolveInYear(current.year + 1);
  return {
    daysUntil: diffCalendarDays(current, nextYearAnniversary),
    nextAnniversaryDate: formatCalendarDate(nextYearAnniversary),
    isToday: false,
  };
}

/**
 * Pure single-card annual ROI calculation.
 * Sums non-skipped benefit redemptions and used card-linked vouchers within `today`'s calendar year
 * against the card's `annualFee`.
 */
export function calculateCardAnnualRoi(
  card: Card,
  benefits: readonly Benefit[],
  benefitRecords: Record<string, BenefitRecord>,
  vouchers: readonly Voucher[] = [],
  today: DateInput = new Date(),
  valuationMode: ValuationMode = 'face',
): CardAnnualRoiSummary {
  const parsedToday = parseDateInput(today);
  const currentYear = parsedToday.year;
  const todayIso = formatCalendarDate(parsedToday);
  const yearPrefix = `${currentYear}-`;

  const cardBenefits = benefits.filter((benefit) => benefit.cardId === card.id);
  const cardBenefitMap = new Map(cardBenefits.map((benefit) => [benefit.id, benefit]));

  let benefitRedeemedTotal = 0;
  for (const record of Object.values(benefitRecords)) {
    if (record.skipped || record.usedAmount <= 0) {
      continue;
    }
    const benefit = cardBenefitMap.get(record.benefitId);
    if (!benefit) {
      continue;
    }
    if (isRecordInYear(record, currentYear)) {
      benefitRedeemedTotal += getEffectiveBenefitUsed(benefit, record.usedAmount, valuationMode);
    }
  }

  let voucherRedeemedTotal = 0;
  for (const voucher of vouchers) {
    if (voucher.cardId !== card.id || voucher.status !== 'used') {
      continue;
    }
    const daysRemaining = calculateDaysRemaining(voucher.expirationDate, todayIso);
    if (voucher.expirationDate.startsWith(yearPrefix) || daysRemaining >= -365) {
      voucherRedeemedTotal += getEffectiveVoucherValue(voucher, valuationMode);
    }
  }

  const roundedBenefitRedeemed = roundCurrency(benefitRedeemedTotal);
  const roundedVoucherRedeemed = roundCurrency(voucherRedeemedTotal);
  const annualRedeemedTotal = roundCurrency(roundedBenefitRedeemed + roundedVoucherRedeemed);
  const annualFee = Math.max(0, roundCurrency(card.annualFee));
  const netValue = roundCurrency(annualRedeemedTotal - annualFee);
  const remainingToBreakEven = Math.max(0, roundCurrency(annualFee - annualRedeemedTotal));

  const isBrokenEven = annualRedeemedTotal >= annualFee;
  const recoveryRate =
    annualFee > 0
      ? Math.round((annualRedeemedTotal / annualFee) * 1000) / 10
      : annualRedeemedTotal > 0
        ? 100
        : 0;
  const progressPercent =
    annualFee > 0
      ? Math.min(100, Math.round((annualRedeemedTotal / annualFee) * 100))
      : annualRedeemedTotal > 0
        ? 100
        : 0;

  const annualPotentialTotal = roundCurrency(
    cardBenefits.reduce(
      (sum, benefit) =>
        sum + getEffectiveBenefitTotal(benefit, valuationMode) * getCyclesPerYear(benefit.frequency),
      0,
    ),
  );

  return {
    cardId: card.id,
    currentYear,
    benefitRedeemedTotal: roundedBenefitRedeemed,
    voucherRedeemedTotal: roundedVoucherRedeemed,
    annualRedeemedTotal,
    annualFee,
    netValue,
    remainingToBreakEven,
    recoveryRate,
    progressPercent,
    isBrokenEven,
    annualPotentialTotal,
  };
}

function buildBenefitItemsForCard(
  card: Card,
  data: AppData,
  todayIso: string,
  valuationMode: ValuationMode,
): BenefitRadarItem[] {
  const items: BenefitRadarItem[] = [];

  for (const benefit of data.benefits) {
    if (benefit.cardId !== card.id) {
      continue;
    }
    const cycle = calculateBenefitCycle(benefit, card.anniversaryDate, todayIso);
    const recordKey = makeBenefitRecordKey(benefit.id, cycle.cycleKey);
    const record = data.benefitRecords[recordKey];
    const usedAmount = record ? Math.max(0, roundCurrency(record.usedAmount)) : 0;
    const remainingAmount = Math.max(0, roundCurrency(benefit.amount - usedAmount));
    const effectiveTotalAmount = getEffectiveBenefitTotal(benefit, valuationMode);
    const effectiveUsedAmount = getEffectiveBenefitUsed(benefit, usedAmount, valuationMode);
    const effectiveRemainingAmount = getEffectiveBenefitRemaining(benefit, usedAmount, valuationMode);
    const personalTotalAmount = getEffectiveBenefitTotal(benefit, 'personal');
    const progressPercent =
      benefit.amount > 0 ? Math.min(100, Math.round((usedAmount / benefit.amount) * 100)) : 0;

    let status: BenefitRadarStatus;
    if (record?.skipped) {
      status = 'skipped';
    } else if (benefit.amount > 0 && usedAmount >= benefit.amount) {
      status = 'completed';
    } else if (usedAmount > 0) {
      status = 'partial';
    } else {
      status = 'pending';
    }

    items.push({
      kind: 'benefit',
      id: `benefit::${benefit.id}::${cycle.cycleKey}`,
      benefit,
      card,
      cycle,
      record,
      usedAmount,
      remainingAmount,
      effectiveTotalAmount,
      effectiveUsedAmount,
      effectiveRemainingAmount,
      personalTotalAmount,
      progressPercent,
      status,
      daysRemaining: cycle.daysRemaining,
      urgency: cycle.urgency,
    });
  }

  return items.sort((a, b) => {
    const aResolved = a.status === 'completed' || a.status === 'skipped' ? 1 : 0;
    const bResolved = b.status === 'completed' || b.status === 'skipped' ? 1 : 0;
    if (aResolved !== bResolved) {
      return aResolved - bResolved;
    }
    if (a.daysRemaining !== b.daysRemaining) {
      return a.daysRemaining - b.daysRemaining;
    }
    return b.effectiveRemainingAmount - a.effectiveRemainingAmount;
  });
}

/**
 * Builds the complete Cards tab portfolio snapshot, separating active and archived cards
 * with per-card ROI summaries, anniversary countdowns, and current-cycle benefit items.
 */
export function buildCardsPortfolio(
  data: AppData,
  today: DateInput = new Date(),
  valuationMode: ValuationMode = 'face',
): CardsPortfolioSnapshot {
  const parsedToday = parseDateInput(today);
  const todayIso = formatCalendarDate(parsedToday);

  const activeCards: CardPortfolioItem[] = [];
  const archivedCards: CardPortfolioItem[] = [];

  for (const card of data.cards) {
    const anniversary = calculateDaysUntilNextAnniversary(card.anniversaryDate, todayIso);
    const roi = calculateCardAnnualRoi(
      card,
      data.benefits,
      data.benefitRecords,
      data.vouchers,
      todayIso,
      valuationMode,
    );
    const benefitItems = buildBenefitItemsForCard(card, data, todayIso, valuationMode);
    const pendingBenefitCount = benefitItems.filter(
      (item) => item.status === 'pending' || item.status === 'partial',
    ).length;

    const entry: CardPortfolioItem = {
      card,
      anniversary,
      roi,
      benefitItems,
      pendingBenefitCount,
      totalBenefitCount: benefitItems.length,
    };

    if (card.archived) {
      archivedCards.push(entry);
    } else {
      activeCards.push(entry);
    }
  }

  const totalActiveAnnualFee = roundCurrency(
    activeCards.reduce((sum, item) => sum + item.roi.annualFee, 0),
  );
  const totalActiveRedeemed = roundCurrency(
    activeCards.reduce((sum, item) => sum + item.roi.annualRedeemedTotal, 0),
  );

  return {
    todayIso,
    currentYear: parsedToday.year,
    activeCards,
    archivedCards,
    totalActiveAnnualFee,
    totalActiveRedeemed,
  };
}
