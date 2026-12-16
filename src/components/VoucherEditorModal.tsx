import { useEffect, useRef, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { formatCalendarDate, parseDateInput } from '../engine/cycleEngine';
import { roundCurrency } from '../engine/valuationEngine';
import { shouldAutoFocusModalInput, useBodyScrollLock } from '../hooks/useBodyScrollLock';
import type { VoucherDraft } from '../store/useAppStore';
import type { Card, Voucher, VoucherType } from '../types/models';
import { formatMoney, formatVoucherTypeLabel } from '../utils/formatters';

interface VoucherEditorModalProps {
  open: boolean;
  voucher: Voucher | null;
  cards: readonly Card[];
  onClose: () => void;
  onSave: (draft: VoucherDraft, existingVoucherId?: string) => void;
}

const VOUCHER_TYPES: readonly VoucherType[] = [
  'fnc',
  'airline-credit',
  'gift-card',
  'coupon',
  'other',
];

const CURRENCY_OPTIONS = ['USD', 'CNY', 'EUR', 'GBP', 'CAD', 'JPY', 'HKD'] as const;

function getOffsetDateIso(daysFromToday: number): string {
  const today = parseDateInput(new Date());
  const shifted = new Date(Date.UTC(today.year, today.month - 1, today.day + daysFromToday));
  return formatCalendarDate({
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  });
}

function getYearEndIso(): string {
  const today = parseDateInput(new Date());
  return `${String(today.year).padStart(4, '0')}-12-31`;
}

export function VoucherEditorModal({
  open,
  voucher,
  cards,
  onClose,
  onSave,
}: VoucherEditorModalProps) {
  const [title, setTitle] = useState('');
  const [type, setType] = useState<VoucherType>('fnc');
  const [value, setValue] = useState('');
  const [personalValue, setPersonalValue] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [expirationDate, setExpirationDate] = useState('');
  const [cardId, setCardId] = useState('');
  const [code, setCode] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);

  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return;
    if (voucher) {
      setTitle(voucher.title);
      setType(voucher.type);
      setValue(String(voucher.value));
      setPersonalValue(voucher.personalValue !== undefined ? String(voucher.personalValue) : '');
      setCurrency(voucher.currency || 'USD');
      setExpirationDate(voucher.expirationDate);
      setCardId(voucher.cardId ?? '');
      setCode(voucher.code ?? '');
      setNote(voucher.note ?? '');
    } else {
      setTitle('');
      setType('fnc');
      setValue('');
      setPersonalValue('');
      setCurrency('USD');
      setExpirationDate(getOffsetDateIso(90));
      setCardId('');
      setCode('');
      setNote('');
    }
    setError(null);
    if (shouldAutoFocusModalInput()) {
      window.requestAnimationFrame(() => {
        titleInputRef.current?.focus();
      });
    }
  }, [open, voucher]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const activeCards = cards.filter((card) => !card.archived);
  const archivedCards = cards.filter((card) => card.archived);

  const parsedFaceValue = Number(value);
  const hasValidFaceValue =
    value.trim().length > 0 && Number.isFinite(parsedFaceValue) && parsedFaceValue >= 0;
  const trimmedPersonalValue = personalValue.trim();
  const parsedCurrentPersonalValue =
    trimmedPersonalValue.length > 0 ? Number(trimmedPersonalValue) : undefined;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('请输入卡券名称');
      return;
    }

    const parsedValue = Number(value);
    if (!Number.isFinite(parsedValue) || parsedValue < 0) {
      setError('请输入大于等于 0 的有效面值');
      return;
    }

    let resolvedPersonalValue: number | undefined;
    if (trimmedPersonalValue.length > 0) {
      const parsedPv = Number(trimmedPersonalValue);
      if (!Number.isFinite(parsedPv) || parsedPv < 0) {
        setError('个人估值必须是大于等于 0 的数字');
        return;
      }
      resolvedPersonalValue = roundCurrency(parsedPv);
    }

    const trimmedDate = expirationDate.trim();
    try {
      parseDateInput(trimmedDate);
    } catch {
      setError('请选择有效的到期日期（YYYY-MM-DD）');
      return;
    }

    onSave(
      {
        title: trimmedTitle,
        type,
        value: parsedValue,
        personalValue: resolvedPersonalValue,
        currency,
        expirationDate: trimmedDate,
        cardId: cardId || undefined,
        code: code.trim() || undefined,
        note: note.trim() || undefined,
      },
      voucher?.id,
    );
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="voucher-editor-title"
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
          <div>
            <h2
              id="voucher-editor-title"
              className="text-base font-semibold text-slate-900 dark:text-white"
            >
              {voucher ? '编辑卡券' : '新增卡券'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              记录免房券、航司代金券、礼品卡等一次性凭证与到期日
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

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              卡券类型 <span className="text-rose-500">*</span>
            </span>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {VOUCHER_TYPES.map((item) => {
                const selected = type === item;
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setType(item)}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      selected
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                        : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {formatVoucherTypeLabel(item)}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label
              htmlFor="voucher-title-input"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              卡券名称 <span className="text-rose-500">*</span>
            </label>
            <input
              ref={titleInputRef}
              id="voucher-title-input"
              type="text"
              maxLength={80}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (error) setError(null);
              }}
              placeholder="例如：酒店 35k 免费房券 / 航司电子抵用券"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300 sm:text-sm"
            />
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="col-span-2">
              <label
                htmlFor="voucher-value-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                估算 / 票面价值 <span className="text-rose-500">*</span>
              </label>
              <input
                id="voucher-value-input"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                value={value}
                onChange={(e) => {
                  setValue(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="例如：250"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base font-semibold text-slate-900 tabular-nums outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300 sm:text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="voucher-currency-select"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                币种
              </label>
              <select
                id="voucher-currency-select"
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-base text-slate-900 outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white sm:text-sm"
              >
                {CURRENCY_OPTIONS.map((codeOption) => (
                  <option key={codeOption} value={codeOption}>
                    {codeOption}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <label
                htmlFor="voucher-personal-value-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                个人估值（可选）
              </label>
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { label: '0%', value: '0', active: parsedCurrentPersonalValue === 0, disabled: false },
                    {
                      label: '50%',
                      value: hasValidFaceValue ? String(roundCurrency(parsedFaceValue * 0.5)) : '',
                      active:
                        hasValidFaceValue &&
                        parsedFaceValue > 0 &&
                        parsedCurrentPersonalValue === roundCurrency(parsedFaceValue * 0.5),
                      disabled: !hasValidFaceValue || parsedFaceValue <= 0,
                    },
                    {
                      label: '75%',
                      value: hasValidFaceValue ? String(roundCurrency(parsedFaceValue * 0.75)) : '',
                      active:
                        hasValidFaceValue &&
                        parsedFaceValue > 0 &&
                        parsedCurrentPersonalValue === roundCurrency(parsedFaceValue * 0.75),
                      disabled: !hasValidFaceValue || parsedFaceValue <= 0,
                    },
                    {
                      label: '恢复面值',
                      value: '',
                      active: trimmedPersonalValue.length === 0,
                      disabled: false,
                    },
                  ] as const
                ).map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    disabled={preset.disabled}
                    onClick={() => {
                      setPersonalValue(preset.value);
                      if (error) setError(null);
                    }}
                    className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium transition-colors disabled:opacity-40 ${
                      preset.active
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
            <input
              id="voucher-personal-value-input"
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              value={personalValue}
              onChange={(e) => {
                setPersonalValue(e.target.value);
                if (error) setError(null);
              }}
              placeholder={
                hasValidFaceValue
                  ? `默认等于面值 ${formatMoney(parsedFaceValue, currency)}`
                  : '留空则默认等于面值'
              }
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 tabular-nums outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300 sm:text-sm"
            />
          </div>

          <div>
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="voucher-expiration-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                到期日期 <span className="text-rose-500">*</span>
              </label>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setExpirationDate(getOffsetDateIso(30))}
                  className="rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  +30天
                </button>
                <button
                  type="button"
                  onClick={() => setExpirationDate(getOffsetDateIso(90))}
                  className="rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  +90天
                </button>
                <button
                  type="button"
                  onClick={() => setExpirationDate(getYearEndIso())}
                  className="rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  年底
                </button>
              </div>
            </div>
            <input
              id="voucher-expiration-input"
              type="date"
              value={expirationDate}
              onChange={(e) => {
                setExpirationDate(e.target.value);
                if (error) setError(null);
              }}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 tabular-nums outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300 sm:text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="voucher-card-select"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              关联信用卡（可选）
            </label>
            <select
              id="voucher-card-select"
              value={cardId}
              onChange={(e) => setCardId(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white sm:text-sm"
            >
              <option value="">不关联信用卡</option>
              {activeCards.map((card) => (
                <option key={card.id} value={card.id}>
                  {card.name}
                  {card.nickname ? ` · ${card.nickname}` : ''}
                </option>
              ))}
              {archivedCards.length > 0 && (
                <optgroup label="已归档卡片">
                  {archivedCards.map((card) => (
                    <option key={card.id} value={card.id}>
                      {card.name}
                      {card.nickname ? ` · ${card.nickname}` : ''}（已归档）
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>

          <div>
            <label
              htmlFor="voucher-code-input"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              兑换码 / 券号（可选）
            </label>
            <input
              id="voucher-code-input"
              type="text"
              maxLength={80}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="例如：CERT-2026-XXXX"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-base text-slate-900 outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300 sm:text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="voucher-note-input"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              备注（可选）
            </label>
            <input
              id="voucher-note-input"
              type="text"
              maxLength={140}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="例如：需在到期前完成入住，不可延期"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300 sm:text-sm"
            />
          </div>

          {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}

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
              className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
            >
              {voucher ? '保存修改' : '添加卡券'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
