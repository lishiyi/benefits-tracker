import {
  calculateBenefitCycle,
  calculateDaysRemaining,
  diffCalendarDays,
  formatCalendarDate,
  getUrgencyLevel,
  parseDateInput,
  toLocalCalendarDateIso,
  type BenefitCycleInfo,
  type DateInput,
} from './cycleEngine';
import {
  makeBenefitRecordKey,
  type AppData,
  type Benefit,
  type BenefitRecord,
  type Card,
  type UrgencyLevel,
  type ValuationMode,
  type Voucher,
} from '../types/models';
import {
  getEffectiveBenefitRemaining,
  getEffectiveBenefitTotal,
  getEffectiveBenefitUsed,
  getEffectiveVoucherValue,
  hasAnyCustomPersonalValuation,
  hasCustomPersonalValue,
  roundCurrency,
} from './valuationEngine';

export {
  getEffectiveBenefitRemaining,
  getEffectiveBenefitTotal,
  getEffectiveBenefitUsed,
  getEffectiveVoucherValue,
  hasAnyCustomPersonalValuation,
  hasCustomPersonalValue,
};
export type { ValuationMode };
import {
  BENEFIT_CATEGORIES,
  getVoucherCategoryKey,
  normalizeBenefitCategory,
  type BenefitCategoryKey,
} from '../utils/benefitCategories';

export const PENDING_OVERDUE_THRESHOLD_DAYS = 14 as const;

export type BenefitRadarStatus =
  | 'pending'
  | 'partial'
  | 'awaiting-credit'
  | 'completed'
  | 'skipped';
export type RadarStatusFilter = 'all' | 'available' | 'pending-credit' | 'completed';

export interface BenefitRecordBreakdown {
  /** Confirmed credited amount in this cycle. */
  postedAmount: number;
  /** Spent amount still awaiting statement credit in this cycle. */
  pendingAmount: number;
  /** Combined spent amount (`postedAmount + pendingAmount`). */
  usedAmount: number;
  /** Earliest pending spend date (`YYYY-MM-DD`), if any pending amount exists. */
  oldestPendingDate?: string;
  /** Whole calendar days elapsed since `oldestPendingDate` (`0` when none or same day). */
  pendingDays: number;
  /** True when `pendingAmount > 0 && pendingDays >= 14`. */
  isPendingOverdue: boolean;
}

export interface BenefitRadarItem {
  kind: 'benefit';
  id: string;
  benefit: Benefit;
  card: Card;
  cycle: BenefitCycleInfo;
  record?: BenefitRecord;
  /** Confirmed posted credit amount (face value). */
  postedAmount: number;
  /** Spent amount awaiting credit to post (face value). */
  pendingAmount: number;
  /** Total spent amount (`postedAmount + pendingAmount`, face value). */
  usedAmount: number;
  /** Unspent remaining amount (`Math.max(0, benefit.amount - postedAmount - pendingAmount)`, face value). */
  remainingAmount: number;
  /** Earliest pending spend date (`YYYY-MM-DD`) among pending entries. */
  oldestPendingDate?: string;
  /** Days elapsed since `oldestPendingDate` (`0` when no pending amount). */
  pendingDays: number;
  /** True when `pendingAmount > 0 && pendingDays >= 14` (and not skipped). */
  isPendingOverdue: boolean;
  /** Total valuation per cycle under the active `valuationMode`. */
  effectiveTotalAmount: number;
  /** Confirmed posted valuation under the active `valuationMode`. */
  effectivePostedAmount: number;
  /** Pending credit valuation under the active `valuationMode`. */
  effectivePendingAmount: number;
  /** Combined spent valuation (`posted + pending`) under the active `valuationMode`. */
  effectiveUsedAmount: number;
  /** Remaining unspent valuation in the current cycle under the active `valuationMode`. */
  effectiveRemainingAmount: number;
  /** Personal valuation total (`personalValue ?? amount`), independent of display mode. */
  personalTotalAmount: number;
  /** Posted credit share of `benefit.amount` (0..100). */
  postedProgressPercent: number;
  /** Pending credit share of `benefit.amount` (0..100, clamped so posted + pending <= 100). */
  pendingProgressPercent: number;
  /** Combined spent progress percentage (0..100). */
  progressPercent: number;
  status: BenefitRadarStatus;
  daysRemaining: number;
  urgency: UrgencyLevel;
}

export interface VoucherRadarItem {
  kind: 'voucher';
  id: string;
  voucher: Voucher;
  card?: Card;
  /** Valuation under the active `valuationMode`. */
  effectiveValue: number;
  /** Personal valuation (`personalValue ?? value`), independent of display mode. */
  personalValueTotal: number;
  daysRemaining: number;
  urgency: UrgencyLevel;
  status: 'active' | 'used';
}

export type RadarItem = BenefitRadarItem | VoucherRadarItem;

export interface RadarUrgencyGroups {
  urgent: RadarItem[];
  warning: RadarItem[];
  normal: RadarItem[];
}

export interface DashboardKpiSummary {
  /** Total confirmed (posted) amount redeemed in the current calendar year across active cards' non-skipped records and used vouchers. */
  annualRedeemedTotal: number;
  /** Total pending (spent, awaiting credit) valuation in the current calendar year under the active valuationMode. */
  annualPendingTotal: number;
  /** Sum of annual fees for all non-archived cards. */
  totalAnnualFee: number;
  /** Annual confirmed redeemed total minus total annual fee. */
  netValue: number;
  /** Recovery rate percentage based strictly on confirmed posted redemptions (0 when totalAnnualFee is 0). */
  recoveryRate: number;
  /** Remaining unspent value across current-cycle benefits and active vouchers (excludes pending spend). */
  currentCycleRemainingTotal: number;
  /** Count of active items that still have unspent balance on the radar. */
  activeItemCount: number;
  /** Count of urgent (<= 7 days) active items with unspent balance. */
  urgentItemCount: number;
  /** Portfolio-wide count of current-cycle benefits with pending credits awaiting posting. */
  pendingCreditCount: number;
  /** Portfolio-wide count of current-cycle benefits with overdue pending credits (>= 14 days). */
  overduePendingCount: number;
}

export interface RadarFilterOptions {
  cardId: string; // 'all' or specific Card.id
  status: RadarStatusFilter;
  category?: string; // 'all' or BenefitCategoryKey
  valuationMode?: ValuationMode;
  hideZeroValued?: boolean;
}

export interface DashboardSnapshot {
  todayIso: string;
  currentYear: number;
  valuationMode: ValuationMode;
  hasCustomValuation: boolean;
  activeCards: Card[];
  availableCategories: BenefitCategoryKey[];
  kpi: DashboardKpiSummary;
  activeGroups: RadarUrgencyGroups;
  /** All filtered items with `pendingAmount > 0` (sorted overdue-first, longest waiting first). */
  pendingCreditItems: BenefitRadarItem[];
  /** Subset of `pendingCreditItems` that have waited >= 14 days (hoisted to top alert section). */
  overduePendingItems: BenefitRadarItem[];
  /** Fully-spent, non-overdue items awaiting credit (`remainingAmount === 0 && pendingAmount > 0`). */
  awaitingCreditItems: BenefitRadarItem[];
  resolvedItems: RadarItem[];
  totalActiveCount: number;
  totalResolvedCount: number;
  /** Count of filtered items with pending credit (`pendingCreditItems.length`), used for filter badge. */
  pendingCreditCount: number;
  /** Count of filtered items with overdue pending credit (`overduePendingItems.length`), used for alert dot. */
  overduePendingCount: number;
  /** Count of active items (matching card/category filters) whose personal valuation is $0. */
  zeroValuedActiveCount: number;
  /** Count of active items hidden by `hideZeroValued`. */
  hiddenZeroValuedCount: number;
}

function getItemValueForSort(item: RadarItem): number {
  return item.kind === 'benefit' ? item.effectiveRemainingAmount : item.effectiveValue;
}

function isItemZeroPersonalValued(item: RadarItem): boolean {
  return item.kind === 'benefit' ? item.personalTotalAmount === 0 : item.personalValueTotal === 0;
}

function getItemTitleForSort(item: RadarItem): string {
  return item.kind === 'benefit' ? item.benefit.title : item.voucher.title;
}

function compareRadarItems(a: RadarItem, b: RadarItem): number {
  if (a.daysRemaining !== b.daysRemaining) {
    return a.daysRemaining - b.daysRemaining;
  }
  const valueDiff = getItemValueForSort(b) - getItemValueForSort(a);
  if (valueDiff !== 0) {
    return valueDiff;
  }
  return getItemTitleForSort(a).localeCompare(getItemTitleForSort(b));
}

function comparePendingItems(a: BenefitRadarItem, b: BenefitRadarItem): number {
  const overdueDiff = (b.isPendingOverdue ? 1 : 0) - (a.isPendingOverdue ? 1 : 0);
  if (overdueDiff !== 0) {
    return overdueDiff;
  }
  if (a.pendingDays !== b.pendingDays) {
    return b.pendingDays - a.pendingDays;
  }
  const valueDiff = b.effectivePendingAmount - a.effectivePendingAmount;
  if (valueDiff !== 0) {
    return valueDiff;
  }
  return a.benefit.title.localeCompare(b.benefit.title);
}

/**
 * Resolves the latest local calendar activity date (`YYYY-MM-DD`) for a `BenefitRecord`.
 * Always prefers explicit local business dates (`spentDate`) over timestamp fallbacks (`updatedAt`).
 */
export function getRecordLocalActivityDate(record: BenefitRecord): string | undefined {
  let latest: string | undefined;

  if (record.entries && record.entries.length > 0) {
    for (const entry of record.entries) {
      const candidate =
        toLocalCalendarDateIso(entry.spentDate) ?? toLocalCalendarDateIso(entry.updatedAt);
      if (candidate && (!latest || candidate > latest)) {
        latest = candidate;
      }
    }
  }

  if (latest) {
    return latest;
  }

  return toLocalCalendarDateIso(record.spentDate) ?? toLocalCalendarDateIso(record.updatedAt);
}

/**
 * Resolves confirmed posted amount, pending credit amount, oldest pending spend date,
 * elapsed pending days, and overdue alert status from a `BenefitRecord`.
 * Legacy records without `status` or `entries` are automatically treated as `'posted'`.
 */
export function resolveBenefitRecordBreakdown(
  record: BenefitRecord | undefined,
  today: DateInput = new Date(),
): BenefitRecordBreakdown {
  if (!record) {
    return {
      postedAmount: 0,
      pendingAmount: 0,
      usedAmount: 0,
      pendingDays: 0,
      isPendingOverdue: false,
    };
  }

  const parsedToday = parseDateInput(today);
  let postedAmount = 0;
  let pendingAmount = 0;
  let oldestPendingDate: string | undefined;

  if (record.entries && record.entries.length > 0) {
    for (const entry of record.entries) {
      const amount = Math.max(0, roundCurrency(entry.amount));
      if (amount <= 0) {
        continue;
      }
      const entryStatus = entry.status ?? 'posted';
      if (entryStatus === 'pending') {
        pendingAmount += amount;
        const spentDate =
          toLocalCalendarDateIso(entry.spentDate) ??
          toLocalCalendarDateIso(record.spentDate) ??
          toLocalCalendarDateIso(entry.updatedAt) ??
          toLocalCalendarDateIso(record.updatedAt);
        if (spentDate && (!oldestPendingDate || spentDate < oldestPendingDate)) {
          oldestPendingDate = spentDate;
        }
      } else {
        postedAmount += amount;
      }
    }
    postedAmount = roundCurrency(postedAmount);
    pendingAmount = roundCurrency(pendingAmount);
  } else {
    const totalUsed = Math.max(0, roundCurrency(record.usedAmount));
    const recordStatus = record.status ?? 'posted';
    if (recordStatus === 'pending' && totalUsed > 0) {
      pendingAmount = totalUsed;
      oldestPendingDate =
        toLocalCalendarDateIso(record.spentDate) ?? toLocalCalendarDateIso(record.updatedAt);
    } else {
      postedAmount = totalUsed;
    }
  }

  const usedAmount = roundCurrency(postedAmount + pendingAmount);
  let pendingDays = 0;
  if (pendingAmount > 0 && oldestPendingDate) {
    const parsedSpent = parseDateInput(oldestPendingDate);
    pendingDays = Math.max(0, diffCalendarDays(parsedSpent, parsedToday));
  }
  const isPendingOverdue = pendingAmount > 0 && pendingDays >= PENDING_OVERDUE_THRESHOLD_DAYS;

  return {
    postedAmount,
    pendingAmount,
    usedAmount,
    ...(pendingAmount > 0 && oldestPendingDate ? { oldestPendingDate } : {}),
    pendingDays,
    isPendingOverdue,
  };
}

function calculateBenefitCycleSafe(
  benefit: Pick<Benefit, 'frequency'>,
  anniversaryDate: string | undefined,
  todayIso: string,
): BenefitCycleInfo {
  try {
    return calculateBenefitCycle(benefit, anniversaryDate, todayIso);
  } catch {
    // Fallback to annual-calendar when an annual-cardmember benefit belongs to a card
    // whose corrupted anniversaryDate was cleared during storage recovery.
    return calculateBenefitCycle({ frequency: 'annual-calendar' }, undefined, todayIso);
  }
}

/**
 * Shared pure builder producing a `BenefitRadarItem` for a single benefit in its active cycle.
 */
export function buildBenefitRadarItem(
  benefit: Benefit,
  card: Card,
  record: BenefitRecord | undefined,
  todayIso: string,
  valuationMode: ValuationMode = 'face',
): BenefitRadarItem {
  const cycle = calculateBenefitCycleSafe(benefit, card.anniversaryDate, todayIso);
  const breakdown = resolveBenefitRecordBreakdown(record, todayIso);
  const { postedAmount, pendingAmount, usedAmount, oldestPendingDate, pendingDays } = breakdown;
  const remainingAmount = Math.max(0, roundCurrency(benefit.amount - postedAmount - pendingAmount));
  const effectiveTotalAmount = getEffectiveBenefitTotal(benefit, valuationMode);
  const effectivePostedAmount = getEffectiveBenefitUsed(benefit, postedAmount, valuationMode);
  const effectivePendingAmount = getEffectiveBenefitUsed(benefit, pendingAmount, valuationMode);
  const effectiveUsedAmount = getEffectiveBenefitUsed(benefit, usedAmount, valuationMode);
  const effectiveRemainingAmount = getEffectiveBenefitRemaining(benefit, usedAmount, valuationMode);
  const personalTotalAmount = getEffectiveBenefitTotal(benefit, 'personal');

  const postedProgressPercent =
    benefit.amount > 0 ? Math.min(100, Math.round((postedAmount / benefit.amount) * 100)) : 0;
  const progressPercent =
    benefit.amount > 0 ? Math.min(100, Math.round((usedAmount / benefit.amount) * 100)) : 0;
  const pendingProgressPercent = Math.max(0, progressPercent - postedProgressPercent);

  let status: BenefitRadarStatus;
  if (record?.skipped) {
    status = 'skipped';
  } else if (benefit.amount > 0 && postedAmount >= benefit.amount) {
    status = 'completed';
  } else if (benefit.amount > 0 && remainingAmount === 0 && pendingAmount > 0) {
    status = 'awaiting-credit';
  } else if (postedAmount > 0 || pendingAmount > 0) {
    status = 'partial';
  } else {
    status = 'pending';
  }

  return {
    kind: 'benefit',
    id: `benefit::${benefit.id}::${cycle.cycleKey}`,
    benefit,
    card,
    cycle,
    record,
    postedAmount,
    pendingAmount,
    usedAmount,
    remainingAmount,
    ...(oldestPendingDate ? { oldestPendingDate } : {}),
    pendingDays: record?.skipped ? 0 : pendingDays,
    isPendingOverdue: record?.skipped ? false : breakdown.isPendingOverdue,
    effectiveTotalAmount,
    effectivePostedAmount,
    effectivePendingAmount,
    effectiveUsedAmount,
    effectiveRemainingAmount,
    personalTotalAmount,
    postedProgressPercent,
    pendingProgressPercent,
    progressPercent,
    status,
    daysRemaining: cycle.daysRemaining,
    urgency: cycle.urgency,
  };
}

export function isRecordInYear(record: BenefitRecord, currentYear: number): boolean {
  const yearStr = String(currentYear);
  if (record.cycleKey.startsWith(yearStr)) {
    return true;
  }
  // For annual-cardmember cycles (CM-YYYY-MM-DD), attribute redemption to its local calendar year
  // (preferring explicit business `spentDate` over local-converted `updatedAt`).
  if (record.cycleKey.startsWith('CM-')) {
    const activityDate = getRecordLocalActivityDate(record);
    return activityDate !== undefined && activityDate.startsWith(`${yearStr}-`);
  }
  return false;
}

export function getRadarItemCategory(item: RadarItem): BenefitCategoryKey {
  if (item.kind === 'benefit') {
    return normalizeBenefitCategory(item.benefit.category);
  }
  return getVoucherCategoryKey(item.voucher.type);
}

function matchesCardFilter(item: RadarItem, cardId: string): boolean {
  if (cardId === 'all') {
    return true;
  }
  if (item.kind === 'benefit') {
    return item.card.id === cardId;
  }
  return item.voucher.cardId === cardId;
}

function matchesCategoryFilter(item: RadarItem, category?: string): boolean {
  if (!category || category === 'all') {
    return true;
  }
  return getRadarItemCategory(item) === normalizeBenefitCategory(category);
}

/**
 * Pure dashboard aggregation engine.
 * Computes KPI totals, urgency-grouped active radar items, and resolved (completed/skipped) items.
 */
export function buildDashboardSnapshot(
  data: AppData,
  today: DateInput = new Date(),
  filter: RadarFilterOptions = { cardId: 'all', status: 'all' },
): DashboardSnapshot {
  const parsedToday = parseDateInput(today);
  const currentYear = parsedToday.year;
  const todayIso = formatCalendarDate(parsedToday);
  const valuationMode: ValuationMode = filter.valuationMode ?? 'face';
  const hideZeroValued = filter.hideZeroValued ?? false;
  const hasCustomValuation = hasAnyCustomPersonalValuation(data);

  const activeCards = data.cards.filter((card) => !card.archived);
  const activeCardMap = new Map<string, Card>(activeCards.map((card) => [card.id, card]));
  const activeBenefitMap = new Map<string, Benefit>();

  const allActiveItems: RadarItem[] = [];
  const allAwaitingCreditOnlyItems: BenefitRadarItem[] = [];
  const allPendingCreditItems: BenefitRadarItem[] = [];
  const allResolvedItems: RadarItem[] = [];

  for (const benefit of data.benefits) {
    const card = activeCardMap.get(benefit.cardId);
    if (!card) {
      continue;
    }
    activeBenefitMap.set(benefit.id, benefit);

    const cycle = calculateBenefitCycleSafe(benefit, card.anniversaryDate, todayIso);
    const recordKey = makeBenefitRecordKey(benefit.id, cycle.cycleKey);
    const record = data.benefitRecords[recordKey];
    const item = buildBenefitRadarItem(benefit, card, record, todayIso, valuationMode);

    if (item.status === 'completed' || item.status === 'skipped') {
      allResolvedItems.push(item);
    } else if (item.status === 'awaiting-credit') {
      allAwaitingCreditOnlyItems.push(item);
      allPendingCreditItems.push(item);
    } else {
      allActiveItems.push(item);
      if (item.pendingAmount > 0) {
        allPendingCreditItems.push(item);
      }
    }
  }

  let usedVouchersAnnualTotal = 0;
  const yearPrefix = `${currentYear}-`;

  for (const voucher of data.vouchers) {
    // If voucher is tied to a card that is archived, exclude it from the active radar.
    if (voucher.cardId && !activeCardMap.has(voucher.cardId)) {
      continue;
    }
    const card = voucher.cardId ? activeCardMap.get(voucher.cardId) : undefined;

    const daysRemaining = calculateDaysRemaining(voucher.expirationDate, todayIso);
    if (voucher.status === 'expired' || (voucher.status === 'active' && daysRemaining < 0)) {
      continue;
    }

    const urgency = getUrgencyLevel(daysRemaining);
    const effectiveValue = getEffectiveVoucherValue(voucher, valuationMode);
    const personalValueTotal = getEffectiveVoucherValue(voucher, 'personal');

    const item: VoucherRadarItem = {
      kind: 'voucher',
      id: `voucher::${voucher.id}`,
      voucher,
      card,
      effectiveValue,
      personalValueTotal,
      daysRemaining,
      urgency,
      status: voucher.status,
    };

    if (voucher.status === 'active') {
      allActiveItems.push(item);
    } else if (voucher.status === 'used') {
      allResolvedItems.push(item);
      if (voucher.expirationDate.startsWith(yearPrefix) || daysRemaining >= -365) {
        usedVouchersAnnualTotal += effectiveValue;
      }
    }
  }

  // KPI calculations (always reflect the full portfolio under the active valuationMode, independent of UI filters)
  // Rigorous accounting: ONLY confirmed posted amounts count toward annual redeemed & recovery rate;
  // pending credit amounts are tracked separately so users stay informed without inflating ROI.
  let annualBenefitRedeemed = 0;
  let annualBenefitPending = 0;
  for (const record of Object.values(data.benefitRecords)) {
    if (record.skipped) {
      continue;
    }
    const benefit = activeBenefitMap.get(record.benefitId);
    if (!benefit) {
      continue;
    }
    if (isRecordInYear(record, currentYear)) {
      const breakdown = resolveBenefitRecordBreakdown(record, todayIso);
      if (breakdown.postedAmount > 0) {
        annualBenefitRedeemed += getEffectiveBenefitUsed(
          benefit,
          breakdown.postedAmount,
          valuationMode,
        );
      }
      if (breakdown.pendingAmount > 0) {
        annualBenefitPending += getEffectiveBenefitUsed(
          benefit,
          breakdown.pendingAmount,
          valuationMode,
        );
      }
    }
  }

  const annualRedeemedTotal = roundCurrency(annualBenefitRedeemed + usedVouchersAnnualTotal);
  const annualPendingTotal = roundCurrency(annualBenefitPending);
  const totalAnnualFee = roundCurrency(
    activeCards.reduce((sum, card) => sum + Math.max(0, card.annualFee), 0),
  );
  const netValue = roundCurrency(annualRedeemedTotal - totalAnnualFee);
  const recoveryRate =
    totalAnnualFee > 0 ? Math.round((annualRedeemedTotal / totalAnnualFee) * 1000) / 10 : 0;

  const currentCycleRemainingTotal = roundCurrency(
    allActiveItems.reduce((sum, item) => sum + getItemValueForSort(item), 0),
  );
  const urgentItemCount = allActiveItems.filter((item) => item.urgency === 'urgent').length;
  const portfolioPendingCreditCount = allPendingCreditItems.length;
  const portfolioOverduePendingCount = allPendingCreditItems.filter(
    (item) => item.isPendingOverdue,
  ).length;

  // Collect available categories in canonical display order (scoped to current cardId filter).
  const presentCategories = new Set<BenefitCategoryKey>();
  for (const item of allActiveItems) {
    if (matchesCardFilter(item, filter.cardId)) {
      presentCategories.add(getRadarItemCategory(item));
    }
  }
  for (const item of allAwaitingCreditOnlyItems) {
    if (matchesCardFilter(item, filter.cardId)) {
      presentCategories.add(getRadarItemCategory(item));
    }
  }
  for (const item of allResolvedItems) {
    if (matchesCardFilter(item, filter.cardId)) {
      presentCategories.add(getRadarItemCategory(item));
    }
  }
  const availableCategories = BENEFIT_CATEGORIES.map((meta) => meta.key).filter((key) =>
    presentCategories.has(key),
  );

  // Filtered pending-credit items (always scoped to card & category filters)
  const filteredPendingCredit = allPendingCreditItems
    .filter(
      (item) =>
        matchesCardFilter(item, filter.cardId) && matchesCategoryFilter(item, filter.category),
    )
    .sort(comparePendingItems);

  const overduePendingItems = filteredPendingCredit.filter((item) => item.isPendingOverdue);
  const awaitingCreditItems = filteredPendingCredit.filter(
    (item) => item.status === 'awaiting-credit' && !item.isPendingOverdue,
  );
  const overduePendingIdSet = new Set(overduePendingItems.map((item) => item.id));

  // Apply user filters to active unspent items.
  // Exclude items already hoisted into `overduePendingItems` so no card is rendered twice.
  const baseFilteredActive =
    filter.status === 'completed' || filter.status === 'pending-credit'
      ? []
      : allActiveItems.filter(
          (item) =>
            !overduePendingIdSet.has(item.id) &&
            matchesCardFilter(item, filter.cardId) &&
            matchesCategoryFilter(item, filter.category),
        );

  const zeroValuedActiveCount = baseFilteredActive.filter(isItemZeroPersonalValued).length;
  const filteredActive = (
    hideZeroValued
      ? baseFilteredActive.filter((item) => !isItemZeroPersonalValued(item))
      : baseFilteredActive
  ).sort(compareRadarItems);
  const hiddenZeroValuedCount = baseFilteredActive.length - filteredActive.length;

  const filteredResolved =
    filter.status === 'available' || filter.status === 'pending-credit'
      ? []
      : allResolvedItems
          .filter(
            (item) =>
              matchesCardFilter(item, filter.cardId) &&
              matchesCategoryFilter(item, filter.category) &&
              (!hideZeroValued || !isItemZeroPersonalValued(item)),
          )
          .sort(compareRadarItems);

  const activeGroups: RadarUrgencyGroups = {
    urgent: [],
    warning: [],
    normal: [],
  };

  for (const item of filteredActive) {
    activeGroups[item.urgency].push(item);
  }

  return {
    todayIso,
    currentYear,
    valuationMode,
    hasCustomValuation,
    activeCards,
    availableCategories,
    kpi: {
      annualRedeemedTotal,
      annualPendingTotal,
      totalAnnualFee,
      netValue,
      recoveryRate,
      currentCycleRemainingTotal,
      activeItemCount: allActiveItems.length,
      urgentItemCount,
      pendingCreditCount: portfolioPendingCreditCount,
      overduePendingCount: portfolioOverduePendingCount,
    },
    activeGroups,
    pendingCreditItems: filteredPendingCredit,
    overduePendingItems,
    awaitingCreditItems,
    resolvedItems: filteredResolved,
    totalActiveCount: filteredActive.length,
    totalResolvedCount: filteredResolved.length,
    pendingCreditCount: filteredPendingCredit.length,
    overduePendingCount: overduePendingItems.length,
    zeroValuedActiveCount,
    hiddenZeroValuedCount,
  };
}
