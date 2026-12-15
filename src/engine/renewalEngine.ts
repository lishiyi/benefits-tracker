import {
  addCalendarDays,
  calculateBenefitCycle,
  diffCalendarDays,
  formatCalendarDate,
  getDaysInMonth,
  parseAnniversaryDate,
  parseDateInput,
  resolveAnniversaryInYear,
  type CalendarDate,
  type DateInput,
} from './cycleEngine';
import { resolveBenefitRecordBreakdown } from './dashboardEngine';
import {
  getEffectiveBenefitRemaining,
  getEffectiveBenefitUsed,
  getEffectiveVoucherValue,
  roundCurrency,
} from './valuationEngine';
import {
  makeBenefitRecordKey,
  type AppData,
  type BenefitRecord,
  type Card,
  type RenewalReview,
  type ValuationMode,
} from '../types/models';

export const RENEWAL_UPCOMING_WINDOW_DAYS = 30;
export const RENEWAL_GRACE_WINDOW_DAYS = 30;

export type RenewalWindowPhase = 'upcoming' | 'grace-window' | 'outside';

export interface RenewalWindowInfo {
  phase: RenewalWindowPhase;
  /** Anniversary year corresponding to the evaluated annual fee cycle (e.g., 2026). */
  cycleYear: number;
  /** Resolved anniversary date in `YYYY-MM-DD` format (with `02-29` clamped to `02-28` in non-leap years). */
  anniversaryDate: string;
  /** Whole calendar days until `anniversaryDate` (`0` on anniversary day, negative during grace window). */
  daysUntilAnniversary: number;
  /** Whole calendar days elapsed since `anniversaryDate` (`>= 0` during grace window, `0` otherwise). */
  daysSinceAnniversary: number;
  /** Days remaining until the 30-day full-refund cutoff (`30 - daysSinceAnniversary` in grace window, `0` otherwise). */
  graceDaysRemaining: number;
}

export interface RenewalCheckupMetrics {
  /** Inclusive start of the 12-month lookback window (`YYYY-MM-DD`). */
  lookbackStartDate: string;
  /** Inclusive end of the 12-month lookback window (`YYYY-MM-DD`). */
  lookbackEndDate: string;
  /** Card annual fee clamped at >= 0. */
  annualFee: number;
  /** Confirmed (posted) benefit redemptions in the past 12 months under the active `valuationMode`. */
  benefitRedeemedTotal: number;
  /** Used card-linked vouchers in the past 12 months under the active `valuationMode`. */
  voucherRedeemedTotal: number;
  /** Total confirmed redeemed value (`benefitRedeemedTotal + voucherRedeemedTotal`) under active `valuationMode`. */
  redeemedTotal: number;
  /** Total confirmed redeemed value at face value (for side-by-side comparison). */
  faceRedeemedTotal: number;
  /** Total confirmed redeemed value at personal valuation (for side-by-side comparison). */
  personalRedeemedTotal: number;
  /** Pending (unconfirmed) benefit spend in the past 12 months under active `valuationMode`. */
  pendingCreditTotal: number;
  /** Retention offer estimated bonus value for this cycle (`0` if none recorded). */
  retentionBonusValue: number;
  /** Net value over the past 12 months (`redeemedTotal - annualFee`). */
  netValue: number;
  /** Net value including retention offer bonus (`redeemedTotal + retentionBonusValue - annualFee`). */
  netValueWithRetention: number;
  /** Recovery rate percentage (`redeemedTotal / annualFee * 100`, rounded to 1 decimal). */
  recoveryRate: number;
  /** Count of current-cycle benefits with remaining unspent value. */
  unusedCurrentCycleCount: number;
  /** Sum of remaining unspent value across current-cycle benefits under active `valuationMode`. */
  unusedCurrentCycleValue: number;
  /** Count of card-linked vouchers that expired within the past 12 months. */
  expiredVoucherCount: number;
  /** Total value of card-linked vouchers that expired within the past 12 months under active `valuationMode`. */
  expiredVoucherValue: number;
  /** Count of skipped benefit cycles for this card within the past 12 months. */
  skippedBenefitCount: number;
}

export interface CardRenewalEvaluation {
  card: Card;
  phase: RenewalWindowPhase;
  cycleYear: number;
  anniversaryDate: string;
  daysUntilAnniversary: number;
  daysSinceAnniversary: number;
  graceDaysRemaining: number;
  valuationMode: ValuationMode;
  metrics: RenewalCheckupMetrics;
  /** Existing review recorded for `cycleYear`, if any. */
  currentReview?: RenewalReview;
  /** All recorded reviews for this card, sorted by `cycleYear` descending. */
  history: RenewalReview[];
  /** True when `currentReview` exists with a non-`'undecided'` decision. */
  isResolved: boolean;
  /** True when in `'upcoming'` or `'grace-window'` and not yet resolved. */
  needsAttention: boolean;
}

type RenewalEvalState = Pick<AppData, 'cards' | 'benefits' | 'benefitRecords' | 'vouchers'>;
type SingleCardEvalState = Pick<AppData, 'benefits' | 'benefitRecords' | 'vouchers'>;

const MONTHLY_KEY_RE = /^(\d{4})-(\d{2})$/;
const QUARTERLY_KEY_RE = /^(\d{4})-Q([1-4])$/;
const SEMI_ANNUAL_KEY_RE = /^(\d{4})-H([1-2])$/;
const ANNUAL_KEY_RE = /^(\d{4})$/;
const CARDMEMBER_KEY_RE = /^CM-(\d{4}-\d{2}-\d{2})$/;

function extractIsoDate(value?: string): string | undefined {
  if (!value || value.length < 10) {
    return undefined;
  }
  const candidate = value.slice(0, 10);
  try {
    parseDateInput(candidate);
    return candidate;
  } catch {
    return undefined;
  }
}

function getCycleDateRange(
  cycleKey: string,
  anniversaryDate?: string,
): { startDate: string; endDate: string } | null {
  const monthly = MONTHLY_KEY_RE.exec(cycleKey);
  if (monthly) {
    const year = Number(monthly[1]);
    const month = Number(monthly[2]);
    if (month >= 1 && month <= 12) {
      return {
        startDate: formatCalendarDate({ year, month, day: 1 }),
        endDate: formatCalendarDate({ year, month, day: getDaysInMonth(year, month) }),
      };
    }
  }

  const quarterly = QUARTERLY_KEY_RE.exec(cycleKey);
  if (quarterly) {
    const year = Number(quarterly[1]);
    const quarter = Number(quarterly[2]);
    const startMonth = (quarter - 1) * 3 + 1;
    const endMonth = startMonth + 2;
    return {
      startDate: formatCalendarDate({ year, month: startMonth, day: 1 }),
      endDate: formatCalendarDate({ year, month: endMonth, day: getDaysInMonth(year, endMonth) }),
    };
  }

  const semi = SEMI_ANNUAL_KEY_RE.exec(cycleKey);
  if (semi) {
    const year = Number(semi[1]);
    const half = Number(semi[2]);
    const startMonth = half === 1 ? 1 : 7;
    const endMonth = half === 1 ? 6 : 12;
    return {
      startDate: formatCalendarDate({ year, month: startMonth, day: 1 }),
      endDate: formatCalendarDate({ year, month: endMonth, day: getDaysInMonth(year, endMonth) }),
    };
  }

  const annual = ANNUAL_KEY_RE.exec(cycleKey);
  if (annual) {
    const year = Number(annual[1]);
    return {
      startDate: formatCalendarDate({ year, month: 1, day: 1 }),
      endDate: formatCalendarDate({ year, month: 12, day: 31 }),
    };
  }

  const cardmember = CARDMEMBER_KEY_RE.exec(cycleKey);
  if (cardmember) {
    try {
      const start = parseDateInput(cardmember[1]!);
      let end: CalendarDate;
      if (anniversaryDate) {
        const { month, day } = parseAnniversaryDate(anniversaryDate);
        const nextAnniv = resolveAnniversaryInYear(start.year + 1, month, day);
        end = addCalendarDays(nextAnniv, -1);
      } else {
        end = addCalendarDays(start, 364);
      }
      return {
        startDate: formatCalendarDate(start),
        endDate: formatCalendarDate(end),
      };
    } catch {
      return null;
    }
  }

  return null;
}

function getLatestRecordActivityDate(record: BenefitRecord): string | undefined {
  let latest = extractIsoDate(record.updatedAt) ?? extractIsoDate(record.spentDate);
  if (record.entries && record.entries.length > 0) {
    for (const entry of record.entries) {
      const candidate = extractIsoDate(entry.updatedAt) ?? extractIsoDate(entry.spentDate);
      if (candidate && (!latest || candidate > latest)) {
        latest = candidate;
      }
    }
  }
  return latest;
}

/**
 * Determines whether a `BenefitRecord` falls within the trailing 12-month lookback window `[lookbackStartIso, todayIso]`.
 * Strictly inside-window cycles are always included; boundary-overlapping cycles use the record's latest activity date
 * when available so prior-year annual credits are not double-counted.
 */
function isRecordInLookbackWindow(
  record: BenefitRecord,
  lookbackStartIso: string,
  todayIso: string,
  anniversaryDate?: string,
): boolean {
  const range = getCycleDateRange(record.cycleKey, anniversaryDate);
  if (!range) {
    const activityDate = getLatestRecordActivityDate(record);
    return activityDate !== undefined && activityDate >= lookbackStartIso && activityDate <= todayIso;
  }

  if (range.endDate < lookbackStartIso || range.startDate > todayIso) {
    return false;
  }

  if (range.startDate >= lookbackStartIso) {
    return true;
  }

  // Cycle overlaps the lookback start boundary: check activity timestamp if present.
  const activityDate = getLatestRecordActivityDate(record);
  if (activityDate) {
    return activityDate >= lookbackStartIso && activityDate <= todayIso;
  }
  return true;
}

/**
 * Resolves the annual-fee renewal window for a card's `MM-DD` anniversary relative to `today`.
 * Checks `year - 1`, `year`, and `year + 1` so cross-year anniversaries (e.g., `12-20` checked on `01-05`)
 * and leap-day anniversaries (`02-29` clamped to `02-28` in non-leap years) are always handled accurately.
 */
export function resolveRenewalWindow(
  anniversaryDate: string,
  today: DateInput = new Date(),
): RenewalWindowInfo {
  const current = parseDateInput(today);
  const { month, day } = parseAnniversaryDate(anniversaryDate);
  const candidateYears = [current.year - 1, current.year, current.year + 1];

  // 1. Check grace window first (anniversary day and up to 30 days after).
  for (const year of candidateYears) {
    const candidate = resolveAnniversaryInYear(year, month, day);
    const diff = diffCalendarDays(current, candidate);
    if (diff <= 0 && diff >= -RENEWAL_GRACE_WINDOW_DAYS) {
      const daysSince = diff === 0 ? 0 : -diff;
      return {
        phase: 'grace-window',
        cycleYear: year,
        anniversaryDate: formatCalendarDate(candidate),
        daysUntilAnniversary: diff,
        daysSinceAnniversary: daysSince,
        graceDaysRemaining: RENEWAL_GRACE_WINDOW_DAYS - daysSince,
      };
    }
  }

  // 2. Check upcoming window (1 to 30 days before anniversary).
  for (const year of candidateYears) {
    const candidate = resolveAnniversaryInYear(year, month, day);
    const diff = diffCalendarDays(current, candidate);
    if (diff > 0 && diff <= RENEWAL_UPCOMING_WINDOW_DAYS) {
      return {
        phase: 'upcoming',
        cycleYear: year,
        anniversaryDate: formatCalendarDate(candidate),
        daysUntilAnniversary: diff,
        daysSinceAnniversary: 0,
        graceDaysRemaining: 0,
      };
    }
  }

  // 3. Outside both windows: return metadata for the next upcoming anniversary.
  const thisYear = resolveAnniversaryInYear(current.year, month, day);
  const diffThisYear = diffCalendarDays(current, thisYear);
  const nextCandidate =
    diffThisYear > 0 ? thisYear : resolveAnniversaryInYear(current.year + 1, month, day);
  return {
    phase: 'outside',
    cycleYear: nextCandidate.year,
    anniversaryDate: formatCalendarDate(nextCandidate),
    daysUntilAnniversary: diffCalendarDays(current, nextCandidate),
    daysSinceAnniversary: 0,
    graceDaysRemaining: 0,
  };
}

/**
 * Evaluates a single card's renewal window, trailing 12-month benefit/voucher ROI checkup,
 * and existing renewal decision/retention history. Returns `null` if `anniversaryDate` is invalid.
 */
export function evaluateCardRenewal(
  card: Card,
  state: SingleCardEvalState,
  today: DateInput = new Date(),
  valuationMode: ValuationMode = 'face',
): CardRenewalEvaluation | null {
  if (!card.anniversaryDate || card.anniversaryDate.trim().length === 0) {
    return null;
  }

  let windowInfo: RenewalWindowInfo;
  try {
    windowInfo = resolveRenewalWindow(card.anniversaryDate, today);
  } catch {
    return null;
  }

  const parsedToday = parseDateInput(today);
  const todayIso = formatCalendarDate(parsedToday);
  const lookbackStartIso = formatCalendarDate(addCalendarDays(parsedToday, -365));

  const cardBenefits = state.benefits.filter((benefit) => benefit.cardId === card.id);
  const cardBenefitMap = new Map(cardBenefits.map((benefit) => [benefit.id, benefit]));

  let faceBenefitRedeemed = 0;
  let personalBenefitRedeemed = 0;
  let pendingCreditTotal = 0;
  let skippedBenefitCount = 0;

  for (const record of Object.values(state.benefitRecords)) {
    const benefit = cardBenefitMap.get(record.benefitId);
    if (!benefit) {
      continue;
    }
    if (!isRecordInLookbackWindow(record, lookbackStartIso, todayIso, card.anniversaryDate)) {
      continue;
    }
    if (record.skipped) {
      skippedBenefitCount += 1;
      continue;
    }

    const breakdown = resolveBenefitRecordBreakdown(record, todayIso);
    if (breakdown.postedAmount > 0) {
      faceBenefitRedeemed += getEffectiveBenefitUsed(benefit, breakdown.postedAmount, 'face');
      personalBenefitRedeemed += getEffectiveBenefitUsed(
        benefit,
        breakdown.postedAmount,
        'personal',
      );
    }
    if (breakdown.pendingAmount > 0) {
      pendingCreditTotal += getEffectiveBenefitUsed(
        benefit,
        breakdown.pendingAmount,
        valuationMode,
      );
    }
  }

  let faceVoucherRedeemed = 0;
  let personalVoucherRedeemed = 0;
  let expiredVoucherCount = 0;
  let expiredVoucherValue = 0;

  for (const voucher of state.vouchers) {
    if (voucher.cardId !== card.id) {
      continue;
    }
    const expDate = extractIsoDate(voucher.expirationDate);
    if (voucher.status === 'used') {
      if (!expDate || expDate >= lookbackStartIso) {
        faceVoucherRedeemed += getEffectiveVoucherValue(voucher, 'face');
        personalVoucherRedeemed += getEffectiveVoucherValue(voucher, 'personal');
      }
    } else if (voucher.status === 'expired') {
      if (expDate && expDate >= lookbackStartIso && expDate <= todayIso) {
        expiredVoucherCount += 1;
        expiredVoucherValue += getEffectiveVoucherValue(voucher, valuationMode);
      }
    }
  }

  let unusedCurrentCycleCount = 0;
  let unusedCurrentCycleValue = 0;
  for (const benefit of cardBenefits) {
    const cycle = calculateBenefitCycle(benefit, card.anniversaryDate, todayIso);
    const record = state.benefitRecords[makeBenefitRecordKey(benefit.id, cycle.cycleKey)];
    if (record?.skipped) {
      continue;
    }
    const breakdown = resolveBenefitRecordBreakdown(record, todayIso);
    const remainingFace = Math.max(0, roundCurrency(benefit.amount - breakdown.usedAmount));
    if (remainingFace > 0) {
      unusedCurrentCycleCount += 1;
      unusedCurrentCycleValue += getEffectiveBenefitRemaining(
        benefit,
        breakdown.usedAmount,
        valuationMode,
      );
    }
  }

  const history = [...(card.renewalReviews ?? [])].sort((a, b) => b.cycleYear - a.cycleYear);
  const currentReview = history.find((review) => review.cycleYear === windowInfo.cycleYear);
  const isResolved = currentReview !== undefined && currentReview.decision !== 'undecided';
  const needsAttention =
    (windowInfo.phase === 'upcoming' || windowInfo.phase === 'grace-window') && !isResolved;

  const faceRedeemedTotal = roundCurrency(faceBenefitRedeemed + faceVoucherRedeemed);
  const personalRedeemedTotal = roundCurrency(personalBenefitRedeemed + personalVoucherRedeemed);
  const benefitRedeemedTotal = roundCurrency(
    valuationMode === 'personal' ? personalBenefitRedeemed : faceBenefitRedeemed,
  );
  const voucherRedeemedTotal = roundCurrency(
    valuationMode === 'personal' ? personalVoucherRedeemed : faceVoucherRedeemed,
  );
  const redeemedTotal = roundCurrency(benefitRedeemedTotal + voucherRedeemedTotal);
  const annualFee = Math.max(0, roundCurrency(card.annualFee));
  const retentionBonusValue = Math.max(
    0,
    roundCurrency(currentReview?.retentionOffer?.bonusValue ?? 0),
  );
  const netValue = roundCurrency(redeemedTotal - annualFee);
  const netValueWithRetention = roundCurrency(redeemedTotal + retentionBonusValue - annualFee);
  const recoveryRate =
    annualFee > 0
      ? Math.round((redeemedTotal / annualFee) * 1000) / 10
      : redeemedTotal > 0
        ? 100
        : 0;

  return {
    card,
    phase: windowInfo.phase,
    cycleYear: windowInfo.cycleYear,
    anniversaryDate: windowInfo.anniversaryDate,
    daysUntilAnniversary: windowInfo.daysUntilAnniversary,
    daysSinceAnniversary: windowInfo.daysSinceAnniversary,
    graceDaysRemaining: windowInfo.graceDaysRemaining,
    valuationMode,
    metrics: {
      lookbackStartDate: lookbackStartIso,
      lookbackEndDate: todayIso,
      annualFee,
      benefitRedeemedTotal,
      voucherRedeemedTotal,
      redeemedTotal,
      faceRedeemedTotal,
      personalRedeemedTotal,
      pendingCreditTotal: roundCurrency(pendingCreditTotal),
      retentionBonusValue,
      netValue,
      netValueWithRetention,
      recoveryRate,
      unusedCurrentCycleCount,
      unusedCurrentCycleValue: roundCurrency(unusedCurrentCycleValue),
      expiredVoucherCount,
      expiredVoucherValue: roundCurrency(expiredVoucherValue),
      skippedBenefitCount,
    },
    currentReview,
    history,
    isResolved,
    needsAttention,
  };
}

/**
 * Evaluates all active annual-fee cards (`!archived && annualFee > 0 && anniversaryDate`)
 * currently inside either the pre-anniversary (`upcoming`, 1–30 days before) or
 * post-anniversary full-refund (`grace-window`, 0–30 days after) renewal window.
 */
export function evaluateCardRenewals(
  state: RenewalEvalState,
  today: DateInput = new Date(),
  valuationMode: ValuationMode = 'face',
): CardRenewalEvaluation[] {
  const evaluations: CardRenewalEvaluation[] = [];

  for (const card of state.cards) {
    if (card.archived || card.annualFee <= 0 || !card.anniversaryDate) {
      continue;
    }
    const evaluation = evaluateCardRenewal(card, state, today, valuationMode);
    if (!evaluation || evaluation.phase === 'outside') {
      continue;
    }
    evaluations.push(evaluation);
  }

  return evaluations.sort((a, b) => {
    // 1. Unresolved before resolved.
    if (a.isResolved !== b.isResolved) {
      return a.isResolved ? 1 : -1;
    }
    // 2. Grace-window (refund deadline ticking) before upcoming.
    if (a.phase !== b.phase) {
      return a.phase === 'grace-window' ? -1 : 1;
    }
    // 3. Closest deadline first.
    if (a.phase === 'grace-window' && a.graceDaysRemaining !== b.graceDaysRemaining) {
      return a.graceDaysRemaining - b.graceDaysRemaining;
    }
    if (a.phase === 'upcoming' && a.daysUntilAnniversary !== b.daysUntilAnniversary) {
      return a.daysUntilAnniversary - b.daysUntilAnniversary;
    }
    // 4. Higher annual fee first, then alphabetical.
    if (a.metrics.annualFee !== b.metrics.annualFee) {
      return b.metrics.annualFee - a.metrics.annualFee;
    }
    return a.card.name.localeCompare(b.card.name);
  });
}
