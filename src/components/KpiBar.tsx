import { useState } from 'react';
import { ChevronDown, ChevronUp, TrendingDown, TrendingUp } from 'lucide-react';
import type { DashboardKpiSummary, ValuationMode } from '../engine/dashboardEngine';
import { formatMoney } from '../utils/formatters';

const KPI_COLLAPSED_STORAGE_KEY = 'cardperk:kpi-collapsed';

function readInitialCollapsed(): boolean {
  try {
    return window.localStorage.getItem(KPI_COLLAPSED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function writeCollapsed(collapsed: boolean): void {
  try {
    window.localStorage.setItem(KPI_COLLAPSED_STORAGE_KEY, String(collapsed));
  } catch {
    // Ignore storage errors (e.g. private mode or quota exceeded).
  }
}

export interface KpiBarProps {
  kpi: DashboardKpiSummary;
  currentYear: number;
  valuationMode?: ValuationMode;
  onValuationModeChange?: (mode: ValuationMode) => void;
  hasCustomValuation?: boolean;
  onOpenFilterSheet?: () => void;
}

export function KpiBar({
  kpi,
  currentYear,
  valuationMode = 'face',
  onValuationModeChange,
  hasCustomValuation = false,
  onOpenFilterSheet,
}: KpiBarProps) {
  const [collapsed, setCollapsed] = useState<boolean>(readInitialCollapsed);

  const isNetPositive = kpi.netValue >= 0;
  const clampedRecoveryBar = Math.min(100, Math.max(0, kpi.recoveryRate));
  const recoveryText = kpi.totalAnnualFee > 0 ? `${kpi.recoveryRate.toFixed(1)}%` : '—';

  const handleToggleCollapse = () => {
    setCollapsed((prev) => {
      const next = !prev;
      writeCollapsed(next);
      return next;
    });
  };

  const handleMobileValuationBadgeClick = () => {
    if (onOpenFilterSheet) {
      onOpenFilterSheet();
    } else if (onValuationModeChange) {
      onValuationModeChange(valuationMode === 'face' ? 'personal' : 'face');
    }
  };

  return (
    <section
      aria-label="年度财务总览"
      className="rounded-xl border border-slate-200 bg-white shadow-xs transition-colors dark:border-slate-800 dark:bg-slate-900"
    >
      {/* Collapsed Compact Summary Row */}
      <div
        aria-hidden={!collapsed}
        className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${
          collapsed ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
        }`}
      >
        <div className="overflow-hidden">
          <div
            className={`flex min-h-9 items-center justify-between gap-2 px-3 py-1.5 ${
              collapsed ? 'visible' : 'pointer-events-none invisible'
            }`}
          >
            <div className="flex min-w-0 items-center gap-1.5 truncate text-xs">
              <span className="shrink-0 text-slate-500 dark:text-slate-400">待用</span>
              <span className="shrink-0 font-bold text-slate-900 tabular-nums dark:text-white">
                {formatMoney(kpi.currentCycleRemainingTotal)}
              </span>
              <span className="shrink-0 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                ({kpi.activeItemCount}项)
              </span>
              {kpi.urgentItemCount > 0 && (
                <span className="shrink-0 text-[11px] font-semibold text-rose-600 tabular-nums dark:text-rose-400">
                  · {kpi.urgentItemCount}紧急
                </span>
              )}
              {kpi.annualPendingTotal > 0 && (
                <span
                  className={`hidden shrink-0 text-[11px] font-medium tabular-nums sm:inline ${
                    kpi.overduePendingCount > 0
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-sky-600 dark:text-sky-400'
                  }`}
                >
                  · 待到账 {formatMoney(kpi.annualPendingTotal)}
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {valuationMode === 'personal' && (
                <button
                  type="button"
                  onClick={handleMobileValuationBadgeClick}
                  title="切换或调整估值口径"
                  className="rounded-md border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 transition-colors dark:border-indigo-800/70 dark:bg-indigo-950/60 dark:text-indigo-300 sm:hidden"
                >
                  个人估值
                </button>
              )}
              {onValuationModeChange && (
                <button
                  type="button"
                  onClick={() =>
                    onValuationModeChange(valuationMode === 'face' ? 'personal' : 'face')
                  }
                  title="切换面值 / 个人估值口径"
                  className={`hidden rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition-colors sm:inline-flex ${
                    valuationMode === 'personal'
                      ? 'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800/70 dark:bg-indigo-950/60 dark:text-indigo-300'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {valuationMode === 'personal' ? '估值' : '面值'}
                </button>
              )}
              <span className="text-[11px] font-medium text-slate-600 tabular-nums dark:text-slate-300">
                回本 {recoveryText}
              </span>
              <button
                type="button"
                onClick={handleToggleCollapse}
                aria-expanded={false}
                aria-label="展开财务总览"
                title="展开财务总览"
                className="-my-1.5 -mr-2 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-all hover:bg-slate-100 hover:text-slate-700 active:scale-95 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Expanded KPI Panel */}
      <div
        aria-hidden={collapsed}
        className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${
          !collapsed ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
        }`}
      >
        <div className="overflow-hidden">
          <div
            className={`px-3 py-2 sm:px-4 sm:py-2.5 ${
              !collapsed ? 'visible' : 'pointer-events-none invisible'
            }`}
          >
            {/* Desktop Valuation Switch + Collapse Row (hidden on mobile to save vertical height) */}
            <div className="mb-1.5 hidden items-center justify-between gap-2 sm:flex">
              <div className="flex min-w-0 items-center gap-1.5">
                {onValuationModeChange && (
                  <div
                    role="group"
                    aria-label="统计口径"
                    className="inline-flex shrink-0 rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-950/70"
                  >
                    <button
                      type="button"
                      onClick={() => onValuationModeChange('face')}
                      aria-pressed={valuationMode === 'face'}
                      className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                        valuationMode === 'face'
                          ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                          : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      面值
                    </button>
                    <button
                      type="button"
                      onClick={() => onValuationModeChange('personal')}
                      aria-pressed={valuationMode === 'personal'}
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                        valuationMode === 'personal'
                          ? 'bg-indigo-600 text-white shadow-2xs dark:bg-indigo-500 dark:text-white'
                          : hasCustomValuation
                            ? 'text-indigo-700 hover:text-indigo-900 dark:text-indigo-300 dark:hover:text-indigo-200'
                            : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      <span>个人估值</span>
                      {hasCustomValuation && valuationMode !== 'personal' && (
                        <span
                          aria-hidden="true"
                          className="h-1.5 w-1.5 rounded-full bg-indigo-500 dark:bg-indigo-400"
                        />
                      )}
                    </button>
                  </div>
                )}
                {valuationMode === 'personal' && (
                  <span className="truncate text-[10px] font-medium text-indigo-600 dark:text-indigo-400">
                    {hasCustomValuation ? '按个人心理价值折算' : '尚未自定义，当前等同面值'}
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={handleToggleCollapse}
                aria-expanded={true}
                aria-label="折叠财务总览"
                title="折叠财务总览"
                className="-my-1.5 -mr-2 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-all hover:bg-slate-100 hover:text-slate-700 active:scale-95 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Top 3-Column Metrics (+ Inline Mobile Collapse Button) */}
            <div className="flex items-start gap-1">
              <div className="grid min-w-0 flex-1 grid-cols-3 gap-2 sm:gap-4">
                {/* Column 1: Current Cycle Remaining (Primary Highlight) */}
                <div className="min-w-0">
                  <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    本周期剩余待用
                  </p>
                  <p className="mt-0.5 truncate text-base font-bold tracking-tight text-slate-900 tabular-nums dark:text-white sm:text-xl">
                    {formatMoney(kpi.currentCycleRemainingTotal)}
                  </p>
                  <p className="truncate text-[10px] text-slate-500 tabular-nums dark:text-slate-400 sm:mt-0.5 sm:text-[11px]">
                    共 {kpi.activeItemCount} 项
                    {kpi.urgentItemCount > 0 && (
                      <span className="font-semibold text-rose-600 dark:text-rose-400">
                        {' '}
                        · {kpi.urgentItemCount} 紧急
                      </span>
                    )}
                  </p>
                </div>

                {/* Column 2: Annual Redeemed */}
                <div className="min-w-0">
                  <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {currentYear} 已撸回
                  </p>
                  <p className="mt-0.5 truncate text-base font-semibold tracking-tight text-slate-800 tabular-nums dark:text-slate-100 sm:text-xl">
                    {formatMoney(kpi.annualRedeemedTotal)}
                  </p>
                  {kpi.annualPendingTotal > 0 && (
                    <p
                      className={`truncate text-[10px] font-medium tabular-nums sm:mt-0.5 sm:text-[11px] ${
                        kpi.overduePendingCount > 0
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-sky-600 dark:text-sky-400'
                      }`}
                    >
                      含 {formatMoney(kpi.annualPendingTotal)} 待到账
                    </p>
                  )}
                </div>

                {/* Column 3: Total Annual Fee */}
                <div className="min-w-0">
                  <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    持卡总年费
                  </p>
                  <p className="mt-0.5 truncate text-base font-semibold tracking-tight text-slate-700 tabular-nums dark:text-slate-200 sm:text-xl">
                    {formatMoney(kpi.totalAnnualFee)}
                  </p>
                </div>
              </div>

              {/* Mobile inline collapse button */}
              <button
                type="button"
                onClick={handleToggleCollapse}
                aria-expanded={true}
                aria-label="折叠财务总览"
                title="折叠财务总览"
                className="-mr-1.5 -mt-1.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-all hover:bg-slate-100 hover:text-slate-700 active:scale-95 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200 sm:hidden"
              >
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Bottom Compact Recovery Progress Bar */}
            <div className="mt-1.5 border-t border-slate-100 pt-1.5 dark:border-slate-800/80 sm:mt-2 sm:pt-2">
              <div className="mb-1 flex items-center justify-between gap-1.5 text-[11px]">
                <span className="inline-flex min-w-0 items-center gap-1 truncate font-medium text-slate-600 dark:text-slate-300">
                  {isNetPositive ? (
                    <TrendingUp className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <TrendingDown className="h-3 w-3 shrink-0 text-slate-500 dark:text-slate-400" />
                  )}
                  年度净收益{' '}
                  <span
                    className={`font-semibold tabular-nums ${
                      isNetPositive
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {kpi.netValue > 0 ? `+${formatMoney(kpi.netValue)}` : formatMoney(kpi.netValue)}
                  </span>
                </span>

                <div className="flex shrink-0 items-center gap-1.5">
                  {valuationMode === 'personal' && (
                    <button
                      type="button"
                      onClick={handleMobileValuationBadgeClick}
                      className="rounded-md border border-indigo-200/80 bg-indigo-50/80 px-1.5 py-0 text-[10px] font-semibold leading-4 text-indigo-700 transition-colors active:scale-95 dark:border-indigo-800/70 dark:bg-indigo-950/60 dark:text-indigo-300 sm:hidden"
                    >
                      个人估值
                    </button>
                  )}
                  <span className="shrink-0 font-semibold text-slate-700 tabular-nums dark:text-slate-200">
                    回本率 {recoveryText}
                  </span>
                </div>
              </div>

              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    kpi.recoveryRate >= 100
                      ? 'bg-emerald-600 dark:bg-emerald-500'
                      : 'bg-slate-800 dark:bg-slate-300'
                  }`}
                  style={{ width: `${clampedRecoveryBar}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
