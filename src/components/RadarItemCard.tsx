import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FastForward,
  Hourglass,
  RotateCcw,
  SlidersHorizontal,
  Ticket,
  Undo2,
} from 'lucide-react';
import {
  hasCustomPersonalValue,
  type BenefitRadarItem,
  type RadarItem,
  type ValuationMode,
  type VoucherRadarItem,
} from '../engine/dashboardEngine';
import type { UrgencyLevel } from '../types/models';
import {
  getBenefitCategoryMeta,
  getVoucherCategoryKey,
} from '../utils/benefitCategories';
import {
  formatCountdownLabel,
  formatFrequencyLabel,
  formatMoney,
  formatShortDate,
  formatVoucherTypeLabel,
} from '../utils/formatters';

export interface RadarItemCardProps {
  item: RadarItem;
  valuationMode?: ValuationMode;
  expanded: boolean;
  onToggleExpand: () => void;
  onRedeemFull: (item: BenefitRadarItem) => void;
  onMarkPending: (item: BenefitRadarItem) => void;
  onConfirmPending: (item: BenefitRadarItem) => void;
  onRevertPending: (item: BenefitRadarItem) => void;
  onOpenPartial: (item: BenefitRadarItem) => void;
  onSkipBenefit: (item: BenefitRadarItem) => void;
  onRestoreBenefit: (item: BenefitRadarItem) => void;
  onMarkVoucherUsed: (item: VoucherRadarItem) => void;
  onRestoreVoucher: (item: VoucherRadarItem) => void;
}

function getUrgencyBadgeClass(urgency: UrgencyLevel): string {
  switch (urgency) {
    case 'urgent':
      return 'border-rose-200 bg-rose-50 font-semibold text-rose-700 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-300';
    case 'warning':
      return 'border-amber-200/80 bg-amber-50/60 font-medium text-amber-700 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300';
    case 'normal':
      return 'border-slate-200/70 bg-transparent font-normal text-slate-500 dark:border-slate-700/70 dark:text-slate-400';
  }
}

export function RadarItemCard({
  item,
  valuationMode = 'face',
  expanded,
  onToggleExpand,
  onRedeemFull,
  onMarkPending,
  onConfirmPending,
  onRevertPending,
  onOpenPartial,
  onSkipBenefit,
  onRestoreBenefit,
  onMarkVoucherUsed,
  onRestoreVoucher,
}: RadarItemCardProps) {
  if (item.kind === 'voucher') {
    const isUsed = item.status === 'used';
    const categoryMeta = getBenefitCategoryMeta(getVoucherCategoryKey(item.voucher.type));
    const CategoryIcon = categoryMeta.icon;
    const isCustomPersonal =
      valuationMode === 'personal' &&
      hasCustomPersonalValue(item.voucher.value, item.voucher.personalValue);
    const isZeroPersonal = valuationMode === 'personal' && item.effectiveValue === 0;

    return (
      <article
        className={`relative overflow-hidden rounded-xl border bg-white transition-colors dark:bg-slate-900 ${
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

        {/* Collapsed Header: Sibling Expand Trigger + Independent Quick Action */}
        <div className="flex items-stretch">
          <button
            type="button"
            onClick={onToggleExpand}
            aria-expanded={expanded}
            className={`touch-chrome block min-w-0 flex-1 py-2.5 pl-3 text-left transition-colors hover:bg-slate-50/70 active:bg-slate-100/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-400 dark:hover:bg-slate-800/40 dark:active:bg-slate-800/70 dark:focus-visible:ring-slate-600 ${
              !isUsed ? 'pr-2' : 'pr-3'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                title={categoryMeta.label}
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${categoryMeta.iconContainerClass}`}
              >
                <CategoryIcon className="h-3.5 w-3.5" />
              </span>

              <div className="min-w-0 flex-1 space-y-1">
                {/* Row 1: Meta + Value + Chevron */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                    <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                      <Ticket className="h-3 w-3 shrink-0" aria-hidden="true" />
                      {formatVoucherTypeLabel(item.voucher.type)}
                    </span>

                    {item.card && (
                      <span className="inline-flex min-w-0 items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                        <span
                          aria-hidden="true"
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: item.card.color }}
                        />
                        <span className="truncate">{item.card.name}</span>
                      </span>
                    )}

                    {!isUsed ? (
                      <span
                        className={`inline-flex shrink-0 items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[11px] tabular-nums ${getUrgencyBadgeClass(item.urgency)}`}
                      >
                        <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                        {formatCountdownLabel(item.daysRemaining)}
                      </span>
                    ) : (
                      <span className="inline-flex shrink-0 items-center rounded-full bg-slate-200/80 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        已核销
                      </span>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {isZeroPersonal && (
                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                        估值 $0
                      </span>
                    )}
                    <span
                      className={`text-sm font-bold tabular-nums sm:text-base ${
                        isZeroPersonal
                          ? 'text-slate-400 dark:text-slate-500'
                          : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {formatMoney(item.effectiveValue, item.voucher.currency)}
                    </span>
                    {expanded ? (
                      <ChevronUp
                        className="h-4 w-4 text-slate-400 dark:text-slate-500"
                        aria-hidden="true"
                      />
                    ) : (
                      <ChevronDown
                        className="h-4 w-4 text-slate-400 dark:text-slate-500"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                </div>

                {/* Row 2: Title + Expiration */}
                <div className="space-y-0.5">
                  <h3
                    className={`line-clamp-1 text-sm font-semibold leading-snug ${
                      isUsed
                        ? 'text-slate-500 line-through dark:text-slate-400'
                        : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {item.voucher.title}
                  </h3>

                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <p className="min-w-0 flex-1 line-clamp-1 tabular-nums">
                      至 {item.voucher.expirationDate}
                      {item.voucher.note ? ` · ${item.voucher.note}` : ''}
                    </p>
                    {isCustomPersonal && (
                      <span className="shrink-0 text-[11px] text-slate-400 tabular-nums dark:text-slate-500">
                        面值 {formatMoney(item.voucher.value, item.voucher.currency)}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </button>

          {!isUsed && (
            <div className="touch-chrome flex shrink-0 items-center pl-0.5 pr-2.5">
              <button
                type="button"
                onClick={() => onMarkVoucherUsed(item)}
                aria-label={`标记卡券已用：${item.voucher.title}`}
                title="标记卡券已用"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 transition-all hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:border-emerald-700 dark:hover:bg-emerald-950/60 dark:hover:text-emerald-300"
              >
                <Check className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        {/* Smooth Accordion Expanded Panel */}
        <div
          aria-hidden={!expanded}
          className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${
            expanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
          }`}
        >
          <div className="overflow-hidden">
            <div
              className={`space-y-2.5 border-t border-slate-100 bg-slate-50/50 py-2.5 pl-3.5 pr-3 dark:border-slate-800/80 dark:bg-slate-950/30 ${
                expanded ? 'visible' : 'pointer-events-none invisible'
              }`}
            >
              <div className="space-y-1.5 text-xs">
                <p className="font-medium leading-relaxed text-slate-900 dark:text-slate-100">
                  {item.voucher.title}
                </p>

                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-slate-500 dark:text-slate-400">
                  <span
                    className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium ${categoryMeta.badgeClass}`}
                  >
                    <CategoryIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                    {categoryMeta.label}
                  </span>
                  <span className="tabular-nums">有效期至 {item.voucher.expirationDate}</span>
                  {isCustomPersonal && (
                    <span className="tabular-nums text-indigo-600 dark:text-indigo-400">
                      个人估值 {formatMoney(item.effectiveValue, item.voucher.currency)} · 面值{' '}
                      {formatMoney(item.voucher.value, item.voucher.currency)}
                    </span>
                  )}
                  {item.card && (
                    <span>
                      {item.card.name}
                      {item.card.nickname ? ` · ${item.card.nickname}` : ''}
                    </span>
                  )}
                </div>

                {item.voucher.code && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-slate-500 dark:text-slate-400">券码</span>
                    <span className="break-all rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      {item.voucher.code}
                    </span>
                  </div>
                )}

                {item.voucher.note && (
                  <p className="whitespace-pre-line leading-relaxed text-slate-600 dark:text-slate-300">
                    {item.voucher.note}
                  </p>
                )}
              </div>

              <div className="touch-chrome flex flex-wrap items-center justify-end gap-2 pt-0.5">
                {!isUsed ? (
                  <button
                    type="button"
                    onClick={() => onMarkVoucherUsed(item)}
                    className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white transition-all hover:bg-slate-800 active:scale-[0.98] dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200 sm:min-h-0 sm:py-1.5"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    标记已用
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onRestoreVoucher(item)}
                    className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 transition-all hover:bg-slate-100 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:min-h-0 sm:py-1.5"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    撤销恢复
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </article>
    );
  }

  // Benefit item
  const isResolved = item.status === 'completed' || item.status === 'skipped';
  const isSkipped = item.status === 'skipped';
  const isAwaitingOnly = item.status === 'awaiting-credit';
  const hasPending = !isResolved && item.pendingAmount > 0;
  const showQuickConfirmPending = !isResolved && item.pendingAmount > 0 && item.remainingAmount === 0;
  const showQuickRedeemFull = !isResolved && item.remainingAmount > 0;
  const hasQuickAction = showQuickConfirmPending || showQuickRedeemFull;
  const displayBenefitNote = item.benefit.notes || item.benefit.presetNotes;
  const summaryNote = item.record?.note || displayBenefitNote;
  const categoryMeta = getBenefitCategoryMeta(item.benefit.category);
  const CategoryIcon = categoryMeta.icon;
  const isCustomPersonal =
    valuationMode === 'personal' &&
    hasCustomPersonalValue(item.benefit.amount, item.benefit.personalValue);
  const isZeroPersonal = valuationMode === 'personal' && item.effectiveTotalAmount === 0;
  const pendingWaitLabel =
    item.pendingDays === 0 ? '待到账 · 今天' : `待到账 · 第 ${item.pendingDays} 天`;

  return (
    <article
      className={`relative overflow-hidden rounded-xl border bg-white transition-colors dark:bg-slate-900 ${
        isResolved
          ? 'border-slate-200/80 bg-slate-50/70 opacity-85 dark:border-slate-800/80 dark:bg-slate-900/60'
          : item.isPendingOverdue
            ? 'border-amber-300/90 shadow-2xs hover:border-amber-400 dark:border-amber-800/80 dark:hover:border-amber-700'
            : isAwaitingOnly
              ? 'border-sky-200/90 shadow-2xs hover:border-sky-300 dark:border-sky-900/80 dark:hover:border-sky-800'
              : 'border-slate-200 shadow-2xs hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700'
      }`}
    >
      {/* Left Card Color Accent */}
      <div
        aria-hidden="true"
        className="absolute inset-y-0 left-0 w-1"
        style={{ backgroundColor: item.card.color }}
      />

      {/* Collapsed Header: Sibling Expand Trigger + Independent Quick Action */}
      <div className="flex items-stretch">
        <button
          type="button"
          onClick={onToggleExpand}
          aria-expanded={expanded}
          className={`touch-chrome block min-w-0 flex-1 py-2.5 pl-3 text-left transition-colors hover:bg-slate-50/70 active:bg-slate-100/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-400 dark:hover:bg-slate-800/40 dark:active:bg-slate-800/70 dark:focus-visible:ring-slate-600 ${
            hasQuickAction ? 'pr-2' : 'pr-3'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              title={categoryMeta.label}
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${categoryMeta.iconContainerClass}`}
            >
              <CategoryIcon className="h-3.5 w-3.5" />
            </span>

            <div className="min-w-0 flex-1 space-y-1">
              {/* Row 1: Meta + Urgency + Amount + Chevron */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                  <span className="inline-flex min-w-0 items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300">
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: item.card.color }}
                    />
                    <span className="truncate">{item.card.name}</span>
                    {item.card.nickname && (
                      <span className="hidden shrink-0 text-slate-400 dark:text-slate-500 sm:inline">
                        · {item.card.nickname}
                      </span>
                    )}
                  </span>

                  <span className="shrink-0 text-[11px] font-normal text-slate-400 dark:text-slate-500">
                    {formatFrequencyLabel(item.benefit.frequency)}
                  </span>

                  {!isResolved ? (
                    hasPending ? (
                      item.isPendingOverdue ? (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800 tabular-nums dark:border-amber-700/80 dark:bg-amber-950/70 dark:text-amber-300">
                          <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                          待核对 · {item.pendingDays}天
                        </span>
                      ) : (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[11px] font-semibold text-sky-700 tabular-nums dark:border-sky-800/70 dark:bg-sky-950/60 dark:text-sky-300">
                          <Hourglass className="h-3 w-3 shrink-0" aria-hidden="true" />
                          {pendingWaitLabel}
                        </span>
                      )
                    ) : (
                      <span
                        className={`inline-flex shrink-0 items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[11px] tabular-nums ${getUrgencyBadgeClass(item.urgency)}`}
                      >
                        <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                        {formatCountdownLabel(item.daysRemaining)}
                      </span>
                    )
                  ) : isSkipped ? (
                    <span className="inline-flex shrink-0 items-center rounded-full bg-slate-200/80 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      已跳过
                    </span>
                  ) : (
                    <span className="inline-flex shrink-0 items-center rounded-full bg-emerald-100/80 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
                      已用完
                    </span>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {isZeroPersonal && (
                    <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                      估值 $0
                    </span>
                  )}
                  <span
                    className={`text-sm font-bold tabular-nums sm:text-base ${
                      isZeroPersonal
                        ? 'text-slate-400 dark:text-slate-500'
                        : isAwaitingOnly
                          ? item.isPendingOverdue
                            ? 'text-amber-700 dark:text-amber-300'
                            : 'text-sky-700 dark:text-sky-300'
                          : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {isResolved
                      ? formatMoney(item.effectivePostedAmount, item.benefit.currency)
                      : isAwaitingOnly
                        ? formatMoney(item.effectivePendingAmount, item.benefit.currency)
                        : formatMoney(item.effectiveRemainingAmount, item.benefit.currency)}
                  </span>
                  {expanded ? (
                    <ChevronUp
                      className="h-4 w-4 text-slate-400 dark:text-slate-500"
                      aria-hidden="true"
                    />
                  ) : (
                    <ChevronDown
                      className="h-4 w-4 text-slate-400 dark:text-slate-500"
                      aria-hidden="true"
                    />
                  )}
                </div>
              </div>

              {/* Row 2: Title (max 2 lines) + Sub-info line */}
              <div className="space-y-0.5">
                <h3
                  className={`line-clamp-2 text-sm font-semibold leading-snug ${
                    isSkipped
                      ? 'text-slate-500 line-through dark:text-slate-400'
                      : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {item.benefit.title}
                </h3>

                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <p className="min-w-0 flex-1 line-clamp-1">
                    {isAwaitingOnly && item.oldestPendingDate ? (
                      <>
                        消费于 {formatShortDate(item.oldestPendingDate)}
                        {item.postedAmount > 0
                          ? ` · 已到账 ${formatMoney(item.postedAmount, item.benefit.currency)}`
                          : ''}
                        {summaryNote ? ` · ${summaryNote}` : ''}
                      </>
                    ) : hasPending ? (
                      <>
                        周期 {formatShortDate(item.cycle.startDate)}–{formatShortDate(item.cycle.endDate)} ·{' '}
                        {formatCountdownLabel(item.daysRemaining)}
                        {summaryNote ? ` · ${summaryNote}` : ''}
                      </>
                    ) : (
                      <>
                        周期 {formatShortDate(item.cycle.startDate)}–{formatShortDate(item.cycle.endDate)}
                        {summaryNote ? ` · ${summaryNote}` : ''}
                      </>
                    )}
                  </p>
                  {isCustomPersonal ? (
                    <span className="shrink-0 text-[11px] text-slate-400 tabular-nums dark:text-slate-500">
                      面值 {formatMoney(item.benefit.amount, item.benefit.currency)}
                    </span>
                  ) : hasPending && !isAwaitingOnly ? (
                    <span className="shrink-0 text-[11px] text-sky-600 tabular-nums dark:text-sky-400">
                      待到账 {formatMoney(item.pendingAmount, item.benefit.currency)}
                    </span>
                  ) : (
                    (isResolved || item.usedAmount > 0) && (
                      <span className="shrink-0 text-[11px] text-slate-400 tabular-nums dark:text-slate-500">
                        共 {formatMoney(item.benefit.amount, item.benefit.currency)}
                      </span>
                    )
                  )}
                </div>
              </div>

              {/* Dual-segment Micro Progress Bar (Solid Posted + Translucent Sky/Amber Pending) */}
              {!isResolved && item.usedAmount > 0 && (
                <div className="flex h-1 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  {item.postedProgressPercent > 0 && (
                    <div
                      className={`h-full transition-all duration-200 ${
                        item.urgency === 'urgent' && item.remainingAmount > 0
                          ? 'bg-rose-500'
                          : 'bg-slate-700 dark:bg-slate-300'
                      }`}
                      style={{ width: `${item.postedProgressPercent}%` }}
                    />
                  )}
                  {item.pendingProgressPercent > 0 && (
                    <div
                      className={`h-full transition-all duration-200 ${
                        item.isPendingOverdue
                          ? 'bg-amber-400/85 dark:bg-amber-400/75'
                          : 'bg-sky-400/75 dark:bg-sky-400/65'
                      }`}
                      style={{ width: `${item.pendingProgressPercent}%` }}
                    />
                  )}
                </div>
              )}
            </div>
          </div>
        </button>

        {/* Right-side Independent Single Quick Action */}
        {showQuickConfirmPending && (
          <div className="touch-chrome flex shrink-0 items-center pl-0.5 pr-2.5">
            <button
              type="button"
              onClick={() => onConfirmPending(item)}
              aria-label={`确认到账：${item.benefit.title}`}
              className="inline-flex min-h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white shadow-2xs transition-all hover:bg-emerald-700 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
            >
              <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>确认到账</span>
            </button>
          </div>
        )}

        {showQuickRedeemFull && (
          <div className="touch-chrome flex shrink-0 items-center pl-0.5 pr-2.5">
            <button
              type="button"
              onClick={() => onRedeemFull(item)}
              aria-label={`标记全额已到账：${item.benefit.title}`}
              title="标记全额已到账"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 transition-all hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:border-emerald-700 dark:hover:bg-emerald-950/60 dark:hover:text-emerald-300"
            >
              <Check className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {/* Smooth Accordion Expanded Details & Action Area (Sibling Container) */}
      <div
        aria-hidden={!expanded}
        className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${
          expanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
        }`}
      >
        <div className="overflow-hidden">
          <div
            className={`space-y-2.5 border-t border-slate-100 bg-slate-50/50 py-2.5 pl-3.5 pr-3 dark:border-slate-800/80 dark:bg-slate-950/30 ${
              expanded ? 'visible' : 'pointer-events-none invisible'
            }`}
          >
            <div className="space-y-1.5 text-xs">
              <p className="font-medium leading-relaxed text-slate-900 dark:text-slate-100">
                {item.benefit.title}
              </p>

              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-slate-500 dark:text-slate-400">
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium ${categoryMeta.badgeClass}`}
                >
                  <CategoryIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                  {categoryMeta.label}
                </span>
                <span>
                  {item.card.name}
                  {item.card.nickname ? ` · ${item.card.nickname}` : ''}
                </span>
                <span className="tabular-nums">
                  周期 {item.cycle.startDate} – {item.cycle.endDate}
                </span>
                {isCustomPersonal && (
                  <span className="tabular-nums text-indigo-600 dark:text-indigo-400">
                    个人估值 {formatMoney(item.effectiveTotalAmount, item.benefit.currency)} · 面值{' '}
                    {formatMoney(item.benefit.amount, item.benefit.currency)}
                  </span>
                )}
              </div>

              {displayBenefitNote && (
                <p className="whitespace-pre-line leading-relaxed text-slate-600 dark:text-slate-300">
                  {displayBenefitNote}
                </p>
              )}

              {item.record?.note && item.record.note !== displayBenefitNote && (
                <p className="whitespace-pre-line leading-relaxed text-slate-600 dark:text-slate-300">
                  核销备注：{item.record.note}
                </p>
              )}

              {hasPending && (
                <div
                  className={`space-y-2 rounded-lg border px-2.5 py-2 text-xs ${
                    item.isPendingOverdue
                      ? 'border-amber-200 bg-amber-50/90 text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200'
                      : 'border-sky-200/80 bg-sky-50/70 text-sky-900 dark:border-sky-900/70 dark:bg-sky-950/30 dark:text-sky-200'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                    <span className="inline-flex items-center gap-1.5 font-medium tabular-nums">
                      {item.isPendingOverdue ? (
                        <AlertTriangle
                          className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400"
                          aria-hidden="true"
                        />
                      ) : (
                        <Hourglass
                          className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400"
                          aria-hidden="true"
                        />
                      )}
                      待到账 {formatMoney(item.pendingAmount, item.benefit.currency)}
                      {item.oldestPendingDate ? ` · 消费日期 ${item.oldestPendingDate}` : ''}
                    </span>
                    <span className="text-[11px] font-semibold tabular-nums opacity-85">
                      {item.pendingDays === 0 ? '今日消费' : `已等待 ${item.pendingDays} 天`}
                    </span>
                  </div>

                  {item.isPendingOverdue && (
                    <p className="text-[11px] leading-relaxed text-amber-800 dark:text-amber-300">
                      已超过 14 天未确认到账，建议核对银行账单或联系客服
                    </p>
                  )}

                  <div className="touch-chrome grid grid-cols-2 gap-2 pt-0.5 sm:flex sm:flex-wrap sm:items-center sm:justify-end">
                    <button
                      type="button"
                      onClick={() => onRevertPending(item)}
                      className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 transition-all hover:bg-slate-100 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:min-h-0 sm:py-1"
                    >
                      <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                      撤销待到账
                    </button>
                    <button
                      type="button"
                      onClick={() => onConfirmPending(item)}
                      className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition-all hover:bg-emerald-700 active:scale-[0.98] dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400 sm:min-h-0 sm:py-1"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      确认已到账
                    </button>
                  </div>
                </div>
              )}

              {(item.usedAmount > 0 || item.status === 'partial' || isAwaitingOnly) && (
                <div className="space-y-1 pt-0.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                    <span>
                      已到账 {formatMoney(item.postedAmount, item.benefit.currency)}
                      {item.pendingAmount > 0
                        ? ` · 待到账 ${formatMoney(item.pendingAmount, item.benefit.currency)}`
                        : ''}{' '}
                      / {formatMoney(item.benefit.amount, item.benefit.currency)} (
                      {item.progressPercent}%)
                    </span>
                    {!isResolved && item.remainingAmount > 0 && (
                      <span>剩余 {formatMoney(item.remainingAmount, item.benefit.currency)}</span>
                    )}
                  </div>
                  <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
                    {item.postedProgressPercent > 0 && (
                      <div
                        className={`h-full transition-all duration-200 ${
                          item.status === 'completed'
                            ? 'bg-emerald-500'
                            : item.urgency === 'urgent' && item.remainingAmount > 0
                              ? 'bg-rose-500'
                              : 'bg-slate-700 dark:bg-slate-300'
                        }`}
                        style={{ width: `${item.postedProgressPercent}%` }}
                      />
                    )}
                    {item.pendingProgressPercent > 0 && (
                      <div
                        className={`h-full transition-all duration-200 ${
                          item.isPendingOverdue
                            ? 'bg-amber-400/85 dark:bg-amber-400/75'
                            : 'bg-sky-400/75 dark:bg-sky-400/65'
                        }`}
                        style={{ width: `${item.pendingProgressPercent}%` }}
                      />
                    )}
                  </div>
                </div>
              )}
            </div>

            {(!isAwaitingOnly || isResolved) && (
              <div
                className={
                  !isResolved
                    ? 'touch-chrome grid grid-cols-2 gap-2 pt-0.5 sm:flex sm:flex-wrap sm:items-center sm:justify-end'
                    : 'touch-chrome flex flex-wrap items-center justify-end gap-2 pt-0.5'
                }
              >
                {!isResolved ? (
                  <>
                    <button
                      type="button"
                      onClick={() => onSkipBenefit(item)}
                      className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border border-slate-200/80 bg-white px-2.5 py-2 text-xs font-medium text-slate-600 transition-all hover:bg-slate-100 hover:text-slate-800 active:scale-[0.98] dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100 sm:min-h-0 sm:border-transparent sm:bg-transparent sm:py-1.5 sm:dark:border-transparent sm:dark:bg-transparent"
                    >
                      <FastForward className="h-3.5 w-3.5" aria-hidden="true" />
                      本周期跳过
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenPartial(item)}
                      className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 transition-all hover:bg-slate-50 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:min-h-0 sm:py-1.5"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                      部分核销
                    </button>
                    <button
                      type="button"
                      onClick={() => onMarkPending(item)}
                      className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-2 text-xs font-medium text-sky-700 transition-all hover:bg-sky-100 active:scale-[0.98] dark:border-sky-800/80 dark:bg-sky-950/60 dark:text-sky-300 dark:hover:bg-sky-900/60 sm:min-h-0 sm:py-1.5"
                    >
                      <Hourglass className="h-3.5 w-3.5" aria-hidden="true" />
                      已刷待到账
                    </button>
                    <button
                      type="button"
                      onClick={() => onRedeemFull(item)}
                      className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white transition-all hover:bg-slate-800 active:scale-[0.98] dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200 sm:min-h-0 sm:py-1.5"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      全额已到账
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => onRestoreBenefit(item)}
                    className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 transition-all hover:bg-slate-100 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:min-h-0 sm:py-1.5"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    撤销恢复
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
