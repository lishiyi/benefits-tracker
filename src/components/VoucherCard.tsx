import { useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  Pencil,
  RotateCcw,
  Ticket,
  Trash2,
} from 'lucide-react';
import {
  getEffectiveVoucherValue,
  hasCustomPersonalValue,
} from '../engine/valuationEngine';
import type { VoucherWalletItem } from '../engine/voucherEngine';
import type { UrgencyLevel, ValuationMode, Voucher, VoucherType } from '../types/models';
import {
  formatCountdownLabel,
  formatMoney,
  formatVoucherTypeLabel,
} from '../utils/formatters';

interface VoucherCardProps {
  item: VoucherWalletItem;
  valuationMode?: ValuationMode;
  onEdit: (voucher: Voucher) => void;
  onDelete: (voucher: Voucher) => void;
  onMarkUsed: (voucherId: string) => void;
  onRestore: (voucherId: string) => void;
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

function getTypeAccentColor(type: VoucherType): string {
  switch (type) {
    case 'fnc':
      return '#0f766e';
    case 'airline-credit':
      return '#1d4ed8';
    case 'gift-card':
      return '#7c3aed';
    case 'coupon':
      return '#d97706';
    case 'other':
      return '#475569';
  }
}

function getTypeBadgeClass(type: VoucherType): string {
  switch (type) {
    case 'fnc':
      return 'bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300';
    case 'airline-credit':
      return 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300';
    case 'gift-card':
      return 'bg-violet-50 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300';
    case 'coupon':
      return 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300';
    case 'other':
      return 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
  }
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy execCommand fallback.
    }
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function VoucherCard({
  item,
  valuationMode = 'face',
  onEdit,
  onDelete,
  onMarkUsed,
  onRestore,
}: VoucherCardProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const { voucher, card, daysRemaining, urgency, effectiveStatus } = item;
  const isActive = effectiveStatus === 'active';
  const isUsed = effectiveStatus === 'used';
  const isExpired = effectiveStatus === 'expired';
  const accentColor = card?.color ?? getTypeAccentColor(voucher.type);
  const effectiveValue = getEffectiveVoucherValue(voucher, valuationMode);
  const personalValueTotal = getEffectiveVoucherValue(voucher, 'personal');
  const hasCustomPv = hasCustomPersonalValue(voucher.value, voucher.personalValue);
  const isZeroPersonal = valuationMode === 'personal' && effectiveValue === 0;

  const handleCopyCode = async () => {
    if (!voucher.code) return;
    const ok = await copyTextToClipboard(voucher.code);
    if (ok) {
      setCopied(true);
    }
  };

  return (
    <article
      className={`relative overflow-hidden rounded-xl border bg-white p-4 transition-colors dark:bg-slate-900 ${
        isActive
          ? 'border-slate-200 shadow-2xs hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700'
          : 'border-slate-200/80 bg-slate-50/75 opacity-85 dark:border-slate-800/80 dark:bg-slate-900/60'
      }`}
    >
      <div
        aria-hidden="true"
        className="absolute inset-y-0 left-0 w-1"
        style={{ backgroundColor: isActive ? accentColor : '#94a3b8' }}
      />

      <div className="space-y-3 pl-2">
        {/* Top Row: Badges + Title + Face Value */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium ${getTypeBadgeClass(voucher.type)}`}
              >
                <Ticket className="h-3 w-3" aria-hidden="true" />
                {formatVoucherTypeLabel(voucher.type)}
              </span>

              {card && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: card.color }}
                  />
                  <span className="truncate">{card.name}</span>
                  {card.nickname && (
                    <span className="text-slate-400 dark:text-slate-500">· {card.nickname}</span>
                  )}
                  {card.archived && (
                    <span className="rounded bg-slate-100 px-1 py-0.5 text-[10px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                      已归档
                    </span>
                  )}
                </span>
              )}

              {isActive && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${getUrgencyBadgeClass(urgency)}`}
                >
                  <Clock className="h-3 w-3" aria-hidden="true" />
                  {formatCountdownLabel(daysRemaining)}
                </span>
              )}

              {isUsed && (
                <span className="inline-flex items-center rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
                  已使用
                </span>
              )}

              {isExpired && (
                <span className="inline-flex items-center rounded-full border border-rose-200/80 bg-rose-50/80 px-2 py-0.5 text-[11px] font-medium text-rose-700 tabular-nums dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-300">
                  {daysRemaining < 0 ? formatCountdownLabel(daysRemaining) : '已过期'}
                </span>
              )}
            </div>

            <h3
              className={`text-sm font-semibold sm:text-base ${
                isUsed || isExpired
                  ? 'text-slate-500 line-through dark:text-slate-400'
                  : 'text-slate-900 dark:text-white'
              }`}
            >
              {voucher.title}
            </h3>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
              <span className="tabular-nums">到期日 {voucher.expirationDate}</span>
              {voucher.note && <span className="break-words">{voucher.note}</span>}
            </div>
          </div>

          <div className="shrink-0 text-right">
            <p
              className={`text-base font-bold tabular-nums ${
                isZeroPersonal
                  ? 'text-slate-400 dark:text-slate-500'
                  : isActive
                    ? 'text-slate-900 dark:text-white'
                    : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {formatMoney(effectiveValue, voucher.currency)}
            </p>
            <p className="text-[11px] text-slate-400 tabular-nums dark:text-slate-500">
              {valuationMode === 'personal'
                ? hasCustomPv
                  ? `面值 ${formatMoney(voucher.value, voucher.currency)}`
                  : '个人估值'
                : hasCustomPv
                  ? `估值 ${formatMoney(personalValueTotal, voucher.currency)}`
                  : '面值'}
            </p>
          </div>
        </div>

        {/* Code Row (when present) + Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          {voucher.code ? (
            <div className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 dark:border-slate-700/80 dark:bg-slate-800/80">
              <span className="text-[11px] text-slate-400 dark:text-slate-500">券码</span>
              <code className="truncate font-mono text-xs font-medium text-slate-800 dark:text-slate-200">
                {voucher.code}
              </code>
              <button
                type="button"
                onClick={handleCopyCode}
                aria-label={`复制兑换码 ${voucher.code}`}
                className={`ml-0.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium transition-colors ${
                  copied
                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                    : 'text-slate-600 hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white'
                }`}
              >
                {copied ? (
                  <>
                    <Check className="h-3 w-3" aria-hidden="true" />
                    已复制
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" aria-hidden="true" />
                    复制
                  </>
                )}
              </button>
            </div>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onEdit(voucher)}
              aria-label={`编辑卡券 ${voucher.title}`}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              编辑
            </button>

            <button
              type="button"
              onClick={() => onDelete(voucher)}
              aria-label={`删除卡券 ${voucher.title}`}
              className="inline-flex items-center justify-center rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            {isActive && (
              <button
                type="button"
                onClick={() => onMarkUsed(voucher.id)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                已使用
              </button>
            )}

            {isUsed && (
              <button
                type="button"
                onClick={() => onRestore(voucher.id)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                撤销
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
