import { useCallback, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  Hourglass,
  Radar,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  buildDashboardSnapshot,
  getRadarItemCategory,
  type BenefitRadarItem,
  type RadarItem,
  type RadarStatusFilter,
  type VoucherRadarItem,
} from '../engine/dashboardEngine';
import {
  evaluateCardRenewal,
  evaluateCardRenewals,
} from '../engine/renewalEngine';
import { cloneBenefitRecord, useAppStore } from '../store/useAppStore';
import {
  makeBenefitRecordKey,
  type BenefitRedemptionStatus,
} from '../types/models';
import {
  BENEFIT_CATEGORIES,
  type BenefitCategoryKey,
} from '../utils/benefitCategories';
import { formatMoney } from '../utils/formatters';
import { KpiBar } from './KpiBar';
import { PartialRedeemModal } from './PartialRedeemModal';
import { RadarFilterBar, type RadarGroupBy } from './RadarFilterBar';
import {
  DEFAULT_RADAR_GROUP_BY,
  DEFAULT_RADAR_HIDE_ZERO_VALUED,
  DEFAULT_RADAR_VALUATION_MODE,
  RadarFilterSheet,
} from './RadarFilterSheet';
import { RadarItemCard } from './RadarItemCard';
import { RenewalReviewModal } from './RenewalReviewModal';
import { UndoToast, type UndoToastItem } from './UndoToast';

export type UrgencySectionKey = 'urgent' | 'warning' | 'normal';

interface UrgencySectionConfig {
  key: UrgencySectionKey;
  title: string;
  subtitle: string;
  dotClass: string;
  badgeClass: string;
}

const VALID_URGENCY_KEYS: readonly UrgencySectionKey[] = ['urgent', 'warning', 'normal'];

export const COLLAPSED_SECTIONS_STORAGE_KEY = 'cardperk:radar-collapsed-sections';
export const RADAR_GROUP_BY_STORAGE_KEY = 'cardperk:radar-group-by';
export const RADAR_HIDE_ZERO_VALUED_STORAGE_KEY = 'cardperk:radar-hide-zero-valued';

export function readCollapsedSections(
  storage?: Pick<Storage, 'getItem'>,
): UrgencySectionKey[] {
  try {
    const store = storage ?? window.localStorage;
    const raw = store.getItem(COLLAPSED_SECTIONS_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const seen = new Set<UrgencySectionKey>();
    for (const item of parsed) {
      if (
        typeof item === 'string' &&
        (VALID_URGENCY_KEYS as readonly string[]).includes(item)
      ) {
        seen.add(item as UrgencySectionKey);
      }
    }
    return Array.from(seen);
  } catch {
    return [];
  }
}

export function writeCollapsedSections(
  keys: readonly UrgencySectionKey[],
  storage?: Pick<Storage, 'setItem'>,
): void {
  try {
    const store = storage ?? window.localStorage;
    store.setItem(COLLAPSED_SECTIONS_STORAGE_KEY, JSON.stringify(keys));
  } catch {
    // Ignore storage errors (e.g. private mode or quota exceeded).
  }
}

export function readRadarGroupBy(
  storage?: Pick<Storage, 'getItem'>,
): RadarGroupBy {
  try {
    const store = storage ?? window.localStorage;
    const raw = store.getItem(RADAR_GROUP_BY_STORAGE_KEY);
    if (raw === 'category' || raw === 'urgency') {
      return raw;
    }
    return 'urgency';
  } catch {
    return 'urgency';
  }
}

export function writeRadarGroupBy(
  groupBy: RadarGroupBy,
  storage?: Pick<Storage, 'setItem'>,
): void {
  try {
    const store = storage ?? window.localStorage;
    store.setItem(RADAR_GROUP_BY_STORAGE_KEY, groupBy);
  } catch {
    // Ignore storage errors (e.g. private mode or quota exceeded).
  }
}

export function readHideZeroValued(storage?: Pick<Storage, 'getItem'>): boolean {
  try {
    const store = storage ?? window.localStorage;
    const raw = store.getItem(RADAR_HIDE_ZERO_VALUED_STORAGE_KEY);
    if (raw === 'false') {
      return false;
    }
    return true;
  } catch {
    return true;
  }
}

export function writeHideZeroValued(
  hideZero: boolean,
  storage?: Pick<Storage, 'setItem'>,
): void {
  try {
    const store = storage ?? window.localStorage;
    store.setItem(RADAR_HIDE_ZERO_VALUED_STORAGE_KEY, String(hideZero));
  } catch {
    // Ignore storage errors (e.g. private mode or quota exceeded).
  }
}

export function computeSectionSubtotal(items: readonly RadarItem[]): number {
  const total = items.reduce(
    (sum, item) =>
      sum +
      (item.kind === 'benefit'
        ? (item.effectiveRemainingAmount ?? item.remainingAmount)
        : (item.effectiveValue ?? item.voucher.value)),
    0,
  );
  return Math.round(total * 100) / 100;
}

export function computePendingSubtotal(items: readonly BenefitRadarItem[]): number {
  const total = items.reduce(
    (sum, item) => sum + (item.effectivePendingAmount ?? item.pendingAmount),
    0,
  );
  return Math.round(total * 100) / 100;
}

export function isSectionCollapsed<T extends string>(
  key: T,
  collapsedSections: readonly T[],
  effectiveCardId: string,
  selectedCategory: string = 'all',
): boolean {
  if (effectiveCardId !== 'all' || selectedCategory !== 'all') {
    return false;
  }
  return collapsedSections.includes(key);
}

const URGENCY_SECTIONS: readonly UrgencySectionConfig[] = [
  {
    key: 'urgent',
    title: '即将过期',
    subtitle: '7 天内到期',
    dotClass: 'bg-rose-500',
    badgeClass: 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
  },
  {
    key: 'warning',
    title: '近期关注',
    subtitle: '8–30 天内到期',
    dotClass: 'bg-amber-500',
    badgeClass: 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  },
  {
    key: 'normal',
    title: '时间充裕',
    subtitle: '30 天以上',
    dotClass: 'bg-emerald-500',
    badgeClass: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  },
] as const;

export function DashboardView() {
  const {
    data,
    todayIso,
    isDemoDataLoaded,
    valuationMode,
    setValuationMode,
    redeemBenefitFull,
    redeemBenefitPartial,
    markBenefitPending,
    confirmBenefitPending,
    revertBenefitPending,
    skipBenefit,
    restoreBenefit,
    restoreBenefitRecordSnapshot,
    markVoucherUsed,
    restoreVoucher,
    restoreVoucherSnapshot,
    upsertRenewalReview,
    deleteRenewalReview,
    loadDemoData,
    clearAllData,
  } = useAppStore();

  const [selectedCardId, setSelectedCardId] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<RadarStatusFilter>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [groupBy, setGroupBy] = useState<RadarGroupBy>(() => readRadarGroupBy());
  const [hideZeroValued, setHideZeroValued] = useState<boolean>(() => readHideZeroValued());
  const [filterSheetOpen, setFilterSheetOpen] = useState<boolean>(false);
  const [undoToast, setUndoToast] = useState<UndoToastItem | null>(null);
  const undoToastSeqRef = useRef<number>(0);
  const [awaitingExpanded, setAwaitingExpanded] = useState<boolean>(true);
  const [resolvedExpanded, setResolvedExpanded] = useState<boolean>(false);
  const [partialTarget, setPartialTarget] = useState<BenefitRadarItem | null>(null);
  const [renewalModalCardId, setRenewalModalCardId] = useState<string | null>(null);
  const [renewalBannerExpanded, setRenewalBannerExpanded] = useState<boolean>(false);
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const [collapsedSections, setCollapsedSections] = useState<UrgencySectionKey[]>(() =>
    readCollapsedSections(),
  );
  const [collapsedCategories, setCollapsedCategories] = useState<BenefitCategoryKey[]>([]);

  const showUndoToast = useCallback((message: string, onUndo: () => void) => {
    undoToastSeqRef.current += 1;
    setUndoToast({
      id: undoToastSeqRef.current,
      message,
      onUndo,
    });
  }, []);

  const dismissUndoToast = useCallback(() => {
    setUndoToast(null);
  }, []);

  const snapshot = useMemo(
    () =>
      buildDashboardSnapshot(data, todayIso, {
        cardId: selectedCardId,
        status: statusFilter,
        category: selectedCategory,
        valuationMode,
        hideZeroValued,
      }),
    [data, todayIso, selectedCardId, statusFilter, selectedCategory, valuationMode, hideZeroValued],
  );

  // Reset card filter if selected card was removed/cleared.
  const effectiveCardId =
    selectedCardId === 'all' || snapshot.activeCards.some((c) => c.id === selectedCardId)
      ? selectedCardId
      : 'all';

  const pendingRenewals = useMemo(() => {
    const allInWindow = evaluateCardRenewals(data, todayIso, valuationMode);
    return allInWindow.filter(
      (item) =>
        item.needsAttention &&
        (effectiveCardId === 'all' || item.card.id === effectiveCardId),
    );
  }, [data, todayIso, valuationMode, effectiveCardId]);

  const activeRenewalEvaluation = useMemo(() => {
    if (!renewalModalCardId) return null;
    const card = data.cards.find((c) => c.id === renewalModalCardId);
    if (!card) return null;
    return evaluateCardRenewal(card, data, todayIso, valuationMode);
  }, [renewalModalCardId, data, todayIso, valuationMode]);

  const isFilteredByCardOrCategory =
    effectiveCardId !== 'all' || selectedCategory !== 'all';

  // Group active items by canonical category order when `groupBy === 'category'`.
  // Concatenating urgent -> warning -> normal preserves ascending `daysRemaining` order within each group.
  const activeCategoryGroups = useMemo(() => {
    const grouped = new Map<BenefitCategoryKey, RadarItem[]>();
    const orderedActive = [
      ...snapshot.activeGroups.urgent,
      ...snapshot.activeGroups.warning,
      ...snapshot.activeGroups.normal,
    ];
    for (const item of orderedActive) {
      const key = getRadarItemCategory(item);
      const list = grouped.get(key);
      if (list) {
        list.push(item);
      } else {
        grouped.set(key, [item]);
      }
    }
    return BENEFIT_CATEGORIES.map((meta) => ({
      meta,
      items: grouped.get(meta.key) ?? [],
    })).filter((group) => group.items.length > 0);
  }, [snapshot.activeGroups]);

  const isPortfolioEmpty =
    snapshot.activeCards.length === 0 &&
    data.benefits.length === 0 &&
    data.vouchers.length === 0;

  const handleGroupByChange = (next: RadarGroupBy) => {
    setGroupBy(next);
    writeRadarGroupBy(next);
  };

  const handleToggleHideZeroValued = () => {
    setHideZeroValued((prev) => {
      const next = !prev;
      writeHideZeroValued(next);
      return next;
    });
  };

  const handleResetFilterSheetDefaults = () => {
    setSelectedCardId('all');
    handleGroupByChange(DEFAULT_RADAR_GROUP_BY);
    setValuationMode(DEFAULT_RADAR_VALUATION_MODE);
    setHideZeroValued(DEFAULT_RADAR_HIDE_ZERO_VALUED);
    writeHideZeroValued(DEFAULT_RADAR_HIDE_ZERO_VALUED);
  };

  const handleToggleSection = (key: UrgencySectionKey) => {
    if (isFilteredByCardOrCategory) {
      return;
    }
    setCollapsedSections((prev) => {
      const next = prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key];
      writeCollapsedSections(next);
      return next;
    });
  };

  const handleToggleCategorySection = (key: BenefitCategoryKey) => {
    if (isFilteredByCardOrCategory) {
      return;
    }
    setCollapsedCategories((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const handleToggleItemExpand = (itemId: string) => {
    setExpandedItemId((prev) => (prev === itemId ? null : itemId));
  };

  const captureBenefitSnapshot = (benefitId: string, cycleKey: string) =>
    cloneBenefitRecord(data.benefitRecords[makeBenefitRecordKey(benefitId, cycleKey)]);

  const handleRedeemFull = (item: BenefitRadarItem) => {
    const prevRecord = captureBenefitSnapshot(item.benefit.id, item.cycle.cycleKey);
    redeemBenefitFull(item.benefit.id, item.cycle.cycleKey, item.benefit.amount);
    showUndoToast(`已标记「${item.benefit.title}」全额已到账`, () => {
      restoreBenefitRecordSnapshot(item.benefit.id, item.cycle.cycleKey, prevRecord);
    });
  };

  const handleConfirmPartialRedeem = (
    benefitId: string,
    cycleKey: string,
    deltaAmount: number,
    note?: string,
    options?: { status?: BenefitRedemptionStatus; spentDate?: string },
  ) => {
    const prevRecord = captureBenefitSnapshot(benefitId, cycleKey);
    const targetBenefit = data.benefits.find((b) => b.id === benefitId);
    redeemBenefitPartial(benefitId, cycleKey, deltaAmount, note, options);
    const title = targetBenefit?.title ?? '该福利';
    const currency = targetBenefit?.currency ?? 'USD';
    const actionLabel = options?.status === 'pending' ? '记待到账' : '核销';
    showUndoToast(`已${actionLabel}「${title}」${formatMoney(deltaAmount, currency)}`, () => {
      restoreBenefitRecordSnapshot(benefitId, cycleKey, prevRecord);
    });
  };

  const handleMarkPending = (item: BenefitRadarItem) => {
    const prevRecord = captureBenefitSnapshot(item.benefit.id, item.cycle.cycleKey);
    const targetAmount = item.remainingAmount > 0 ? item.remainingAmount : item.benefit.amount;
    markBenefitPending(item.benefit.id, item.cycle.cycleKey, targetAmount);
    showUndoToast(`已标记「${item.benefit.title}」待到账`, () => {
      restoreBenefitRecordSnapshot(item.benefit.id, item.cycle.cycleKey, prevRecord);
    });
  };

  const handleConfirmPending = (item: BenefitRadarItem) => {
    const prevRecord = captureBenefitSnapshot(item.benefit.id, item.cycle.cycleKey);
    confirmBenefitPending(item.benefit.id, item.cycle.cycleKey);
    showUndoToast(`已确认「${item.benefit.title}」到账`, () => {
      restoreBenefitRecordSnapshot(item.benefit.id, item.cycle.cycleKey, prevRecord);
    });
  };

  const handleRevertPending = (item: BenefitRadarItem) => {
    revertBenefitPending(item.benefit.id, item.cycle.cycleKey);
  };

  const handleSkipBenefit = (item: BenefitRadarItem) => {
    const prevRecord = captureBenefitSnapshot(item.benefit.id, item.cycle.cycleKey);
    skipBenefit(item.benefit.id, item.cycle.cycleKey);
    showUndoToast(`已跳过本周期「${item.benefit.title}」`, () => {
      restoreBenefitRecordSnapshot(item.benefit.id, item.cycle.cycleKey, prevRecord);
    });
  };

  const handleRestoreBenefit = (item: BenefitRadarItem) => {
    restoreBenefit(item.benefit.id, item.cycle.cycleKey);
  };

  const handleMarkVoucherUsed = (item: VoucherRadarItem) => {
    const prevStatus = item.voucher.status;
    markVoucherUsed(item.voucher.id);
    showUndoToast(`已核销卡券「${item.voucher.title}」`, () => {
      restoreVoucherSnapshot(item.voucher.id, prevStatus);
    });
  };

  const handleRestoreVoucher = (item: VoucherRadarItem) => {
    restoreVoucher(item.voucher.id);
  };

  const renderItem = (item: RadarItem) => (
    <RadarItemCard
      key={item.id}
      item={item}
      valuationMode={valuationMode}
      expanded={expandedItemId === item.id}
      onToggleExpand={() => handleToggleItemExpand(item.id)}
      onRedeemFull={handleRedeemFull}
      onMarkPending={handleMarkPending}
      onConfirmPending={handleConfirmPending}
      onRevertPending={handleRevertPending}
      onOpenPartial={setPartialTarget}
      onSkipBenefit={handleSkipBenefit}
      onRestoreBenefit={handleRestoreBenefit}
      onMarkVoucherUsed={handleMarkVoucherUsed}
      onRestoreVoucher={handleRestoreVoucher}
    />
  );

  if (isPortfolioEmpty) {
    return (
      <div className="space-y-6">
        <KpiBar
          kpi={snapshot.kpi}
          currentYear={snapshot.currentYear}
          valuationMode={valuationMode}
          onValuationModeChange={setValuationMode}
          hasCustomValuation={snapshot.hasCustomValuation}
        />

        <section className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center dark:border-slate-700 dark:bg-slate-900">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <Radar className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-lg font-semibold text-slate-900 dark:text-white">
            紧迫雷达已就绪
          </h1>
          <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-slate-500 dark:text-slate-400">
            当前本地暂无信用卡福利或卡券记录。你可以一键加载虚构演示数据，立即体验紧迫度分组、部分核销与年度回本统计。
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={loadDemoData}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-xs transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              一键加载演示数据
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-2.5 sm:space-y-3">
      {/* Demo Data Banner (Temporary helper for quick preview) */}
      {isDemoDataLoaded && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 sm:px-3.5 sm:py-2.5">
          <span className="inline-flex items-center gap-1.5">
            <Database className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            当前为演示体验数据（全部为虚构占位数据，仅保存在本地浏览器）。
          </span>
          <button
            type="button"
            onClick={() => {
              setSelectedCardId('all');
              setStatusFilter('all');
              setSelectedCategory('all');
              clearAllData();
            }}
            className="inline-flex items-center gap-1 font-medium text-rose-600 hover:text-rose-700 dark:text-rose-400 dark:hover:text-rose-300"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            清空演示数据
          </button>
        </div>
      )}

      {/* KPI Summary Bar */}
      <KpiBar
        kpi={snapshot.kpi}
        currentYear={snapshot.currentYear}
        valuationMode={valuationMode}
        onValuationModeChange={setValuationMode}
        hasCustomValuation={snapshot.hasCustomValuation}
        onOpenFilterSheet={() => setFilterSheetOpen(true)}
      />

      {/* Compact Annual Fee Renewal Review Banner */}
      {pendingRenewals.length > 0 && (() => {
        const primary = pendingRenewals[0]!;
        const isGrace = primary.phase === 'grace-window';
        const hasMultiple = pendingRenewals.length > 1;
        const formatWindowStatus = (item: typeof primary) =>
          item.phase === 'grace-window'
            ? item.graceDaysRemaining === 0
              ? '退费窗口最后 1 天'
              : `年费退费窗口剩 ${item.graceDaysRemaining} 天`
            : `年费倒计时 ${item.daysUntilAnniversary} 天`;

        return (
          <section
            aria-label="年费续费体检提醒"
            className={`overflow-hidden rounded-xl border transition-colors ${
              isGrace
                ? 'border-rose-200/90 bg-rose-50/70 dark:border-rose-900/70 dark:bg-rose-950/25'
                : 'border-amber-200/90 bg-amber-50/70 dark:border-amber-900/70 dark:bg-amber-950/25'
            }`}
          >
            <div className="flex items-center justify-between gap-2 px-3 py-2">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <CalendarClock
                  className={`h-4 w-4 shrink-0 ${
                    isGrace
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                  aria-hidden="true"
                />
                <p className="min-w-0 flex-1 text-xs leading-snug text-slate-800 dark:text-slate-100">
                  <span className="font-semibold">{primary.card.name}</span>
                  <span className="mx-1 text-slate-400 dark:text-slate-500">·</span>
                  <span
                    className={`font-semibold tabular-nums ${
                      isGrace
                        ? 'text-rose-700 dark:text-rose-300'
                        : 'text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {formatWindowStatus(primary)}
                  </span>
                  <span className="mx-1 text-slate-400 dark:text-slate-500">·</span>
                  <span className="whitespace-nowrap tabular-nums text-slate-600 dark:text-slate-300">
                    过去一年净收益{' '}
                    <strong
                      className={
                        primary.metrics.netValue >= 0
                          ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                          : 'font-semibold text-rose-700 dark:text-rose-400'
                      }
                    >
                      {primary.metrics.netValue >= 0 ? '+' : ''}
                      {formatMoney(primary.metrics.netValue)}
                    </strong>
                  </span>
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {hasMultiple && (
                  <button
                    type="button"
                    onClick={() => setRenewalBannerExpanded((prev) => !prev)}
                    aria-expanded={renewalBannerExpanded}
                    className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200/80 bg-white/80 px-2 py-1 text-[11px] font-medium text-slate-700 tabular-nums transition-colors hover:bg-white dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <span>+{pendingRenewals.length - 1}</span>
                    {renewalBannerExpanded ? (
                      <ChevronDown className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="h-3 w-3" aria-hidden="true" />
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setRenewalModalCardId(primary.card.id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold text-white shadow-2xs transition-colors ${
                    isGrace
                      ? 'bg-rose-600 hover:bg-rose-700 dark:bg-rose-500 dark:hover:bg-rose-400'
                      : 'bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200'
                  }`}
                >
                  去体检
                </button>
              </div>
            </div>

            {hasMultiple && renewalBannerExpanded && (
              <div
                className={`divide-y border-t ${
                  isGrace
                    ? 'divide-rose-200/60 border-rose-200/70 dark:divide-rose-900/50 dark:border-rose-900/60'
                    : 'divide-amber-200/60 border-amber-200/70 dark:divide-amber-900/50 dark:border-amber-900/60'
                }`}
              >
                {pendingRenewals.slice(1).map((item) => {
                  const itemGrace = item.phase === 'grace-window';
                  return (
                    <div
                      key={item.card.id}
                      className="flex items-center justify-between gap-2 px-3 py-2"
                    >
                      <p className="min-w-0 flex-1 pl-6 text-xs leading-snug text-slate-800 dark:text-slate-100">
                        <span className="font-semibold">{item.card.name}</span>
                        <span className="mx-1 text-slate-400 dark:text-slate-500">·</span>
                        <span
                          className={`font-semibold tabular-nums ${
                            itemGrace
                              ? 'text-rose-700 dark:text-rose-300'
                              : 'text-amber-800 dark:text-amber-300'
                          }`}
                        >
                          {formatWindowStatus(item)}
                        </span>
                        <span className="mx-1 text-slate-400 dark:text-slate-500">·</span>
                        <span className="whitespace-nowrap tabular-nums text-slate-600 dark:text-slate-300">
                          净收益{' '}
                          <strong
                            className={
                              item.metrics.netValue >= 0
                                ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                : 'font-semibold text-rose-700 dark:text-rose-400'
                            }
                          >
                            {item.metrics.netValue >= 0 ? '+' : ''}
                            {formatMoney(item.metrics.netValue)}
                          </strong>
                        </span>
                      </p>
                      <button
                        type="button"
                        onClick={() => setRenewalModalCardId(item.card.id)}
                        className="shrink-0 rounded-lg border border-slate-200/90 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
                      >
                        去体检
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })()}

      {/* Lightweight Filter Bar */}
      <RadarFilterBar
        cards={snapshot.activeCards}
        selectedCardId={effectiveCardId}
        onCardChange={setSelectedCardId}
        statusFilter={statusFilter}
        onStatusChange={setStatusFilter}
        availableCategories={snapshot.availableCategories}
        selectedCategory={selectedCategory}
        onCategoryChange={setSelectedCategory}
        groupBy={groupBy}
        onGroupByChange={handleGroupByChange}
        valuationMode={valuationMode}
        hideZeroValued={hideZeroValued}
        onToggleHideZeroValued={handleToggleHideZeroValued}
        zeroValuedCount={snapshot.zeroValuedActiveCount}
        pendingCreditCount={snapshot.pendingCreditCount}
        overduePendingCount={snapshot.overduePendingCount}
        onOpenFilterSheet={() => setFilterSheetOpen(true)}
      />

      {/* Pending Credit Filter View ("待到账") */}
      {statusFilter === 'pending-credit' && (
        <div className="space-y-3">
          {snapshot.pendingCreditItems.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white px-6 py-10 text-center dark:border-slate-800 dark:bg-slate-900">
              <Hourglass
                className="mx-auto h-8 w-8 text-sky-500"
                aria-hidden="true"
              />
              <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
                当前筛选下没有待到账项目
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                刷卡消费后可在福利卡片中点击「已刷待到账」，方便追踪银行报销进度。
              </p>
            </div>
          ) : (
            <section aria-label="待到账追踪" className="space-y-2">
              <div className="flex items-center justify-between gap-2 px-1 py-1">
                <span className="flex min-w-0 items-center gap-1.5">
                  <Hourglass
                    className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400"
                    aria-hidden="true"
                  />
                  <h2 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                    已消费 · 待到账
                  </h2>
                  {snapshot.overduePendingCount > 0 && (
                    <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800 tabular-nums dark:bg-amber-950/80 dark:text-amber-300">
                      <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                      {snapshot.overduePendingCount} 项超 14 天
                    </span>
                  )}
                </span>
                <span className="shrink-0 rounded-full bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-700 tabular-nums dark:bg-sky-950/60 dark:text-sky-300">
                  {formatMoney(computePendingSubtotal(snapshot.pendingCreditItems))} ·{' '}
                  {snapshot.pendingCreditItems.length} 项
                </span>
              </div>
              <div className="space-y-2">{snapshot.pendingCreditItems.map(renderItem)}</div>
            </section>
          )}
        </div>
      )}

      {/* Overdue Pending Reconciliation Alert Section (Always Prominent in "全部" and "待用") */}
      {(statusFilter === 'all' || statusFilter === 'available') &&
        snapshot.overduePendingItems.length > 0 && (
          <section
            aria-label="待到账核对预警"
            className="space-y-2 rounded-2xl border border-amber-200/90 bg-amber-50/50 p-2.5 dark:border-amber-900/70 dark:bg-amber-950/20 sm:p-3"
          >
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="flex min-w-0 items-center gap-1.5">
                <AlertTriangle
                  className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
                  aria-hidden="true"
                />
                <h2 className="truncate text-sm font-semibold text-amber-900 dark:text-amber-200">
                  待到账核对
                </h2>
                <span className="hidden text-xs text-amber-700 dark:text-amber-400 sm:inline">
                  已超 14 天未确认，建议核对账单
                </span>
              </span>
              <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800 tabular-nums dark:bg-amber-950/80 dark:text-amber-300">
                {formatMoney(computePendingSubtotal(snapshot.overduePendingItems))} ·{' '}
                {snapshot.overduePendingItems.length} 项
              </span>
            </div>
            <div className="space-y-2">{snapshot.overduePendingItems.map(renderItem)}</div>
          </section>
        )}

      {/* Active Items (Grouped by Urgency or Category) */}
      {(statusFilter === 'all' || statusFilter === 'available') && (
        <div className="space-y-3.5">
          {snapshot.totalActiveCount === 0 &&
          snapshot.overduePendingItems.length === 0 &&
          (statusFilter === 'available' || snapshot.awaitingCreditItems.length === 0) ? (
            <div className="rounded-2xl border border-slate-200 bg-white px-6 py-10 text-center dark:border-slate-800 dark:bg-slate-900">
              <CheckCircle2
                className="mx-auto h-8 w-8 text-emerald-500"
                aria-hidden="true"
              />
              <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
                当前筛选下没有待核销项目
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {snapshot.hiddenZeroValuedCount > 0
                  ? `已隐藏 ${snapshot.hiddenZeroValuedCount} 项个人估值为 $0 的项目，可点击下方按钮展开查看。`
                  : selectedCategory !== 'all'
                    ? `「${selectedCategory}」分类下暂无待核销项，可切换回全部类型查看。`
                    : '本周期所有相关福利均已处理完毕，干得漂亮。'}
              </p>
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                {snapshot.hiddenZeroValuedCount > 0 && (
                  <button
                    type="button"
                    onClick={handleToggleHideZeroValued}
                    className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    显示 $0 估值项
                  </button>
                )}
                {selectedCategory !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setSelectedCategory('all')}
                    className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    切回全部类型
                  </button>
                )}
              </div>
            </div>
          ) : groupBy === 'category' ? (
            activeCategoryGroups.map(({ meta, items }) => {
              const Icon = meta.icon;
              const collapsed = isSectionCollapsed(
                meta.key,
                collapsedCategories,
                effectiveCardId,
                selectedCategory,
              );
              const subtotal = computeSectionSubtotal(items);

              return (
                <section key={meta.key} aria-label={meta.label} className="space-y-2">
                  <button
                    type="button"
                    onClick={() => handleToggleCategorySection(meta.key)}
                    aria-expanded={!collapsed}
                    className={`touch-chrome flex w-full items-center justify-between gap-2 rounded-lg px-1 py-1 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 dark:focus-visible:ring-slate-600 ${
                      isFilteredByCardOrCategory
                        ? 'cursor-default'
                        : 'hover:bg-slate-100/80 active:opacity-80 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      {collapsed ? (
                        <ChevronRight
                          className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500"
                          aria-hidden="true"
                        />
                      ) : (
                        <ChevronDown
                          className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500"
                          aria-hidden="true"
                        />
                      )}
                      <span
                        className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md ${meta.iconContainerClass}`}
                      >
                        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                      <h2 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                        {meta.label}
                      </h2>
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${meta.badgeClass}`}
                    >
                      {formatMoney(subtotal)} · {items.length} 项
                    </span>
                  </button>

                  {!collapsed && <div className="space-y-2">{items.map(renderItem)}</div>}
                </section>
              );
            })
          ) : (
            URGENCY_SECTIONS.map((section) => {
              const items = snapshot.activeGroups[section.key];
              if (items.length === 0) {
                return null;
              }
              const collapsed = isSectionCollapsed(
                section.key,
                collapsedSections,
                effectiveCardId,
                selectedCategory,
              );
              const subtotal = computeSectionSubtotal(items);

              return (
                <section key={section.key} aria-label={section.title} className="space-y-2">
                  <button
                    type="button"
                    onClick={() => handleToggleSection(section.key)}
                    aria-expanded={!collapsed}
                    className={`touch-chrome flex w-full items-center justify-between gap-2 rounded-lg px-1 py-1 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 dark:focus-visible:ring-slate-600 ${
                      isFilteredByCardOrCategory
                        ? 'cursor-default'
                        : 'hover:bg-slate-100/80 active:opacity-80 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      {collapsed ? (
                        <ChevronRight
                          className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500"
                          aria-hidden="true"
                        />
                      ) : (
                        <ChevronDown
                          className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500"
                          aria-hidden="true"
                        />
                      )}
                      <span
                        aria-hidden="true"
                        className={`h-2 w-2 shrink-0 rounded-full ${section.dotClass}`}
                      />
                      <h2 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                        {section.title}
                      </h2>
                      <span className="hidden text-xs text-slate-500 dark:text-slate-400 sm:inline">
                        {section.subtitle}
                      </span>
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${section.badgeClass}`}
                    >
                      {formatMoney(subtotal)} · {items.length} 项
                    </span>
                  </button>

                  {!collapsed && <div className="space-y-2">{items.map(renderItem)}</div>}
                </section>
              );
            })
          )}
        </div>
      )}

      {/* Dedicated Awaiting-Credit Section (Non-Overdue Fully-Spent Items in "全部" View) */}
      {statusFilter === 'all' && snapshot.awaitingCreditItems.length > 0 && (
        <section
          aria-label="已消费待到账"
          className="rounded-2xl border border-sky-200/80 bg-sky-50/35 dark:border-sky-900/60 dark:bg-sky-950/15"
        >
          <button
            type="button"
            onClick={() => setAwaitingExpanded((prev) => !prev)}
            aria-expanded={awaitingExpanded}
            className="touch-chrome flex w-full items-center justify-between px-4 py-3 text-left text-sm font-medium text-sky-900 transition-colors hover:text-sky-950 active:opacity-80 dark:text-sky-200 dark:hover:text-white"
          >
            <span className="inline-flex items-center gap-2">
              {awaitingExpanded ? (
                <ChevronDown className="h-4 w-4 text-sky-500" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-4 w-4 text-sky-500" aria-hidden="true" />
              )}
              <Hourglass className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>已消费 · 待到账</span>
            </span>
            <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-semibold text-sky-700 tabular-nums dark:bg-sky-950/80 dark:text-sky-300">
              {formatMoney(computePendingSubtotal(snapshot.awaitingCreditItems))} ·{' '}
              {snapshot.awaitingCreditItems.length} 项
            </span>
          </button>

          {awaitingExpanded && (
            <div className="space-y-2 border-t border-sky-200/60 p-3 dark:border-sky-900/50">
              {snapshot.awaitingCreditItems.map(renderItem)}
            </div>
          )}
        </section>
      )}

      {/* Collapsible Completed / Skipped Section */}
      {(statusFilter === 'all' || statusFilter === 'completed') && snapshot.totalResolvedCount > 0 && (
        <section
          aria-label="本周期已完成与已跳过"
          className="rounded-2xl border border-slate-200 bg-white/70 dark:border-slate-800 dark:bg-slate-900/50"
        >
          <button
            type="button"
            onClick={() => setResolvedExpanded((prev) => !prev)}
            aria-expanded={resolvedExpanded || statusFilter === 'completed'}
            className="touch-chrome flex w-full items-center justify-between px-4 py-3 text-left text-sm font-medium text-slate-700 transition-colors hover:text-slate-900 active:opacity-80 dark:text-slate-300 dark:hover:text-white"
          >
            <span className="inline-flex items-center gap-2">
              {resolvedExpanded || statusFilter === 'completed' ? (
                <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
              )}
              <span>本周期已完成 / 已跳过</span>
            </span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600 tabular-nums dark:bg-slate-800 dark:text-slate-300">
              {snapshot.totalResolvedCount} 项
            </span>
          </button>

          {(resolvedExpanded || statusFilter === 'completed') && (
            <div className="space-y-2 border-t border-slate-200/80 p-3 dark:border-slate-800">
              {snapshot.resolvedItems.map(renderItem)}
            </div>
          )}
        </section>
      )}

      {statusFilter === 'completed' && snapshot.totalResolvedCount === 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white px-6 py-10 text-center dark:border-slate-800 dark:bg-slate-900">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            本周期暂无已完成或已跳过的项目
          </p>
          {selectedCategory !== 'all' && (
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className="mt-3 inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              切回全部类型
            </button>
          )}
        </div>
      )}

      {/* Partial Redemption Modal */}
      <PartialRedeemModal
        item={partialTarget}
        onClose={() => setPartialTarget(null)}
        onConfirm={handleConfirmPartialRedeem}
      />

      {/* Annual Fee Renewal Review Modal */}
      <RenewalReviewModal
        evaluation={activeRenewalEvaluation}
        onClose={() => setRenewalModalCardId(null)}
        onSave={upsertRenewalReview}
        onDeleteReview={deleteRenewalReview}
      />

      {/* Mobile Filter & View Bottom Sheet */}
      <RadarFilterSheet
        isOpen={filterSheetOpen}
        onClose={() => setFilterSheetOpen(false)}
        cards={snapshot.activeCards}
        selectedCardId={effectiveCardId}
        onCardChange={setSelectedCardId}
        groupBy={groupBy}
        onGroupByChange={handleGroupByChange}
        valuationMode={valuationMode}
        onValuationModeChange={setValuationMode}
        hasCustomValuation={snapshot.hasCustomValuation}
        hideZeroValued={hideZeroValued}
        onToggleHideZeroValued={handleToggleHideZeroValued}
        zeroValuedCount={snapshot.zeroValuedActiveCount}
        onResetDefaults={handleResetFilterSheetDefaults}
      />

      {/* Global 4-Second Undo Toast */}
      <UndoToast toast={undoToast} onDismiss={dismissUndoToast} />
    </div>
  );
}
