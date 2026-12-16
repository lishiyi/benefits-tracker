import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  CalendarClock,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FastForward,
  Gift,
  Hourglass,
  Pencil,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  TrendingUp,
  Undo2,
} from 'lucide-react';
import type { CardPortfolioItem } from '../engine/cardRoiEngine';
import {
  hasCustomPersonalValue,
  type BenefitRadarItem,
  type ValuationMode,
} from '../engine/dashboardEngine';
import type { CardRenewalEvaluation } from '../engine/renewalEngine';
import type { Benefit, Card, UrgencyLevel } from '../types/models';
import { getBenefitCategoryMeta } from '../utils/benefitCategories';
import {
  formatCountdownLabel,
  formatFrequencyLabel,
  formatMoney,
  formatShortDate,
} from '../utils/formatters';
import {
  formatRenewalDecisionLabel,
  getRenewalDecisionBadgeClass,
} from './RenewalReviewModal';

interface CardItemPanelProps {
  item: CardPortfolioItem;
  valuationMode?: ValuationMode;
  renewalEvaluation?: CardRenewalEvaluation | null;
  expanded: boolean;
  onToggleExpand: () => void;
  onEditCard: (card: Card) => void;
  onOpenRenewalReview?: (card: Card) => void;
  onToggleArchive: (card: Card) => void;
  onDeleteCard: (card: Card, benefitCount: number) => void;
  onAddBenefit: (card: Card) => void;
  onEditBenefit: (card: Card, benefit: Benefit) => void;
  onDeleteBenefit: (card: Card, benefit: Benefit) => void;
  onRedeemFull: (item: BenefitRadarItem) => void;
  onMarkPending?: (item: BenefitRadarItem) => void;
  onConfirmPending?: (item: BenefitRadarItem) => void;
  onRevertPending?: (item: BenefitRadarItem) => void;
  onOpenPartial: (item: BenefitRadarItem) => void;
  onSkipBenefit: (item: BenefitRadarItem) => void;
  onRestoreBenefit: (item: BenefitRadarItem) => void;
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

export function CardItemPanel({
  item,
  valuationMode = 'face',
  renewalEvaluation,
  expanded,
  onToggleExpand,
  onEditCard,
  onOpenRenewalReview,
  onToggleArchive,
  onDeleteCard,
  onAddBenefit,
  onEditBenefit,
  onDeleteBenefit,
  onRedeemFull,
  onMarkPending,
  onConfirmPending,
  onRevertPending,
  onOpenPartial,
  onSkipBenefit,
  onRestoreBenefit,
}: CardItemPanelProps) {
  const { card, anniversary, roi, benefitItems, pendingBenefitCount, totalBenefitCount } = item;

  const hasAnniversary = Boolean(card.anniversaryDate && anniversary.nextAnniversaryDate);
  const anniversaryLabel = !hasAnniversary
    ? '未设置纪念日'
    : anniversary.isToday
      ? '今天为持卡纪念日'
      : `距纪念日 ${anniversary.daysUntil} 天`;

  return (
    <article
      className={`overflow-hidden rounded-2xl border bg-white shadow-2xs transition-colors dark:bg-slate-900 ${
        card.archived
          ? 'border-slate-200/80 opacity-85 dark:border-slate-800'
          : 'border-slate-200 dark:border-slate-800'
      }`}
    >
      {/* Skeuomorphic / Minimalist Metallic Card Header */}
      <div
        className="relative overflow-hidden px-4 py-4 text-white sm:px-5"
        style={{
          background: card.archived
            ? 'linear-gradient(135deg, #475569 0%, #1e293b 100%)'
            : `linear-gradient(135deg, ${card.color} 0%, #0f172a 115%)`,
        }}
      >
        {/* Subtle Decorative Metallic Sheen */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-10 -top-12 h-36 w-36 rounded-full bg-white/10 blur-2xl"
        />

        <div className="relative flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-medium uppercase tracking-wider text-white/75">
                {card.issuer}
              </span>
              {card.archived && (
                <span className="rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-semibold">
                  已归档
                </span>
              )}
            </div>

            <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <h3 className="truncate text-base font-bold tracking-tight text-white sm:text-lg">
                {card.name}
              </h3>
              {card.nickname && (
                <span className="rounded-md bg-white/15 px-2 py-0.5 text-xs font-medium text-white/95 backdrop-blur-xs">
                  {card.nickname}
                </span>
              )}
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-white/85">
              <span className="inline-flex items-center gap-1 font-semibold tabular-nums">
                年费 {formatMoney(roi.annualFee)}
              </span>
              <span className="text-white/40">·</span>
              <span className="inline-flex items-center gap-1 tabular-nums">
                <CalendarDays className="h-3.5 w-3.5 text-white/75" aria-hidden="true" />
                {hasAnniversary
                  ? `${anniversaryLabel}（${card.anniversaryDate}）`
                  : anniversaryLabel}
              </span>
              {!card.archived && renewalEvaluation?.phase === 'grace-window' && (
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/90 px-2 py-0.5 text-[10px] font-semibold text-white tabular-nums">
                  {renewalEvaluation.graceDaysRemaining === 0
                    ? '退费窗口最后 1 天'
                    : `退费窗口剩 ${renewalEvaluation.graceDaysRemaining} 天`}
                </span>
              )}
              {!card.archived && renewalEvaluation?.phase === 'upcoming' && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/90 px-2 py-0.5 text-[10px] font-semibold text-slate-950 tabular-nums">
                  年费倒计时 {renewalEvaluation.daysUntilAnniversary} 天
                </span>
              )}
            </div>
          </div>

          {/* Card Actions */}
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => onEditCard(card)}
              title="编辑卡片"
              aria-label={`编辑 ${card.name}`}
              className="rounded-lg bg-white/10 p-1.5 text-white/90 transition-colors hover:bg-white/20"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onToggleArchive(card)}
              title={card.archived ? '取消归档' : '归档此卡'}
              aria-label={card.archived ? `取消归档 ${card.name}` : `归档 ${card.name}`}
              className="rounded-lg bg-white/10 p-1.5 text-white/90 transition-colors hover:bg-white/20"
            >
              {card.archived ? (
                <ArchiveRestore className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Archive className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              onClick={() => onDeleteCard(card, totalBenefitCount)}
              title="删除卡片"
              aria-label={`删除 ${card.name}`}
              className="rounded-lg bg-white/10 p-1.5 text-white/90 transition-colors hover:bg-rose-500/80"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Single-Card Annual Fee Breakeven ROI Progress Bar */}
      <div className="border-b border-slate-100 px-4 py-3.5 dark:border-slate-800/80 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium text-slate-600 dark:text-slate-300">
              {roi.currentYear} 年度回本进度
            </span>
            {valuationMode === 'personal' && (
              <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                个人估值
              </span>
            )}
            {roi.annualFee === 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 tabular-nums dark:bg-emerald-950/60 dark:text-emerald-300">
                免年费 · 已核销 {formatMoney(roi.annualRedeemedTotal)}
              </span>
            ) : roi.isBrokenEven ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 tabular-nums dark:bg-emerald-950/60 dark:text-emerald-300">
                <TrendingUp className="h-3 w-3" aria-hidden="true" />
                已回本 +{formatMoney(roi.netValue)}
              </span>
            ) : (
              <span className="text-[11px] font-medium text-slate-500 tabular-nums dark:text-slate-400">
                还差 {formatMoney(roi.remainingToBreakEven)} 回本
              </span>
            )}
          </div>

          <span className="font-semibold text-slate-900 tabular-nums dark:text-white">
            {formatMoney(roi.annualRedeemedTotal)}
            {roi.annualFee > 0 && (
              <span className="font-normal text-slate-400 dark:text-slate-500">
                {' '}
                / {formatMoney(roi.annualFee)} ({roi.recoveryRate}%)
              </span>
            )}
            {roi.pendingCreditTotal > 0 && (
              <span className="ml-1.5 text-[11px] font-medium text-sky-600 dark:text-sky-400">
                含 {formatMoney(roi.pendingCreditTotal)} 待到账
              </span>
            )}
          </span>
        </div>

        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              roi.isBrokenEven
                ? 'bg-emerald-500'
                : roi.progressPercent >= 60
                  ? 'bg-amber-500'
                  : 'bg-slate-800 dark:bg-slate-300'
            }`}
            style={{ width: `${roi.progressPercent}%` }}
          />
        </div>

        {/* Annual Fee Renewal Checkup & Retention Entry */}
        {roi.annualFee > 0 && card.anniversaryDate && onOpenRenewalReview && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800/80">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[11px]">
              {renewalEvaluation?.currentReview &&
              renewalEvaluation.currentReview.decision !== 'undecided' ? (
                <>
                  <span
                    className={`rounded-full px-2 py-0.5 font-semibold ${getRenewalDecisionBadgeClass(
                      renewalEvaluation.currentReview.decision,
                    )}`}
                  >
                    {renewalEvaluation.cycleYear} 年：
                    {formatRenewalDecisionLabel(renewalEvaluation.currentReview.decision)}
                  </span>
                  {renewalEvaluation.currentReview.retentionOffer && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                      <Gift className="h-3 w-3" aria-hidden="true" />
                      含 Retention
                    </span>
                  )}
                </>
              ) : renewalEvaluation?.needsAttention ? (
                <span
                  className={`font-medium ${
                    renewalEvaluation.phase === 'grace-window'
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {renewalEvaluation.phase === 'grace-window'
                    ? '年费已出账 · 30 天退费窗口内建议体检'
                    : '年费即将出账 · 可提前评估或询问 Retention'}
                </span>
              ) : (card.renewalReviews?.length ?? 0) > 0 ? (
                <span className="text-slate-500 dark:text-slate-400">
                  已记录 {card.renewalReviews!.length} 条历年续费 / Retention 记录
                </span>
              ) : (
                <span className="text-slate-500 dark:text-slate-400">
                  查看过去 12 个月收益与 Retention 记录
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => onOpenRenewalReview(card)}
              className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                renewalEvaluation?.needsAttention
                  ? renewalEvaluation.phase === 'grace-window'
                    ? 'bg-rose-600 text-white hover:bg-rose-700 dark:bg-rose-500 dark:hover:bg-rose-400'
                    : 'bg-amber-500 text-white hover:bg-amber-600 dark:bg-amber-400 dark:text-slate-950 dark:hover:bg-amber-300'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
              续费体检
            </button>
          </div>
        )}
      </div>

      {/* Expand / Collapse Footer Bar */}
      <button
        type="button"
        onClick={onToggleExpand}
        aria-expanded={expanded}
        className="touch-chrome flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 active:bg-slate-100/80 dark:text-slate-300 dark:hover:bg-slate-800/50 dark:hover:text-white dark:active:bg-slate-800/70 sm:px-5"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span>周期福利（{totalBenefitCount} 项）</span>
          {pendingBenefitCount > 0 ? (
            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 tabular-nums dark:bg-amber-950/60 dark:text-amber-300">
              本周期 {pendingBenefitCount} 项待核销
            </span>
          ) : totalBenefitCount > 0 ? (
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
              本周期全部已处理
            </span>
          ) : (
            <span className="text-slate-400 dark:text-slate-500">尚未添加福利</span>
          )}
        </div>

        <span className="inline-flex items-center gap-1 text-slate-400">
          <span>{expanded ? '收起' : '展开管理'}</span>
          {expanded ? (
            <ChevronUp className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          )}
        </span>
      </button>

      {/* Expanded Benefits List & Quick CRUD */}
      {expanded && (
        <div className="border-t border-slate-100 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/40 sm:p-4">
          {benefitItems.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-6 text-center dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                这张卡还没有配置任何周期福利。
              </p>
              <button
                type="button"
                onClick={() => onAddBenefit(card)}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                添加第一项福利
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {benefitItems.map((benItem) => {
                const isResolved = benItem.status === 'completed' || benItem.status === 'skipped';
                const isSkipped = benItem.status === 'skipped';
                const isAwaitingOnly = benItem.status === 'awaiting-credit';
                const hasPending = !isResolved && benItem.pendingAmount > 0;
                const categoryMeta = getBenefitCategoryMeta(benItem.benefit.category);
                const CategoryIcon = categoryMeta.icon;
                const hasCustomPv = hasCustomPersonalValue(
                  benItem.benefit.amount,
                  benItem.benefit.personalValue,
                );
                const isZeroPersonal =
                  valuationMode === 'personal' && benItem.effectiveTotalAmount === 0;

                return (
                  <div
                    key={benItem.id}
                    className={`rounded-xl border bg-white p-3 transition-colors dark:bg-slate-900 ${
                      isResolved
                        ? 'border-slate-200/70 bg-slate-50/60 opacity-85 dark:border-slate-800/70 dark:bg-slate-900/60'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {formatFrequencyLabel(benItem.benefit.frequency)}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium ${categoryMeta.badgeClass}`}
                          >
                            <CategoryIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                            {categoryMeta.label}
                          </span>
                          {!isResolved ? (
                            hasPending ? (
                              benItem.isPendingOverdue ? (
                                <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 tabular-nums dark:border-amber-700/80 dark:bg-amber-950/70 dark:text-amber-300">
                                  <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                                  待核对 · 已等 {benItem.pendingDays} 天
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700 tabular-nums dark:border-sky-800/70 dark:bg-sky-950/60 dark:text-sky-300">
                                  <Hourglass className="h-3 w-3" aria-hidden="true" />
                                  {benItem.pendingDays === 0
                                    ? '待到账 · 今天'
                                    : `待到账 · 第 ${benItem.pendingDays} 天`}
                                </span>
                              )
                            ) : (
                              <span
                                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${getUrgencyBadgeClass(benItem.urgency)}`}
                              >
                                <Clock className="h-3 w-3" aria-hidden="true" />
                                {formatCountdownLabel(benItem.daysRemaining)}
                              </span>
                            )
                          ) : isSkipped ? (
                            <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              本周期已跳过
                            </span>
                          ) : (
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
                              已用完
                            </span>
                          )}
                        </div>

                        <h4
                          className={`mt-1 text-sm font-semibold ${
                            isSkipped
                              ? 'text-slate-500 line-through dark:text-slate-400'
                              : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {benItem.benefit.title}
                        </h4>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          周期 {formatShortDate(benItem.cycle.startDate)} –{' '}
                          {formatShortDate(benItem.cycle.endDate)}
                          {benItem.record?.note
                            ? ` · ${benItem.record.note}`
                            : benItem.benefit.notes || benItem.benefit.presetNotes
                              ? ` · ${benItem.benefit.notes || benItem.benefit.presetNotes}`
                              : ''}
                        </p>
                      </div>

                      <div className="flex shrink-0 flex-col items-end gap-0.5">
                        <div className="flex items-center gap-1">
                          {isZeroPersonal && (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                              估值 $0
                            </span>
                          )}
                          <span
                            className={`text-sm font-bold tabular-nums ${
                              isZeroPersonal
                                ? 'text-slate-400 dark:text-slate-500'
                                : 'text-slate-900 dark:text-white'
                            }`}
                          >
                            {formatMoney(benItem.effectiveTotalAmount, benItem.benefit.currency)}
                          </span>
                        </div>
                        {hasCustomPv && (
                          <span className="text-[10px] text-slate-400 tabular-nums dark:text-slate-500">
                            {valuationMode === 'personal'
                              ? `面值 ${formatMoney(benItem.benefit.amount, benItem.benefit.currency)}`
                              : `估值 ${formatMoney(benItem.personalTotalAmount, benItem.benefit.currency)}`}
                          </span>
                        )}
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => onEditBenefit(card, benItem.benefit)}
                            title="编辑福利"
                            aria-label={`编辑福利 ${benItem.benefit.title}`}
                            className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteBenefit(card, benItem.benefit)}
                            title="删除福利"
                            aria-label={`删除福利 ${benItem.benefit.title}`}
                            className="rounded-md p-1 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Partial / Pending Progress Bar */}
                    {(benItem.usedAmount > 0 || benItem.status === 'partial' || isAwaitingOnly) && (
                      <div className="mt-2 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                          <span>
                            已到账 {formatMoney(benItem.postedAmount, benItem.benefit.currency)}
                            {benItem.pendingAmount > 0
                              ? ` · 待到账 ${formatMoney(benItem.pendingAmount, benItem.benefit.currency)}`
                              : ''}{' '}
                            / {formatMoney(benItem.benefit.amount, benItem.benefit.currency)}
                          </span>
                          <span>{benItem.progressPercent}%</span>
                        </div>
                        <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                          {benItem.postedProgressPercent > 0 && (
                            <div
                              className={`h-full ${
                                benItem.status === 'completed'
                                  ? 'bg-emerald-500'
                                  : 'bg-slate-700 dark:bg-slate-300'
                              }`}
                              style={{ width: `${benItem.postedProgressPercent}%` }}
                            />
                          )}
                          {benItem.pendingProgressPercent > 0 && (
                            <div
                              className={`h-full ${
                                benItem.isPendingOverdue
                                  ? 'bg-amber-400/85 dark:bg-amber-400/75'
                                  : 'bg-sky-400/75 dark:bg-sky-400/65'
                              }`}
                              style={{ width: `${benItem.pendingProgressPercent}%` }}
                            />
                          )}
                        </div>
                      </div>
                    )}

                    {/* Benefit Quick Redemption Controls */}
                    {!card.archived && (
                      <div
                        className={`touch-chrome mt-2.5 border-t border-slate-100 pt-2 dark:border-slate-800/80 ${
                          (!isResolved && !isAwaitingOnly) || hasPending
                            ? 'grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:justify-end sm:gap-1.5'
                            : 'flex flex-wrap items-center justify-end gap-1.5'
                        }`}
                      >
                        {hasPending && onRevertPending && (
                          <button
                            type="button"
                            onClick={() => onRevertPending(benItem)}
                            className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 transition-all hover:bg-slate-100 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 sm:min-h-0 sm:py-1"
                          >
                            <Undo2 className="h-3 w-3" aria-hidden="true" />
                            撤销待到账
                          </button>
                        )}
                        {hasPending && onConfirmPending && (
                          <button
                            type="button"
                            onClick={() => onConfirmPending(benItem)}
                            className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-2 text-xs font-medium text-white transition-all hover:bg-emerald-700 active:scale-[0.98] dark:bg-emerald-500 dark:text-slate-950 sm:min-h-0 sm:py-1"
                          >
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            确认已到账
                          </button>
                        )}
                        {!isResolved && !isAwaitingOnly ? (
                          <>
                            <button
                              type="button"
                              onClick={() => onSkipBenefit(benItem)}
                              className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border border-slate-200/80 bg-white px-2 py-2 text-xs font-medium text-slate-600 transition-all hover:bg-slate-100 hover:text-slate-800 active:scale-[0.98] dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 sm:min-h-0 sm:border-transparent sm:bg-transparent sm:py-1 sm:dark:border-transparent sm:dark:bg-transparent"
                            >
                              <FastForward className="h-3 w-3" aria-hidden="true" />
                              跳过
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenPartial(benItem)}
                              className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 transition-all hover:bg-slate-50 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 sm:min-h-0 sm:py-1"
                            >
                              <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
                              部分核销
                            </button>
                            {onMarkPending && (
                              <button
                                type="button"
                                onClick={() => onMarkPending(benItem)}
                                className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-2 text-xs font-medium text-sky-700 transition-all hover:bg-sky-100 active:scale-[0.98] dark:border-sky-800/80 dark:bg-sky-950/60 dark:text-sky-300 sm:min-h-0 sm:py-1"
                              >
                                <Hourglass className="h-3 w-3" aria-hidden="true" />
                                已刷待到账
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onRedeemFull(benItem)}
                              className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg bg-slate-900 px-2.5 py-2 text-xs font-medium text-white transition-all hover:bg-slate-800 active:scale-[0.98] dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200 sm:min-h-0 sm:py-1"
                            >
                              <Check className="h-3 w-3" aria-hidden="true" />
                              全额已到账
                            </button>
                          </>
                        ) : isResolved ? (
                          <button
                            type="button"
                            onClick={() => onRestoreBenefit(benItem)}
                            className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 transition-all hover:bg-slate-100 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 sm:min-h-0 sm:py-1"
                          >
                            <RotateCcw className="h-3 w-3" aria-hidden="true" />
                            撤销恢复
                          </button>
                        ) : null}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Add Benefit Button */}
              <button
                type="button"
                onClick={() => onAddBenefit(card)}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-white py-2.5 text-xs font-medium text-slate-600 transition-colors hover:border-slate-400 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:text-white"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                为此卡添加周期福利
              </button>
            </div>
          )}
        </div>
      )}
    </article>
  );
}
