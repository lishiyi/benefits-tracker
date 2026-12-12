import {
  Check,
  Clock,
  FastForward,
  RotateCcw,
  SlidersHorizontal,
  Ticket,
} from 'lucide-react';
import type {
  BenefitRadarItem,
  RadarItem,
  VoucherRadarItem,
} from '../engine/dashboardEngine';
import type { UrgencyLevel } from '../types/models';
import {
  formatCountdownLabel,
  formatFrequencyLabel,
  formatMoney,
  formatShortDate,
  formatVoucherTypeLabel,
} from '../utils/formatters';

interface RadarItemCardProps {
  item: RadarItem;
  onRedeemFull: (item: BenefitRadarItem) => void;
  onOpenPartial: (item: BenefitRadarItem) => void;
  onSkipBenefit: (item: BenefitRadarItem) => void;
  onRestoreBenefit: (item: BenefitRadarItem) => void;
  onMarkVoucherUsed: (item: VoucherRadarItem) => void;
  onRestoreVoucher: (item: VoucherRadarItem) => void;
}

function getUrgencyBadgeClass(urgency: UrgencyLevel): string {
  switch (urgency) {
    case 'urgent':
      return 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-300';
    case 'warning':
      return 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300';
    case 'normal':
      return 'border-emerald-200/80 bg-emerald-50/70 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300';
  }
}

export function RadarItemCard({
  item,
  onRedeemFull,
  onOpenPartial,
  onSkipBenefit,
  onRestoreBenefit,
  onMarkVoucherUsed,
  onRestoreVoucher,
}: RadarItemCardProps) {
  if (item.kind === 'voucher') {
    const isUsed = item.status === 'used';
    return (
      <article
        className={`relative overflow-hidden rounded-xl border bg-white p-4 transition-colors dark:bg-slate-900 ${
          isUsed
            ? 'border-slate-200/80 bg-slate-50/70 opacity-80 dark:border-slate-800/80 dark:bg-slate-900/60'
            : 'border-slate-200 shadow-2xs hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700'
        }`}
      >
        <div
          aria-hidden="true"
          className="absolute inset-y-0 left-0 w-1"
          style={{ backgroundColor: item.card?.color ?? '#6366f1' }}
        />

        <div className="flex flex-col gap-3 pl-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-1.5 py-0.5 text-[11px] font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                <Ticket className="h-3 w-3" aria-hidden="true" />
                {formatVoucherTypeLabel(item.voucher.type)}
              </span>

              {item.card && (
                <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: item.card.color }}
                  />
                  <span className="truncate">{item.card.name}</span>
                </span>
              )}

              {!isUsed ? (
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${getUrgencyBadgeClass(item.urgency)}`}
                >
                  <Clock className="h-3 w-3" aria-hidden="true" />
                  {formatCountdownLabel(item.daysRemaining)}
                </span>
              ) : (
                <span className="inline-flex items-center rounded-full bg-slate-200/80 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  已核销
                </span>
              )}
            </div>

            <div className="flex items-baseline justify-between gap-2 sm:justify-start">
              <h3
                className={`truncate text-sm font-semibold sm:text-base ${
                  isUsed
                    ? 'text-slate-500 line-through dark:text-slate-400'
                    : 'text-slate-900 dark:text-white'
                }`}
              >
                {item.voucher.title}
              </h3>
              <span className="shrink-0 text-sm font-bold text-slate-900 tabular-nums dark:text-white sm:hidden">
                {formatMoney(item.voucher.value, item.voucher.currency)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
              <span>有效期至 {item.voucher.expirationDate}</span>
              {item.voucher.code && (
                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {item.voucher.code}
                </span>
              )}
              {item.voucher.note && <span className="truncate">{item.voucher.note}</span>}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 sm:flex-col sm:items-end sm:justify-center">
            <span className="hidden text-base font-bold text-slate-900 tabular-nums dark:text-white sm:block">
              {formatMoney(item.voucher.value, item.voucher.currency)}
            </span>

            {!isUsed ? (
              <button
                type="button"
                onClick={() => onMarkVoucherUsed(item)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                标记已用
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onRestoreVoucher(item)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                撤销恢复
              </button>
            )}
          </div>
        </div>
      </article>
    );
  }

  // Benefit item
  const isResolved = item.status === 'completed' || item.status === 'skipped';
  const isSkipped = item.status === 'skipped';

  return (
    <article
      className={`relative overflow-hidden rounded-xl border bg-white p-4 transition-colors dark:bg-slate-900 ${
        isResolved
          ? 'border-slate-200/80 bg-slate-50/70 opacity-85 dark:border-slate-800/80 dark:bg-slate-900/60'
          : 'border-slate-200 shadow-2xs hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700'
      }`}
    >
      {/* Left Card Color Accent */}
      <div
        aria-hidden="true"
        className="absolute inset-y-0 left-0 w-1"
        style={{ backgroundColor: item.card.color }}
      />

      <div className="space-y-3 pl-2">
        {/* Top Row: Meta & Urgency + Amount */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: item.card.color }}
                />
                <span className="truncate">{item.card.name}</span>
                {item.card.nickname && (
                  <span className="text-slate-400 dark:text-slate-500">· {item.card.nickname}</span>
                )}
              </span>

              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {formatFrequencyLabel(item.benefit.frequency)}
              </span>

              {!isResolved ? (
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${getUrgencyBadgeClass(item.urgency)}`}
                >
                  <Clock className="h-3 w-3" aria-hidden="true" />
                  {formatCountdownLabel(item.daysRemaining)}
                </span>
              ) : isSkipped ? (
                <span className="inline-flex items-center rounded-full bg-slate-200/80 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  本周期已跳过
                </span>
              ) : (
                <span className="inline-flex items-center rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
                  已用完
                </span>
              )}
            </div>

            <h3
              className={`text-sm font-semibold sm:text-base ${
                isSkipped
                  ? 'text-slate-500 line-through dark:text-slate-400'
                  : 'text-slate-900 dark:text-white'
              }`}
            >
              {item.benefit.title}
            </h3>

            <p className="text-xs text-slate-500 dark:text-slate-400">
              周期 {formatShortDate(item.cycle.startDate)} – {formatShortDate(item.cycle.endDate)}
              {item.record?.note ? ` · ${item.record.note}` : item.benefit.notes ? ` · ${item.benefit.notes}` : ''}
            </p>
          </div>

          <div className="shrink-0 text-right">
            <p className="text-base font-bold text-slate-900 tabular-nums dark:text-white">
              {isResolved
                ? formatMoney(item.usedAmount, item.benefit.currency)
                : formatMoney(item.remainingAmount, item.benefit.currency)}
            </p>
            <p className="text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              {isResolved
                ? `总额 ${formatMoney(item.benefit.amount, item.benefit.currency)}`
                : `待用 / 共 ${formatMoney(item.benefit.amount, item.benefit.currency)}`}
            </p>
          </div>
        </div>

        {/* Progress Bar (shown when partially used or completed) */}
        {(item.usedAmount > 0 || item.status === 'partial') && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              <span>
                已核销 {formatMoney(item.usedAmount, item.benefit.currency)} /{' '}
                {formatMoney(item.benefit.amount, item.benefit.currency)}
              </span>
              <span>{item.progressPercent}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className={`h-full rounded-full transition-all duration-200 ${
                  item.status === 'completed'
                    ? 'bg-emerald-500'
                    : item.urgency === 'urgent'
                      ? 'bg-rose-500'
                      : 'bg-slate-700 dark:bg-slate-300'
                }`}
                style={{ width: `${item.progressPercent}%` }}
              />
            </div>
          </div>
        )}

        {/* Action Row */}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-0.5">
          {!isResolved ? (
            <>
              <button
                type="button"
                onClick={() => onSkipBenefit(item)}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <FastForward className="h-3.5 w-3.5" aria-hidden="true" />
                本周期跳过
              </button>
              <button
                type="button"
                onClick={() => onOpenPartial(item)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                部分核销
              </button>
              <button
                type="button"
                onClick={() => onRedeemFull(item)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                全额核销
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => onRestoreBenefit(item)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              撤销恢复
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
