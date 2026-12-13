import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  Radar,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  buildDashboardSnapshot,
  type BenefitRadarItem,
  type RadarItem,
  type RadarStatusFilter,
  type VoucherRadarItem,
} from '../engine/dashboardEngine';
import { useAppStore } from '../store/useAppStore';
import { formatMoney } from '../utils/formatters';
import { KpiBar } from './KpiBar';
import { PartialRedeemModal } from './PartialRedeemModal';
import { RadarFilterBar } from './RadarFilterBar';
import { RadarItemCard } from './RadarItemCard';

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

export function computeSectionSubtotal(items: readonly RadarItem[]): number {
  const total = items.reduce(
    (sum, item) => sum + (item.kind === 'benefit' ? item.remainingAmount : item.voucher.value),
    0,
  );
  return Math.round(total * 100) / 100;
}

export function isSectionCollapsed(
  key: UrgencySectionKey,
  collapsedSections: readonly UrgencySectionKey[],
  effectiveCardId: string,
): boolean {
  if (effectiveCardId !== 'all') {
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
    isDemoDataLoaded,
    redeemBenefitFull,
    redeemBenefitPartial,
    skipBenefit,
    restoreBenefit,
    markVoucherUsed,
    restoreVoucher,
    loadDemoData,
    clearAllData,
  } = useAppStore();

  const [selectedCardId, setSelectedCardId] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<RadarStatusFilter>('all');
  const [resolvedExpanded, setResolvedExpanded] = useState<boolean>(false);
  const [partialTarget, setPartialTarget] = useState<BenefitRadarItem | null>(null);
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const [collapsedSections, setCollapsedSections] = useState<UrgencySectionKey[]>(() =>
    readCollapsedSections(),
  );

  const snapshot = useMemo(
    () =>
      buildDashboardSnapshot(data, new Date(), {
        cardId: selectedCardId,
        status: statusFilter,
      }),
    [data, selectedCardId, statusFilter],
  );

  // Reset card filter if selected card was removed/cleared.
  const effectiveCardId =
    selectedCardId === 'all' || snapshot.activeCards.some((c) => c.id === selectedCardId)
      ? selectedCardId
      : 'all';

  const isPortfolioEmpty =
    snapshot.activeCards.length === 0 &&
    data.benefits.length === 0 &&
    data.vouchers.length === 0;

  const handleToggleSection = (key: UrgencySectionKey) => {
    if (effectiveCardId !== 'all') {
      return;
    }
    setCollapsedSections((prev) => {
      const next = prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key];
      writeCollapsedSections(next);
      return next;
    });
  };

  const handleToggleItemExpand = (itemId: string) => {
    setExpandedItemId((prev) => (prev === itemId ? null : itemId));
  };

  const handleRedeemFull = (item: BenefitRadarItem) => {
    redeemBenefitFull(item.benefit.id, item.cycle.cycleKey, item.benefit.amount);
  };

  const handleSkipBenefit = (item: BenefitRadarItem) => {
    skipBenefit(item.benefit.id, item.cycle.cycleKey);
  };

  const handleRestoreBenefit = (item: BenefitRadarItem) => {
    restoreBenefit(item.benefit.id, item.cycle.cycleKey);
  };

  const handleMarkVoucherUsed = (item: VoucherRadarItem) => {
    markVoucherUsed(item.voucher.id);
  };

  const handleRestoreVoucher = (item: VoucherRadarItem) => {
    restoreVoucher(item.voucher.id);
  };

  const renderItem = (item: RadarItem) => (
    <RadarItemCard
      key={item.id}
      item={item}
      expanded={expandedItemId === item.id}
      onToggleExpand={() => handleToggleItemExpand(item.id)}
      onRedeemFull={handleRedeemFull}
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
        <KpiBar kpi={snapshot.kpi} currentYear={snapshot.currentYear} />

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
    <div className="space-y-3">
      {/* Demo Data Banner (Temporary helper for quick preview) */}
      {isDemoDataLoaded && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <Database className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            当前为演示体验数据（全部为虚构占位数据，仅保存在本地浏览器）。
          </span>
          <button
            type="button"
            onClick={() => {
              setSelectedCardId('all');
              setStatusFilter('all');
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
      <KpiBar kpi={snapshot.kpi} currentYear={snapshot.currentYear} />

      {/* Lightweight Filter Bar */}
      <RadarFilterBar
        cards={snapshot.activeCards}
        selectedCardId={effectiveCardId}
        onCardChange={setSelectedCardId}
        statusFilter={statusFilter}
        onStatusChange={setStatusFilter}
      />

      {/* Active Urgency Groups */}
      {statusFilter !== 'completed' && (
        <div className="space-y-3.5">
          {snapshot.totalActiveCount === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white px-6 py-10 text-center dark:border-slate-800 dark:bg-slate-900">
              <CheckCircle2
                className="mx-auto h-8 w-8 text-emerald-500"
                aria-hidden="true"
              />
              <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
                当前筛选下没有待核销项目
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                本周期所有相关福利均已处理完毕，干得漂亮。
              </p>
            </div>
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
              );
              const subtotal = computeSectionSubtotal(items);
              const isCardFiltered = effectiveCardId !== 'all';

              return (
                <section key={section.key} aria-label={section.title} className="space-y-2">
                  <button
                    type="button"
                    onClick={() => handleToggleSection(section.key)}
                    aria-expanded={!collapsed}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-1 py-1 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 dark:focus-visible:ring-slate-600 ${
                      isCardFiltered
                        ? 'cursor-default'
                        : 'hover:bg-slate-100/80 dark:hover:bg-slate-800/60'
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

      {/* Collapsible Completed / Skipped Section */}
      {statusFilter !== 'available' && snapshot.totalResolvedCount > 0 && (
        <section
          aria-label="本周期已完成与已跳过"
          className="rounded-2xl border border-slate-200 bg-white/70 dark:border-slate-800 dark:bg-slate-900/50"
        >
          <button
            type="button"
            onClick={() => setResolvedExpanded((prev) => !prev)}
            aria-expanded={resolvedExpanded || statusFilter === 'completed'}
            className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-medium text-slate-700 transition-colors hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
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
        </div>
      )}

      {/* Partial Redemption Modal */}
      <PartialRedeemModal
        item={partialTarget}
        onClose={() => setPartialTarget(null)}
        onConfirm={redeemBenefitPartial}
      />
    </div>
  );
}
