import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CalendarDays, CheckCircle2, Hourglass, X } from 'lucide-react';
import { formatCalendarDate, parseDateInput } from '../engine/cycleEngine';
import type { BenefitRadarItem } from '../engine/dashboardEngine';
import { shouldAutoFocusModalInput, useBodyScrollLock } from '../hooks/useBodyScrollLock';
import type { BenefitRedemptionStatus } from '../types/models';
import { formatMoney } from '../utils/formatters';

interface PartialRedeemModalProps {
  item: BenefitRadarItem | null;
  onClose: () => void;
  onConfirm: (
    benefitId: string,
    cycleKey: string,
    deltaAmount: number,
    note?: string,
    options?: { status?: BenefitRedemptionStatus; spentDate?: string },
  ) => void;
}

function getTodayIso(): string {
  return formatCalendarDate(parseDateInput(new Date()));
}

export function PartialRedeemModal({ item, onClose, onConfirm }: PartialRedeemModalProps) {
  const [amountInput, setAmountInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [redemptionStatus, setRedemptionStatus] = useState<BenefitRedemptionStatus>('posted');
  const [spentDateInput, setSpentDateInput] = useState<string>(getTodayIso);
  const [error, setError] = useState<string | null>(null);
  const amountInputRef = useRef<HTMLInputElement | null>(null);

  useBodyScrollLock(Boolean(item));

  useEffect(() => {
    if (item) {
      setAmountInput('');
      setNoteInput(item.record?.note ?? '');
      setRedemptionStatus('posted');
      setSpentDateInput(getTodayIso());
      setError(null);
      if (shouldAutoFocusModalInput()) {
        window.requestAnimationFrame(() => {
          amountInputRef.current?.focus();
        });
      }
    }
  }, [item]);

  useEffect(() => {
    if (!item) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [item, onClose]);

  if (!item) {
    return null;
  }

  const parsedDelta = Number(amountInput);
  const validDelta = Number.isFinite(parsedDelta) && parsedDelta > 0 ? parsedDelta : 0;
  const previewPosted =
    Math.round((item.postedAmount + (redemptionStatus === 'posted' ? validDelta : 0)) * 100) / 100;
  const previewPending =
    Math.round((item.pendingAmount + (redemptionStatus === 'pending' ? validDelta : 0)) * 100) / 100;
  const previewUsed = Math.round((previewPosted + previewPending) * 100) / 100;
  const previewPostedPercent =
    item.benefit.amount > 0
      ? Math.min(100, Math.round((previewPosted / item.benefit.amount) * 100))
      : 0;
  const previewTotalPercent =
    item.benefit.amount > 0
      ? Math.min(100, Math.round((previewUsed / item.benefit.amount) * 100))
      : 0;
  const previewPendingPercent = Math.max(0, previewTotalPercent - previewPostedPercent);
  const previewRemaining = Math.max(0, Math.round((item.benefit.amount - previewUsed) * 100) / 100);

  const quickPresets = [10, 25, 50].filter((preset) => preset < item.remainingAmount);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!Number.isFinite(parsedDelta) || parsedDelta <= 0) {
      setError('请输入大于 0 的本次核销金额');
      return;
    }
    const resolvedDate = spentDateInput.trim() || getTodayIso();
    if (redemptionStatus === 'pending') {
      try {
        parseDateInput(resolvedDate);
      } catch {
        setError('请选择有效的消费日期');
        return;
      }
    }
    onConfirm(item.benefit.id, item.cycle.cycleKey, parsedDelta, noteInput, {
      status: redemptionStatus,
      spentDate: redemptionStatus === 'pending' ? resolvedDate : undefined,
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="partial-redeem-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/45 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-2xl border border-slate-200 bg-white px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-2xl sm:p-5">
        <div
          aria-hidden="true"
          className="mx-auto mb-3 h-1 w-9 rounded-full bg-slate-300 dark:bg-slate-700 sm:hidden"
        />
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {item.card.name} · {item.cycle.cycleKey}
            </p>
            <h2
              id="partial-redeem-title"
              className="mt-0.5 truncate text-base font-semibold text-slate-900 dark:text-white"
            >
              部分核销：{item.benefit.title}
            </h2>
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

        {/* Live Progress Preview */}
        <div className="mt-4 rounded-xl border border-slate-200/80 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex flex-wrap items-baseline justify-between gap-1 text-xs">
            <span className="text-slate-600 dark:text-slate-300">
              {previewPending > 0 ? (
                <>
                  已到账{' '}
                  <strong className="font-semibold text-slate-900 tabular-nums dark:text-white">
                    {formatMoney(previewPosted, item.benefit.currency)}
                  </strong>
                  {' · '}待到账{' '}
                  <strong className="font-semibold text-sky-700 tabular-nums dark:text-sky-300">
                    {formatMoney(previewPending, item.benefit.currency)}
                  </strong>
                </>
              ) : (
                <>
                  已用{' '}
                  <strong className="font-semibold text-slate-900 tabular-nums dark:text-white">
                    {formatMoney(previewUsed, item.benefit.currency)}
                  </strong>{' '}
                  / {formatMoney(item.benefit.amount, item.benefit.currency)}
                </>
              )}
            </span>
            <span className="font-medium text-slate-500 tabular-nums dark:text-slate-400">
              {validDelta > 0
                ? `本次 +${formatMoney(validDelta, item.benefit.currency)} · 剩 ${formatMoney(previewRemaining, item.benefit.currency)}`
                : `剩余 ${formatMoney(item.remainingAmount, item.benefit.currency)}`}
            </span>
          </div>
          <div className="mt-2 flex h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
            {previewPostedPercent > 0 && (
              <div
                className={`h-full transition-all duration-200 ${
                  previewPostedPercent >= 100
                    ? 'bg-emerald-500'
                    : 'bg-slate-800 dark:bg-slate-200'
                }`}
                style={{ width: `${previewPostedPercent}%` }}
              />
            )}
            {previewPendingPercent > 0 && (
              <div
                className="h-full bg-sky-400/80 transition-all duration-200 dark:bg-sky-400/70"
                style={{ width: `${previewPendingPercent}%` }}
              />
            )}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {/* Redemption Status Selector */}
          <div>
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              报销到账状态
            </span>
            <div
              role="group"
              aria-label="报销到账状态"
              className="mt-1.5 grid grid-cols-2 gap-2"
            >
              <button
                type="button"
                onClick={() => setRedemptionStatus('posted')}
                aria-pressed={redemptionStatus === 'posted'}
                className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                  redemptionStatus === 'posted'
                    ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                已直接到账
              </button>
              <button
                type="button"
                onClick={() => setRedemptionStatus('pending')}
                aria-pressed={redemptionStatus === 'pending'}
                className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                  redemptionStatus === 'pending'
                    ? 'border-sky-600 bg-sky-600 text-white dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <Hourglass className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                已消费待到账
              </button>
            </div>
            {redemptionStatus === 'pending' && (
              <p className="mt-1.5 text-[11px] text-sky-700 dark:text-sky-300">
                暂不计入年度回本，超过 14 天未确认到账将自动标黄提醒核对账单。
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="partial-amount-input"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              本次花费金额（当前已用 {formatMoney(item.usedAmount, item.benefit.currency)}）
            </label>
            <div className="relative mt-1.5">
              <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm font-medium text-slate-400">
                {item.benefit.currency}
              </span>
              <input
                ref={amountInputRef}
                id="partial-amount-input"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                placeholder={String(item.remainingAmount)}
                value={amountInput}
                onChange={(e) => {
                  setAmountInput(e.target.value);
                  if (error) setError(null);
                }}
                className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-12 pr-3 text-base font-semibold text-slate-900 tabular-nums outline-none transition-colors focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300 sm:text-sm"
              />
            </div>

            {/* Quick Fill Chips */}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {quickPresets.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setAmountInput(String(preset));
                    setError(null);
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 tabular-nums transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  +{formatMoney(preset, item.benefit.currency)}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setAmountInput(String(item.remainingAmount));
                  setError(null);
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 tabular-nums transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                剩余全额 ({formatMoney(item.remainingAmount, item.benefit.currency)})
              </button>
            </div>

            {error && <p className="mt-1.5 text-xs text-rose-600 dark:text-rose-400">{error}</p>}
          </div>

          {redemptionStatus === 'pending' && (
            <div>
              <label
                htmlFor="partial-spent-date-input"
                className="flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                <CalendarDays className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                刷卡消费日期
              </label>
              <input
                id="partial-spent-date-input"
                type="date"
                value={spentDateInput}
                onChange={(e) => {
                  setSpentDateInput(e.target.value);
                  if (error) setError(null);
                }}
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 tabular-nums outline-none transition-colors focus:border-sky-600 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-sky-400 sm:text-sm"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="partial-note-input"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              备注（可选）
            </label>
            <input
              id="partial-note-input"
              type="text"
              maxLength={120}
              placeholder="例如：机场打车、餐厅外卖..."
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 outline-none transition-colors focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300 sm:text-sm"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              取消
            </button>
            <button
              type="submit"
              className={`rounded-xl px-4 py-2 text-sm font-medium transition-colors ${
                redemptionStatus === 'pending'
                  ? 'bg-sky-600 text-white hover:bg-sky-700 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400'
                  : 'bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200'
              }`}
            >
              {redemptionStatus === 'pending' ? '记为待到账' : '确认累加核销'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
