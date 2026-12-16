import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowDownCircle,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Gift,
  History,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { parseDateInput } from '../engine/cycleEngine';
import type { CardRenewalEvaluation } from '../engine/renewalEngine';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import type { RenewalReviewDraft } from '../store/useAppStore';
import type { RenewalDecision } from '../types/models';
import { formatMoney } from '../utils/formatters';

interface RenewalReviewModalProps {
  evaluation: CardRenewalEvaluation | null;
  onClose: () => void;
  onSave: (cardId: string, draft: RenewalReviewDraft) => void;
  onDeleteReview?: (cardId: string, reviewId: string) => void;
}

export function formatRenewalDecisionLabel(decision: RenewalDecision): string {
  switch (decision) {
    case 'keep':
      return '保留续费';
    case 'downgrade':
      return '计划降级';
    case 'cancel':
      return '准备关卡';
    case 'undecided':
      return '待定';
  }
}

export function getRenewalDecisionBadgeClass(decision: RenewalDecision): string {
  switch (decision) {
    case 'keep':
      return 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300';
    case 'downgrade':
      return 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300';
    case 'cancel':
      return 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300';
    case 'undecided':
      return 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300';
  }
}

export function RenewalReviewModal({
  evaluation,
  onClose,
  onSave,
  onDeleteReview,
}: RenewalReviewModalProps) {
  const [decision, setDecision] = useState<RenewalDecision>('undecided');
  const [offerExpanded, setOfferExpanded] = useState(false);
  const [offerSummary, setOfferSummary] = useState('');
  const [offerBonusValue, setOfferBonusValue] = useState('');
  const [offerMinSpend, setOfferMinSpend] = useState('');
  const [offerDeadline, setOfferDeadline] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  useBodyScrollLock(Boolean(evaluation));

  useEffect(() => {
    if (!evaluation) return;
    const existing = evaluation.currentReview;
    setDecision(existing?.decision ?? 'undecided');
    const offer = existing?.retentionOffer;
    setOfferExpanded(Boolean(offer));
    setOfferSummary(offer?.summary ?? '');
    setOfferBonusValue(offer?.bonusValue !== undefined ? String(offer.bonusValue) : '');
    setOfferMinSpend(offer?.minSpend !== undefined ? String(offer.minSpend) : '');
    setOfferDeadline(offer?.deadline ?? '');
    setNote(existing?.note ?? '');
    setError(null);
  }, [evaluation]);

  useEffect(() => {
    if (!evaluation) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [evaluation, onClose]);

  if (!evaluation) {
    return null;
  }

  const { card, phase, cycleYear, anniversaryDate, metrics, currentReview, history } = evaluation;

  const parsedBonus =
    offerBonusValue.trim().length > 0 ? Number(offerBonusValue.trim()) : undefined;
  const parsedMinSpend =
    offerMinSpend.trim().length > 0 ? Number(offerMinSpend.trim()) : undefined;
  const liveBonus =
    offerSummary.trim().length > 0 &&
    parsedBonus !== undefined &&
    Number.isFinite(parsedBonus) &&
    parsedBonus > 0
      ? parsedBonus
      : 0;
  const liveNetWithRetention = Math.round((metrics.netValue + liveBonus) * 100) / 100;

  const windowBadge =
    phase === 'grace-window'
      ? {
          text:
            evaluation.graceDaysRemaining === 0
              ? '退费窗口最后一天'
              : `退费窗口剩 ${evaluation.graceDaysRemaining} 天`,
          className:
            'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-300',
        }
      : phase === 'upcoming'
        ? {
            text: `距年费出账 ${evaluation.daysUntilAnniversary} 天`,
            className:
              'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300',
          }
        : {
            text: `距下次年费 ${evaluation.daysUntilAnniversary} 天`,
            className:
              'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
          };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmedSummary = offerSummary.trim();
    const trimmedDeadline = offerDeadline.trim();

    if (trimmedSummary.length > 0) {
      if (parsedBonus !== undefined && (!Number.isFinite(parsedBonus) || parsedBonus < 0)) {
        setError('Retention 折算估值需为大于等于 0 的数字');
        return;
      }
      if (parsedMinSpend !== undefined && (!Number.isFinite(parsedMinSpend) || parsedMinSpend < 0)) {
        setError('消费门槛需为大于等于 0 的数字');
        return;
      }
      if (trimmedDeadline.length > 0) {
        try {
          parseDateInput(trimmedDeadline);
        } catch {
          setError('请输入有效的 Retention 截止日期');
          return;
        }
      }
    }

    onSave(card.id, {
      id: currentReview?.id,
      cycleYear,
      anniversaryDate,
      annualFee: metrics.annualFee,
      decision,
      retentionOffer:
        trimmedSummary.length > 0
          ? {
              summary: trimmedSummary,
              ...(parsedBonus !== undefined ? { bonusValue: parsedBonus } : {}),
              ...(parsedMinSpend !== undefined ? { minSpend: parsedMinSpend } : {}),
              ...(trimmedDeadline.length > 0 ? { deadline: trimmedDeadline } : {}),
            }
          : undefined,
      note: note.trim() || undefined,
    });
    onClose();
  };

  const hasValuationDiff = metrics.faceRedeemedTotal !== metrics.personalRedeemedTotal;
  const hasUnusedOrExpired =
    metrics.unusedCurrentCycleCount > 0 ||
    metrics.expiredVoucherCount > 0 ||
    metrics.skippedBenefitCount > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="renewal-review-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/45 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-2xl border border-slate-200 bg-white px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-2xl sm:p-5">
        <div
          aria-hidden="true"
          className="mx-auto mb-3 h-1 w-9 rounded-full bg-slate-300 dark:bg-slate-700 sm:hidden"
        />
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: card.color }}
              />
              <span className="truncate text-xs font-medium text-slate-500 dark:text-slate-400">
                {card.name}
                {card.nickname ? ` · ${card.nickname}` : ''}
              </span>
              <span
                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${windowBadge.className}`}
              >
                {windowBadge.text}
              </span>
            </div>
            <h2
              id="renewal-review-title"
              className="mt-1 text-base font-semibold text-slate-900 dark:text-white"
            >
              {cycleYear} 年度年费续费体检
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              周年日 {anniversaryDate} · 统计区间 {metrics.lookbackStartDate} ~{' '}
              {metrics.lookbackEndDate}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭弹窗"
            className="-mr-1.5 -mt-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 active:scale-95 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 12-Month Health Checkup Summary Card */}
        <section className="mt-4 rounded-xl border border-slate-200/90 bg-slate-50/90 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums ${
                  metrics.netValue >= 0
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300'
                    : 'bg-rose-100 text-rose-800 dark:bg-rose-950/80 dark:text-rose-300'
                }`}
              >
                过去一年净收益 {metrics.netValue >= 0 ? '+' : ''}
                {formatMoney(metrics.netValue)}
              </span>
              {evaluation.valuationMode === 'personal' && (
                <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                  个人估值
                </span>
              )}
            </div>
            <span className="text-xs font-semibold text-slate-600 tabular-nums dark:text-slate-300">
              回本率 {metrics.recoveryRate}%
            </span>
          </div>

          <div className="mt-3 grid grid-cols-3 gap-2">
            <div className="rounded-lg bg-white px-2.5 py-2 dark:bg-slate-900">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">卡片年费</p>
              <p className="mt-0.5 text-sm font-bold text-slate-900 tabular-nums dark:text-white">
                {formatMoney(metrics.annualFee)}
              </p>
            </div>
            <div className="rounded-lg bg-white px-2.5 py-2 dark:bg-slate-900">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">已确认撸回</p>
              <p className="mt-0.5 text-sm font-bold text-emerald-600 tabular-nums dark:text-emerald-400">
                {formatMoney(metrics.redeemedTotal)}
              </p>
            </div>
            <div className="rounded-lg bg-white px-2.5 py-2 dark:bg-slate-900">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {metrics.pendingCreditTotal > 0 ? '待到账报销' : '本周期未用'}
              </p>
              <p className="mt-0.5 text-sm font-bold text-slate-800 tabular-nums dark:text-slate-200">
                {metrics.pendingCreditTotal > 0
                  ? formatMoney(metrics.pendingCreditTotal)
                  : formatMoney(metrics.unusedCurrentCycleValue)}
              </p>
            </div>
          </div>

          {hasValuationDiff && (
            <p className="mt-2 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              口径对比：面值累计 {formatMoney(metrics.faceRedeemedTotal)} · 个人估值累计{' '}
              {formatMoney(metrics.personalRedeemedTotal)}
            </p>
          )}

          {hasUnusedOrExpired && (
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-200/70 pt-2 text-[11px] text-slate-600 tabular-nums dark:border-slate-800 dark:text-slate-400">
              {metrics.unusedCurrentCycleCount > 0 && (
                <span>
                  本周期剩余 {metrics.unusedCurrentCycleCount} 项（
                  {formatMoney(metrics.unusedCurrentCycleValue)}）
                </span>
              )}
              {metrics.expiredVoucherCount > 0 && (
                <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                  过期卡券 {metrics.expiredVoucherCount} 张（
                  {formatMoney(metrics.expiredVoucherValue)}）
                </span>
              )}
              {metrics.skippedBenefitCount > 0 && (
                <span>已跳过 {metrics.skippedBenefitCount} 次</span>
              )}
            </div>
          )}
        </section>

        {/* Form: Decision + Retention Offer + Note */}
        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {/* Decision Selector */}
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {cycleYear} 年度续费决策
              </span>
              {decision !== 'undecided' && (
                <button
                  type="button"
                  onClick={() => setDecision('undecided')}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 transition-colors hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  撤回为待定
                </button>
              )}
            </div>

            <div
              role="group"
              aria-label="续费决策选择"
              className="mt-1.5 grid grid-cols-3 gap-2"
            >
              <button
                type="button"
                onClick={() => setDecision((prev) => (prev === 'keep' ? 'undecided' : 'keep'))}
                aria-pressed={decision === 'keep'}
                className={`flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2.5 text-xs font-semibold transition-colors ${
                  decision === 'keep'
                    ? 'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-500 dark:text-slate-950'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                保留续费
              </button>
              <button
                type="button"
                onClick={() =>
                  setDecision((prev) => (prev === 'downgrade' ? 'undecided' : 'downgrade'))
                }
                aria-pressed={decision === 'downgrade'}
                className={`flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2.5 text-xs font-semibold transition-colors ${
                  decision === 'downgrade'
                    ? 'border-amber-500 bg-amber-500 text-white dark:border-amber-400 dark:bg-amber-400 dark:text-slate-950'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <ArrowDownCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                计划降级
              </button>
              <button
                type="button"
                onClick={() => setDecision((prev) => (prev === 'cancel' ? 'undecided' : 'cancel'))}
                aria-pressed={decision === 'cancel'}
                className={`flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2.5 text-xs font-semibold transition-colors ${
                  decision === 'cancel'
                    ? 'border-rose-600 bg-rose-600 text-white dark:border-rose-500 dark:bg-rose-500 dark:text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                准备关卡
              </button>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              {decision === 'undecided'
                ? '保持「待定」将在窗口期内继续于首页雷达提示复盘。'
                : '保存后将标记本年度已完成复盘，首页不再重复提醒，可随时在卡片页修改。'}
            </p>
          </div>

          {/* Collapsible Retention Offer Form */}
          <div className="rounded-xl border border-slate-200/90 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setOfferExpanded((prev) => !prev)}
              aria-expanded={offerExpanded}
              className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-semibold text-slate-700 transition-colors hover:text-slate-950 dark:text-slate-200 dark:hover:text-white"
            >
              <span className="inline-flex items-center gap-1.5">
                {offerExpanded ? (
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                )}
                <Gift className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-400" aria-hidden="true" />
                记录 Retention Offer（可选）
              </span>
              {offerSummary.trim().length > 0 && (
                <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                  已填写
                </span>
              )}
            </button>

            {offerExpanded && (
              <div className="space-y-3 border-t border-slate-200/80 p-3.5 dark:border-slate-800">
                <div>
                  <label
                    htmlFor="retention-summary-input"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Offer 说明
                  </label>
                  <input
                    id="retention-summary-input"
                    type="text"
                    placeholder="例：3 个月刷 $3,000 给 30k pts"
                    value={offerSummary}
                    onChange={(e) => {
                      setOfferSummary(e.target.value);
                      if (error) setError(null);
                    }}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 outline-none transition-colors focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300 sm:text-xs"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="retention-bonus-input"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      折算估值（$，可选）
                    </label>
                    <input
                      id="retention-bonus-input"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="1"
                      placeholder="300"
                      value={offerBonusValue}
                      onChange={(e) => {
                        setOfferBonusValue(e.target.value);
                        if (error) setError(null);
                      }}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base font-medium text-slate-900 tabular-nums outline-none transition-colors focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300 sm:text-xs"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="retention-minspend-input"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      消费门槛（$，可选）
                    </label>
                    <input
                      id="retention-minspend-input"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="1"
                      placeholder="3000"
                      value={offerMinSpend}
                      onChange={(e) => {
                        setOfferMinSpend(e.target.value);
                        if (error) setError(null);
                      }}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base font-medium text-slate-900 tabular-nums outline-none transition-colors focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300 sm:text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="retention-deadline-input"
                    className="flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    <CalendarDays className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    消费截止日期（可选）
                  </label>
                  <input
                    id="retention-deadline-input"
                    type="date"
                    value={offerDeadline}
                    onChange={(e) => {
                      setOfferDeadline(e.target.value);
                      if (error) setError(null);
                    }}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base font-medium text-slate-900 tabular-nums outline-none transition-colors focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300 sm:text-xs"
                  />
                </div>

                {liveBonus > 0 && (
                  <p className="rounded-lg bg-indigo-50/80 px-2.5 py-1.5 text-[11px] font-medium text-indigo-800 tabular-nums dark:bg-indigo-950/50 dark:text-indigo-200">
                    计入 Retention 估值 +{formatMoney(liveBonus)} 后，年度净收益为{' '}
                    <strong>
                      {liveNetWithRetention >= 0 ? '+' : ''}
                      {formatMoney(liveNetWithRetention)}
                    </strong>
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Note */}
          <div>
            <label
              htmlFor="renewal-note-input"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              复盘备注（可选）
            </label>
            <textarea
              id="renewal-note-input"
              rows={2}
              placeholder="记录客服沟通情况、降级目标卡或次年打算…"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="mt-1 w-full resize-none rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 outline-none transition-colors focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300 sm:text-xs"
            />
          </div>

          {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}

          {/* Footer Buttons */}
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              取消
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              保存体检记录
            </button>
          </div>
        </form>

        {/* Historical Reviews & Retention Log */}
        {history.length > 0 && (
          <section className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-800">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
              <History className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <span>历年续费与 Retention 记录（{history.length}）</span>
            </div>
            <div className="mt-2.5 space-y-2">
              {history.map((rev) => (
                <div
                  key={rev.id}
                  className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/40"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-slate-900 tabular-nums dark:text-white">
                        {rev.cycleYear} 年
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${getRenewalDecisionBadgeClass(
                          rev.decision,
                        )}`}
                      >
                        {formatRenewalDecisionLabel(rev.decision)}
                      </span>
                      <span className="text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                        年费 {formatMoney(rev.annualFee)}
                      </span>
                    </div>
                    {onDeleteReview && (
                      <button
                        type="button"
                        onClick={() => onDeleteReview(card.id, rev.id)}
                        title="删除此条记录"
                        aria-label={`删除 ${rev.cycleYear} 年续费记录`}
                        className="rounded-md p-1 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  {rev.retentionOffer && (
                    <div className="mt-1.5 rounded-lg bg-indigo-50/70 px-2.5 py-1.5 text-[11px] text-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-200">
                      <span className="font-semibold">Retention：</span>
                      {rev.retentionOffer.summary}
                      {(rev.retentionOffer.bonusValue !== undefined ||
                        rev.retentionOffer.minSpend !== undefined ||
                        rev.retentionOffer.deadline) && (
                        <span className="ml-1 text-indigo-700 tabular-nums dark:text-indigo-300">
                          (
                          {[
                            rev.retentionOffer.bonusValue !== undefined
                              ? `估值 ${formatMoney(rev.retentionOffer.bonusValue)}`
                              : null,
                            rev.retentionOffer.minSpend !== undefined
                              ? `门槛 ${formatMoney(rev.retentionOffer.minSpend)}`
                              : null,
                            rev.retentionOffer.deadline
                              ? `截止 ${rev.retentionOffer.deadline}`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                          )
                        </span>
                      )}
                    </div>
                  )}

                  {rev.note && (
                    <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
                      {rev.note}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
