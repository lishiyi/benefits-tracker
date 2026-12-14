import {
  calculateBenefitCycle,
  calculateDaysRemaining,
  getUrgencyLevel,
  parseDateInput,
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
  type Voucher,
} from '../types/models';
import {
  BENEFIT_CATEGORIES,
  getVoucherCategoryKey,
  normalizeBenefitCategory,
  type BenefitCategoryKey,
} from '../utils/benefitCategories';

export type BenefitRadarStatus = 'pending' | 'partial' | 'completed' | 'skipped';
export type RadarStatusFilter = 'all' | 'available' | 'completed';

export interface BenefitRadarItem {
  kind: 'benefit';
  id: string;
  benefit: Benefit;
  card: Card;
  cycle: BenefitCycleInfo;
  record?: BenefitRecord;
  usedAmount: number;
  remainingAmount: number;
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
  /** Total amount redeemed in the current calendar year across active cards' non-skipped records and used vouchers. */
  annualRedeemedTotal: number;
  /** Sum of annual fees for all non-archived cards. */
  totalAnnualFee: number;
  /** Annual redeemed total minus total annual fee. */
  netValue: number;
  /** Recovery rate percentage (0 when totalAnnualFee is 0). */
  recoveryRate: number;
  /** Remaining unused value across current-cycle benefits and active vouchers. */
  currentCycleRemainingTotal: number;
  /** Count of active (not completed, not skipped) items on the radar. */
  activeItemCount: number;
  /** Count of urgent (<= 7 days) active items. */
  urgentItemCount: number;
}

export interface RadarFilterOptions {
  cardId: string; // 'all' or specific Card.id
  status: RadarStatusFilter;
  category?: string; // 'all' or BenefitCategoryKey
}

export interface DashboardSnapshot {
  todayIso: string;
  currentYear: number;
  activeCards: Card[];
  availableCategories: BenefitCategoryKey[];
  kpi: DashboardKpiSummary;
  activeGroups: RadarUrgencyGroups;
  resolvedItems: RadarItem[];
  totalActiveCount: number;
  totalResolvedCount: number;
}

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

function getItemValueForSort(item: RadarItem): number {
  return item.kind === 'benefit' ? item.remainingAmount : item.voucher.value;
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

function isRecordInYear(record: BenefitRecord, currentYear: number): boolean {
  const yearStr = String(currentYear);
  if (record.cycleKey.startsWith(yearStr)) {
    return true;
  }
  // For annual-cardmember cycles (CM-YYYY-MM-DD), attribute redemption to the year it was updated.
  if (record.cycleKey.startsWith('CM-') && record.updatedAt.startsWith(yearStr)) {
    return true;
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
  const todayIso = `${String(parsedToday.year).padStart(4, '0')}-${String(parsedToday.month).padStart(2, '0')}-${String(parsedToday.day).padStart(2, '0')}`;

  const activeCards = data.cards.filter((card) => !card.archived);
  const activeCardMap = new Map<string, Card>(activeCards.map((card) => [card.id, card]));
  const activeBenefitIds = new Set<string>();

  const allActiveItems: RadarItem[] = [];
  const allResolvedItems: RadarItem[] = [];

  for (const benefit of data.benefits) {
    const card = activeCardMap.get(benefit.cardId);
    if (!card) {
      continue;
    }
    activeBenefitIds.add(benefit.id);

    const cycle = calculateBenefitCycle(benefit, card.anniversaryDate, todayIso);
    const recordKey = makeBenefitRecordKey(benefit.id, cycle.cycleKey);
    const record = data.benefitRecords[recordKey];
    const usedAmount = record ? Math.max(0, roundCurrency(record.usedAmount)) : 0;
    const remainingAmount = Math.max(0, roundCurrency(benefit.amount - usedAmount));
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

    const item: BenefitRadarItem = {
      kind: 'benefit',
      id: `benefit::${benefit.id}::${cycle.cycleKey}`,
      benefit,
      card,
      cycle,
      record,
      usedAmount,
      remainingAmount,
      progressPercent,
      status,
      daysRemaining: cycle.daysRemaining,
      urgency: cycle.urgency,
    };

    if (status === 'completed' || status === 'skipped') {
      allResolvedItems.push(item);
    } else {
      allActiveItems.push(item);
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

    const item: VoucherRadarItem = {
      kind: 'voucher',
      id: `voucher::${voucher.id}`,
      voucher,
      card,
      daysRemaining,
      urgency,
      status: voucher.status,
    };

    if (voucher.status === 'active') {
      allActiveItems.push(item);
    } else if (voucher.status === 'used') {
      allResolvedItems.push(item);
      if (voucher.expirationDate.startsWith(yearPrefix) || daysRemaining >= -365) {
        usedVouchersAnnualTotal += voucher.value;
      }
    }
  }

  // KPI calculations (always reflect the full portfolio, independent of UI filters)
  let annualBenefitRedeemed = 0;
  for (const record of Object.values(data.benefitRecords)) {
    if (record.skipped || record.usedAmount <= 0) {
      continue;
    }
    if (!activeBenefitIds.has(record.benefitId)) {
      continue;
    }
    if (isRecordInYear(record, currentYear)) {
      annualBenefitRedeemed += record.usedAmount;
    }
  }

  const annualRedeemedTotal = roundCurrency(annualBenefitRedeemed + usedVouchersAnnualTotal);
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

  // Collect available categories in canonical display order (scoped to current cardId filter).
  const presentCategories = new Set<BenefitCategoryKey>();
  for (const item of allActiveItems) {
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

  // Apply user filters
  const filteredActive =
    filter.status === 'completed'
      ? []
      : allActiveItems
          .filter(
            (item) =>
              matchesCardFilter(item, filter.cardId) &&
              matchesCategoryFilter(item, filter.category),
          )
          .sort(compareRadarItems);

  const filteredResolved =
    filter.status === 'available'
      ? []
      : allResolvedItems
          .filter(
            (item) =>
              matchesCardFilter(item, filter.cardId) &&
              matchesCategoryFilter(item, filter.category),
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
    activeCards,
    availableCategories,
    kpi: {
      annualRedeemedTotal,
      totalAnnualFee,
      netValue,
      recoveryRate,
      currentCycleRemainingTotal,
      activeItemCount: allActiveItems.length,
      urgentItemCount,
    },
    activeGroups,
    resolvedItems: filteredResolved,
    totalActiveCount: filteredActive.length,
    totalResolvedCount: filteredResolved.length,
  };
}
