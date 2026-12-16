import { useEffect, useState, type FormEvent } from 'react';
import { Check, X } from 'lucide-react';
import { CARD_COLOR_SWATCHES } from '../data/cardPresets';
import { getDaysInMonth } from '../engine/cycleEngine';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import type { CardUpdatePatch } from '../store/useAppStore';
import type { Card } from '../types/models';

interface CardEditorModalProps {
  card: Card | null;
  onClose: () => void;
  onSave: (cardId: string, patch: CardUpdatePatch) => void;
}

const MONTHS = Array.from({ length: 12 }, (_, idx) => idx + 1);

function parseMonthDay(anniversaryDate: string): { month: number; day: number } {
  const parts = anniversaryDate.split('-');
  const month = Number(parts[0]);
  const day = Number(parts[1]);
  if (Number.isInteger(month) && month >= 1 && month <= 12 && Number.isInteger(day) && day >= 1) {
    const maxDay = getDaysInMonth(2024, month);
    return { month, day: Math.min(day, maxDay) };
  }
  return { month: 1, day: 1 };
}

function formatMonthDay(month: number, day: number): string {
  return `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function CardEditorModal({ card, onClose, onSave }: CardEditorModalProps) {
  const [name, setName] = useState('');
  const [issuer, setIssuer] = useState('');
  const [nickname, setNickname] = useState('');
  const [annualFee, setAnnualFee] = useState('0');
  const [annMonth, setAnnMonth] = useState(1);
  const [annDay, setAnnDay] = useState(1);
  const [color, setColor] = useState('#334155');
  const [error, setError] = useState<string | null>(null);

  useBodyScrollLock(Boolean(card));

  useEffect(() => {
    if (!card) return;
    setName(card.name);
    setIssuer(card.issuer);
    setNickname(card.nickname);
    setAnnualFee(String(card.annualFee));
    const parsed = parseMonthDay(card.anniversaryDate);
    setAnnMonth(parsed.month);
    setAnnDay(parsed.day);
    setColor(card.color);
    setError(null);
  }, [card]);

  useEffect(() => {
    if (!card) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [card, onClose]);

  if (!card) {
    return null;
  }

  const maxDayForMonth = getDaysInMonth(2024, annMonth);
  const effectiveDay = Math.min(annDay, maxDayForMonth);
  const dayOptions = Array.from({ length: maxDayForMonth }, (_, idx) => idx + 1);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('请输入卡片名称');
      return;
    }
    const parsedFee = Number(annualFee);
    if (!Number.isFinite(parsedFee) || parsedFee < 0) {
      setError('年费必须为大于等于 0 的数字');
      return;
    }
    onSave(card.id, {
      name: trimmedName,
      issuer: issuer.trim() || '未填写发卡行',
      nickname: nickname.trim(),
      annualFee: parsedFee,
      anniversaryDate: formatMonthDay(annMonth, effectiveDay),
      color,
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="card-editor-title"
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
        <div className="flex items-center justify-between gap-3">
          <h2
            id="card-editor-title"
            className="text-base font-semibold text-slate-900 dark:text-white"
          >
            编辑卡片信息
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭弹窗"
            className="-mr-1.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 active:scale-95 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label
                htmlFor="edit-card-name"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                卡片名称 <span className="text-rose-500">*</span>
              </label>
              <input
                id="edit-card-name"
                type="text"
                maxLength={60}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="例如：Amex Platinum"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300 sm:text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="edit-card-issuer"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                发卡行
              </label>
              <input
                id="edit-card-issuer"
                type="text"
                maxLength={40}
                value={issuer}
                onChange={(e) => setIssuer(e.target.value)}
                placeholder="例如：American Express"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300 sm:text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="edit-card-nickname"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                别名 / 后四位
              </label>
              <input
                id="edit-card-nickname"
                type="text"
                maxLength={30}
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="例如：白金卡 #1 / 尾号 0001"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300 sm:text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="edit-card-fee"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                年费（USD）
              </label>
              <input
                id="edit-card-fee"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                value={annualFee}
                onChange={(e) => {
                  setAnnualFee(e.target.value);
                  if (error) setError(null);
                }}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base font-medium text-slate-900 tabular-nums outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300 sm:text-sm"
              />
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                开卡纪念日（MM-DD）
              </span>
              <div className="mt-1 grid grid-cols-2 gap-1.5">
                <select
                  aria-label="纪念日月份"
                  value={annMonth}
                  onChange={(e) => {
                    const nextMonth = Number(e.target.value);
                    setAnnMonth(nextMonth);
                    const nextMax = getDaysInMonth(2024, nextMonth);
                    if (annDay > nextMax) {
                      setAnnDay(nextMax);
                    }
                  }}
                  className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-base text-slate-900 outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white sm:text-sm"
                >
                  {MONTHS.map((m) => (
                    <option key={m} value={m}>
                      {m} 月
                    </option>
                  ))}
                </select>
                <select
                  aria-label="纪念日日期"
                  value={effectiveDay}
                  onChange={(e) => setAnnDay(Number(e.target.value))}
                  className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-base text-slate-900 outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white sm:text-sm"
                >
                  {dayOptions.map((d) => (
                    <option key={d} value={d}>
                      {d} 日
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <p className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
            修改开卡纪念日后，该卡名下所有「持卡年」周期福利及首页雷达倒计时将立即联动重算。
          </p>

          {/* Color Swatches */}
          <div>
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              卡面主题色
            </span>
            <div className="mt-2 flex flex-wrap gap-2">
              {CARD_COLOR_SWATCHES.map((swatch) => {
                const selected = color.toLowerCase() === swatch.hex.toLowerCase();
                return (
                  <button
                    key={swatch.hex}
                    type="button"
                    title={swatch.name}
                    aria-label={`选择颜色 ${swatch.name}`}
                    onClick={() => setColor(swatch.hex)}
                    className={`flex h-7 w-7 items-center justify-center rounded-full transition-transform ${
                      selected
                        ? 'scale-110 ring-2 ring-slate-900 ring-offset-2 dark:ring-white dark:ring-offset-slate-900'
                        : 'hover:scale-105'
                    }`}
                    style={{ backgroundColor: swatch.hex }}
                  >
                    {selected && <Check className="h-3.5 w-3.5 text-white" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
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
              保存修改
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
