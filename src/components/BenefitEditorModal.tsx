import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { BenefitDraft } from '../store/useAppStore';
import type { Benefit, BenefitFrequency, Card } from '../types/models';
import {
  BENEFIT_CATEGORIES,
  normalizeBenefitCategory,
  type BenefitCategoryKey,
} from '../utils/benefitCategories';

interface BenefitEditorModalProps {
  open: boolean;
  card: Card | null;
  benefit: Benefit | null;
  onClose: () => void;
  onSave: (draft: BenefitDraft, existingBenefitId?: string) => void;
}

const FREQUENCY_OPTIONS: readonly { value: BenefitFrequency; label: string; hint: string }[] = [
  { value: 'monthly', label: '月度（每月重置）', hint: '每月 1 日至月末' },
  { value: 'quarterly', label: '季度（每季重置）', hint: 'Q1–Q4 自然季度' },
  { value: 'semi-annual', label: '半年度（每半年重置）', hint: 'H1 上半年 / H2 下半年' },
  { value: 'annual-calendar', label: '自然年（1月1日重置）', hint: '每年 1/1 – 12/31' },
  { value: 'annual-cardmember', label: '持卡年（按纪念日重置）', hint: '按开卡纪念日计算周期' },
];

const CURRENCY_OPTIONS = ['USD', 'CNY', 'EUR', 'GBP', 'CAD', 'JPY', 'HKD'] as const;

export function BenefitEditorModal({
  open,
  card,
  benefit,
  onClose,
  onSave,
}: BenefitEditorModalProps) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<BenefitCategoryKey>('旅行');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [frequency, setFrequency] = useState<BenefitFrequency>('monthly');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (benefit) {
      setTitle(benefit.title);
      setCategory(normalizeBenefitCategory(benefit.category));
      setAmount(String(benefit.amount));
      setCurrency(benefit.currency || 'USD');
      setFrequency(benefit.frequency);
      setNotes(benefit.notes ?? '');
    } else {
      setTitle('');
      setCategory('旅行');
      setAmount('');
      setCurrency('USD');
      setFrequency('monthly');
      setNotes('');
    }
    setError(null);
  }, [open, benefit]);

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

  if (!open || !card) {
    return null;
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('请输入福利名称');
      return;
    }
    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('请输入大于 0 的单周期额度');
      return;
    }

    onSave(
      {
        title: trimmedTitle,
        category: category.trim() || '其他',
        amount: parsedAmount,
        currency,
        frequency,
        notes: notes.trim() || undefined,
      },
      benefit?.id,
    );
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="benefit-editor-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/45 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {card.name}
              {card.nickname ? ` · ${card.nickname}` : ''}
            </p>
            <h2
              id="benefit-editor-title"
              className="mt-0.5 text-base font-semibold text-slate-900 dark:text-white"
            >
              {benefit ? '编辑周期福利' : '新增周期福利'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭弹窗"
            className="rounded-lg p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label
              htmlFor="benefit-title-input"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              福利名称 <span className="text-rose-500">*</span>
            </label>
            <input
              id="benefit-title-input"
              type="text"
              maxLength={80}
              autoFocus
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (error) setError(null);
              }}
              placeholder="例如：Uber Cash 月度额度"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300"
            />
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="col-span-2">
              <label
                htmlFor="benefit-amount-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                单周期金额 <span className="text-rose-500">*</span>
              </label>
              <input
                id="benefit-amount-input"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="例如：50"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 tabular-nums outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300"
              />
            </div>

            <div>
              <label
                htmlFor="benefit-currency-select"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                币种
              </label>
              <select
                id="benefit-currency-select"
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                {CURRENCY_OPTIONS.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="benefit-frequency-select"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              重置周期
            </label>
            <select
              id="benefit-frequency-select"
              value={frequency}
              onChange={(e) => setFrequency(e.target.value as BenefitFrequency)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              {FREQUENCY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              分类标签
            </span>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {BENEFIT_CATEGORIES.map((meta) => {
                const Icon = meta.icon;
                const active = category === meta.key;
                return (
                  <button
                    key={meta.key}
                    type="button"
                    onClick={() => setCategory(meta.key)}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                      active
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                        : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>{meta.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label
              htmlFor="benefit-notes-input"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              使用说明 / 备注（可选）
            </label>
            <input
              id="benefit-notes-input"
              type="text"
              maxLength={140}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="例如：需提前 Enroll，或限定合作商户"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300"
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
              {benefit ? '保存修改' : '添加福利'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
