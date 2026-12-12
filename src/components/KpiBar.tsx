import { ArrowUpRight, Filter, TrendingDown, TrendingUp } from 'lucide-react';
import type { DashboardKpiSummary } from '../engine/dashboardEngine';
import { formatMoney } from '../utils/formatters';

interface KpiBarProps {
  kpi: DashboardKpiSummary;
  currentYear: number;
  onlyAvailableActive: boolean;
  onToggleOnlyAvailable: () => void;
}

export function KpiBar({
  kpi,
  currentYear,
  onlyAvailableActive,
  onToggleOnlyAvailable,
}: KpiBarProps) {
  const isNetPositive = kpi.netValue >= 0;
  const clampedRecoveryBar = Math.min(100, Math.max(0, kpi.recoveryRate));

  return (
    <section aria-label="年度财务总览" className="grid grid-cols-1 gap-3 sm:grid-cols-12">
      {/* Primary Financial Overview Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 sm:col-span-8 sm:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {currentYear} 年已撸回总额
            </p>
            <p className="mt-1 text-2xl font-bold tracking-tight text-slate-900 tabular-nums dark:text-white sm:text-3xl">
              {formatMoney(kpi.annualRedeemedTotal)}
            </p>
          </div>

          <div className="text-right">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">当前持卡总年费</p>
            <p className="mt-1 text-lg font-semibold text-slate-700 tabular-nums dark:text-slate-200">
              {formatMoney(kpi.totalAnnualFee)}
            </p>
          </div>
        </div>

        {/* Recovery Progress Bar */}
        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1 font-medium text-slate-600 dark:text-slate-300">
              {isNetPositive ? (
                <TrendingUp className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <TrendingDown className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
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

            <span className="font-semibold text-slate-700 tabular-nums dark:text-slate-200">
              回本率 {kpi.totalAnnualFee > 0 ? `${kpi.recoveryRate.toFixed(1)}%` : '—'}
            </span>
          </div>

          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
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

      {/* Clickable Remaining Available KPI Card */}
      <button
        type="button"
        onClick={onToggleOnlyAvailable}
        aria-pressed={onlyAvailableActive}
        className={`group flex flex-col justify-between rounded-2xl border p-4 text-left shadow-xs transition-colors sm:col-span-4 sm:p-5 ${
          onlyAvailableActive
            ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
            : 'border-slate-200 bg-white text-slate-900 hover:border-slate-300 hover:bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900 dark:text-white dark:hover:border-slate-700'
        }`}
      >
        <div className="flex w-full items-start justify-between gap-2">
          <span
            className={`text-xs font-medium ${
              onlyAvailableActive
                ? 'text-slate-300 dark:text-slate-600'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            当前周期剩余待用
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
              onlyAvailableActive
                ? 'bg-white/15 text-white dark:bg-slate-900/15 dark:text-slate-900'
                : 'bg-slate-100 text-slate-600 group-hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            <Filter className="h-3 w-3" aria-hidden="true" />
            {onlyAvailableActive ? '仅看未用完' : '点击筛选'}
          </span>
        </div>

        <div className="mt-3">
          <p className="text-2xl font-bold tracking-tight tabular-nums sm:text-3xl">
            {formatMoney(kpi.currentCycleRemainingTotal)}
          </p>
          <p
            className={`mt-1 inline-flex items-center gap-1 text-xs ${
              onlyAvailableActive
                ? 'text-slate-300 dark:text-slate-600'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <span>共 {kpi.activeItemCount} 项待核销</span>
            {kpi.urgentItemCount > 0 && (
              <span
                className={`font-semibold ${
                  onlyAvailableActive
                    ? 'text-rose-300 dark:text-rose-600'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                · {kpi.urgentItemCount} 项紧急
              </span>
            )}
            <ArrowUpRight className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
          </p>
        </div>
      </button>
    </section>
  );
}
