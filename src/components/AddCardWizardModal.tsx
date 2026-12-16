import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Check,
  CreditCard,
  Info,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import {
  CARD_COLOR_SWATCHES,
  CARD_PRESETS,
  CARD_PRESETS_DISCLAIMER,
  PRESET_BANK_LABELS,
  PRESET_CATEGORY_LABELS,
  type CardPreset,
  type PresetBankGroup,
  type PresetCategory,
} from '../data/cardPresets';
import { resolveCardPresetsForDate } from '../data/rotatingCategories';
import { getDaysInMonth } from '../engine/cycleEngine';
import { shouldAutoFocusModalInput, useBodyScrollLock } from '../hooks/useBodyScrollLock';
import type { BenefitDraft, CardDraft } from '../store/useAppStore';
import { getBenefitCategoryMeta } from '../utils/benefitCategories';
import { formatFrequencyLabel, formatMoney } from '../utils/formatters';

export type WizardMode = 'preset' | 'custom';

interface AddCardWizardModalProps {
  open: boolean;
  initialMode?: WizardMode;
  onClose: () => void;
  onCreateCard: (
    cardDraft: CardDraft,
    benefitDrafts: readonly BenefitDraft[],
    options?: { openBenefitEditorAfter?: boolean },
  ) => void;
}

const MONTHS = Array.from({ length: 12 }, (_, idx) => idx + 1);
const BANK_KEYS: readonly (PresetBankGroup | 'all')[] = [
  'all',
  'amex',
  'chase',
  'citi',
  'capital-one',
];
const CATEGORY_KEYS: readonly (PresetCategory | 'all')[] = [
  'all',
  'travel',
  'hotel',
  'dining',
  'airline',
  'cashback',
];

function formatMonthDay(month: number, day: number): string {
  return `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function AddCardWizardModal({
  open,
  initialMode = 'preset',
  onClose,
  onCreateCard,
}: AddCardWizardModalProps) {
  const today = new Date();
  const defaultMonth = today.getMonth() + 1;
  const defaultDay = today.getDate();

  const [mode, setMode] = useState<WizardMode>(initialMode);

  // Preset mode states
  const [searchQuery, setSearchQuery] = useState('');
  const [bankFilter, setBankFilter] = useState<PresetBankGroup | 'all'>('all');
  const [categoryFilter, setCategoryFilter] = useState<PresetCategory | 'all'>('all');
  const [selectedPreset, setSelectedPreset] = useState<CardPreset | null>(null);
  const [selectedBenefitIds, setSelectedBenefitIds] = useState<Set<string>>(new Set());
  const [presetNickname, setPresetNickname] = useState('');
  const [presetAnnualFee, setPresetAnnualFee] = useState('0');
  const [presetMonth, setPresetMonth] = useState(defaultMonth);
  const [presetDay, setPresetDay] = useState(defaultDay);
  const [presetColor, setPresetColor] = useState('#334155');

  // Custom mode states
  const [customName, setCustomName] = useState('');
  const [customIssuer, setCustomIssuer] = useState('');
  const [customNickname, setCustomNickname] = useState('');
  const [customAnnualFee, setCustomAnnualFee] = useState('0');
  const [customMonth, setCustomMonth] = useState(defaultMonth);
  const [customDay, setCustomDay] = useState(defaultDay);
  const [customColor, setCustomColor] = useState('#334155');

  const [error, setError] = useState<string | null>(null);
  const customNameInputRef = useRef<HTMLInputElement | null>(null);

  useBodyScrollLock(open);

  useEffect(() => {
    if (!open || mode !== 'custom') return;
    if (shouldAutoFocusModalInput()) {
      window.requestAnimationFrame(() => {
        customNameInputRef.current?.focus();
      });
    }
  }, [open, mode]);

  useEffect(() => {
    if (!open) return;
    const now = new Date();
    const m = now.getMonth() + 1;
    const d = now.getDate();
    setMode(initialMode);
    setSearchQuery('');
    setBankFilter('all');
    setCategoryFilter('all');
    setSelectedPreset(null);
    setSelectedBenefitIds(new Set());
    setPresetNickname('');
    setPresetAnnualFee('0');
    setPresetMonth(m);
    setPresetDay(d);
    setPresetColor('#334155');

    setCustomName('');
    setCustomIssuer('');
    setCustomNickname('');
    setCustomAnnualFee('0');
    setCustomMonth(m);
    setCustomDay(d);
    setCustomColor('#334155');
    setError(null);
  }, [open, initialMode]);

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

  const resolvedPresets = useMemo(
    () => (open ? resolveCardPresetsForDate(CARD_PRESETS, new Date()) : CARD_PRESETS),
    [open],
  );

  const filteredPresets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return resolvedPresets.filter((preset) => {
      if (bankFilter !== 'all' && preset.bankGroup !== bankFilter) {
        return false;
      }
      if (categoryFilter !== 'all' && preset.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        preset.name.toLowerCase().includes(q) ||
        preset.issuer.toLowerCase().includes(q) ||
        preset.tagline.toLowerCase().includes(q) ||
        preset.benefits.some((b) => b.title.toLowerCase().includes(q))
      );
    });
  }, [resolvedPresets, searchQuery, bankFilter, categoryFilter]);

  if (!open) {
    return null;
  }

  const handleSelectPreset = (preset: CardPreset) => {
    setSelectedPreset(preset);
    setSelectedBenefitIds(new Set(preset.benefits.map((b) => b.id)));
    setPresetNickname('');
    setPresetAnnualFee(String(preset.annualFee));
    setPresetColor(preset.color);
    setError(null);
  };

  const handleToggleBenefitId = (benefitId: string) => {
    setSelectedBenefitIds((prev) => {
      const next = new Set(prev);
      if (next.has(benefitId)) {
        next.delete(benefitId);
      } else {
        next.add(benefitId);
      }
      return next;
    });
  };

  const handleImportPreset = (event: FormEvent) => {
    event.preventDefault();
    if (!selectedPreset) return;
    const parsedFee = Number(presetAnnualFee);
    if (!Number.isFinite(parsedFee) || parsedFee < 0) {
      setError('年费必须为大于等于 0 的数字');
      return;
    }

    const maxDay = getDaysInMonth(2024, presetMonth);
    const safeDay = Math.min(presetDay, maxDay);

    const dismissedPresetBenefitIds = selectedPreset.benefits
      .filter((b) => !selectedBenefitIds.has(b.id))
      .map((b) => b.id);

    const cardDraft: CardDraft = {
      name: selectedPreset.name,
      issuer: selectedPreset.issuer,
      nickname: presetNickname.trim(),
      annualFee: parsedFee,
      anniversaryDate: formatMonthDay(presetMonth, safeDay),
      color: presetColor,
      presetId: selectedPreset.id,
      ...(dismissedPresetBenefitIds.length > 0 ? { dismissedPresetBenefitIds } : {}),
    };

    const benefitDrafts: BenefitDraft[] = selectedPreset.benefits
      .filter((b) => selectedBenefitIds.has(b.id))
      .map((b) => ({
        title: b.title,
        category: b.category,
        amount: b.amount,
        currency: b.currency,
        frequency: b.frequency,
        presetNotes: b.notes,
        presetBenefitId: b.id,
      }));

    onCreateCard(cardDraft, benefitDrafts);
    onClose();
  };

  const submitCustomCard = (openBenefitEditorAfter: boolean) => {
    const trimmedName = customName.trim();
    if (!trimmedName) {
      setError('请输入卡片名称');
      return;
    }
    const parsedFee = Number(customAnnualFee);
    if (!Number.isFinite(parsedFee) || parsedFee < 0) {
      setError('年费必须为大于等于 0 的数字');
      return;
    }

    const maxDay = getDaysInMonth(2024, customMonth);
    const safeDay = Math.min(customDay, maxDay);

    onCreateCard(
      {
        name: trimmedName,
        issuer: customIssuer.trim() || '自定义发卡行',
        nickname: customNickname.trim(),
        annualFee: parsedFee,
        anniversaryDate: formatMonthDay(customMonth, safeDay),
        color: customColor,
      },
      [],
      { openBenefitEditorAfter },
    );
    onClose();
  };

  const presetMaxDay = getDaysInMonth(2024, presetMonth);
  const presetEffectiveDay = Math.min(presetDay, presetMaxDay);
  const presetDayOptions = Array.from({ length: presetMaxDay }, (_, idx) => idx + 1);

  const customMaxDay = getDaysInMonth(2024, customMonth);
  const customEffectiveDay = Math.min(customDay, customMaxDay);
  const customDayOptions = Array.from({ length: customMaxDay }, (_, idx) => idx + 1);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-card-wizard-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-2xl">
        {/* Modal Header */}
        <div className="border-b border-slate-200 px-5 pt-3 pb-4 dark:border-slate-800 sm:py-4">
          <div
            aria-hidden="true"
            className="mx-auto mb-3 h-1 w-9 rounded-full bg-slate-300 dark:bg-slate-700 sm:hidden"
          />
          <div className="flex items-center justify-between gap-3">
            <h2
              id="add-card-wizard-title"
              className="text-base font-semibold text-slate-900 dark:text-white"
            >
              新增信用卡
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

          {/* Mode Switcher */}
          <div className="mt-3 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => {
                setMode('preset');
                setError(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                mode === 'preset'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              从预设模板导入
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('custom');
                setError(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                mode === 'custom'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
              完全自定义
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4">
          {mode === 'preset' ? (
            !selectedPreset ? (
              /* Step 1: Browse & Search Presets */
              <div className="space-y-3.5">
                <div className="flex items-center gap-2 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
                  <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{CARD_PRESETS_DISCLAIMER}</span>
                </div>

                {/* Search Input */}
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="搜索卡名、发卡行或福利关键词（如 Amex、Uber、酒店）..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-base text-slate-900 outline-none transition-colors focus:border-slate-900 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300 sm:text-sm"
                  />
                </div>

                {/* Bank Filter Chips */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap gap-1.5">
                    {BANK_KEYS.map((bank) => {
                      const active = bankFilter === bank;
                      return (
                        <button
                          key={bank}
                          type="button"
                          onClick={() => setBankFilter(bank)}
                          className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                            active
                              ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                          }`}
                        >
                          {PRESET_BANK_LABELS[bank]}
                        </button>
                      );
                    })}
                  </div>

                  {/* Category Filter Chips */}
                  <div className="flex flex-wrap gap-1.5">
                    {CATEGORY_KEYS.map((cat) => {
                      const active = categoryFilter === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setCategoryFilter(cat)}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                            active
                              ? 'bg-slate-700 text-white dark:bg-slate-300 dark:text-slate-900'
                              : 'bg-slate-100/80 text-slate-600 hover:bg-slate-200 dark:bg-slate-800/70 dark:text-slate-400 dark:hover:bg-slate-700'
                          }`}
                        >
                          {PRESET_CATEGORY_LABELS[cat]}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Preset Grid */}
                {filteredPresets.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    未找到匹配的预设卡，可切换至「完全自定义」手动录入。
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {filteredPresets.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleSelectPreset(preset)}
                        className="group relative flex flex-col justify-between overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 text-left transition-all hover:border-slate-400 hover:shadow-xs dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-600"
                      >
                        <div
                          aria-hidden="true"
                          className="absolute inset-x-0 top-0 h-1"
                          style={{ backgroundColor: preset.color }}
                        />
                        <div className="pt-0.5">
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-sm font-semibold text-slate-900 group-hover:text-slate-950 dark:text-white">
                              {preset.name}
                            </span>
                            <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700 tabular-nums dark:bg-slate-800 dark:text-slate-200">
                              {preset.annualFee === 0 ? '免年费' : `${formatMoney(preset.annualFee)}/年`}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {preset.issuer} · {preset.tagline}
                          </p>
                        </div>

                        <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                          <span>
                            {preset.benefits.length > 0
                              ? `内置 ${preset.benefits.length} 项周期福利`
                              : '无固定报销（可自定义）'}
                          </span>
                          <span className="font-medium text-slate-800 dark:text-slate-200">
                            选择并配置 →
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              /* Step 2: Configure Selected Preset & Benefit Checklist */
              <form id="preset-import-form" onSubmit={handleImportPreset} className="space-y-4">
                <button
                  type="button"
                  onClick={() => setSelectedPreset(null)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  返回重选预设卡
                </button>

                {/* Mini Card Preview Banner */}
                <div
                  className="relative overflow-hidden rounded-xl p-4 text-white shadow-xs"
                  style={{
                    background: `linear-gradient(135deg, ${presetColor} 0%, #0f172a 100%)`,
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-medium text-white/75">
                        {selectedPreset.issuer}
                      </p>
                      <h3 className="mt-0.5 text-base font-semibold">
                        {selectedPreset.name}
                        {presetNickname.trim() ? ` · ${presetNickname.trim()}` : ''}
                      </h3>
                    </div>
                    <span className="rounded-lg bg-white/15 px-2 py-1 text-xs font-semibold tabular-nums backdrop-blur-xs">
                      年费 {formatMoney(Number(presetAnnualFee) || 0)}
                    </span>
                  </div>
                </div>

                {/* Card Details */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="preset-nickname"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      别名 / 后四位（区分多持）
                    </label>
                    <input
                      id="preset-nickname"
                      type="text"
                      maxLength={30}
                      value={presetNickname}
                      onChange={(e) => setPresetNickname(e.target.value)}
                      placeholder="例如：白金卡 #1 或 尾号 0001"
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300 sm:text-sm"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="preset-fee"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      年费（USD，可修改）
                    </label>
                    <input
                      id="preset-fee"
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min="0"
                      value={presetAnnualFee}
                      onChange={(e) => {
                        setPresetAnnualFee(e.target.value);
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
                        value={presetMonth}
                        onChange={(e) => {
                          const nextM = Number(e.target.value);
                          setPresetMonth(nextM);
                          const maxD = getDaysInMonth(2024, nextM);
                          if (presetDay > maxD) setPresetDay(maxD);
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
                        value={presetEffectiveDay}
                        onChange={(e) => setPresetDay(Number(e.target.value))}
                        className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-base text-slate-900 outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white sm:text-sm"
                      >
                        {presetDayOptions.map((d) => (
                          <option key={d} value={d}>
                            {d} 日
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      卡面主题色
                    </span>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {CARD_COLOR_SWATCHES.map((swatch) => {
                        const active = presetColor.toLowerCase() === swatch.hex.toLowerCase();
                        return (
                          <button
                            key={swatch.hex}
                            type="button"
                            title={swatch.name}
                            onClick={() => setPresetColor(swatch.hex)}
                            className={`flex h-6 w-6 items-center justify-center rounded-full transition-transform ${
                              active
                                ? 'scale-110 ring-2 ring-slate-900 ring-offset-1 dark:ring-white dark:ring-offset-slate-900'
                                : 'hover:scale-105'
                            }`}
                            style={{ backgroundColor: swatch.hex }}
                          >
                            {active && <Check className="h-3 w-3 text-white" aria-hidden="true" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Benefit Checklist */}
                <div>
                  {selectedPreset.benefits.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-3.5 py-3 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-300">
                      该卡为日常返现卡，暂无固定周期报销额度；导入后可随时在「卡片」页手动添加自定义福利或商家 Offer。
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                          勾选需要保留的福利项（{selectedBenefitIds.size} /{' '}
                          {selectedPreset.benefits.length}）
                        </span>
                        <div className="flex items-center gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedBenefitIds(
                                new Set(selectedPreset.benefits.map((b) => b.id)),
                              )
                            }
                            className="font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                          >
                            全选
                          </button>
                          <span className="text-slate-300 dark:text-slate-700">|</span>
                          <button
                            type="button"
                            onClick={() => setSelectedBenefitIds(new Set())}
                            className="font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                          >
                            清空
                          </button>
                        </div>
                      </div>

                      <div className="mt-2 space-y-1.5">
                        {selectedPreset.benefits.map((benefit) => {
                          const checked = selectedBenefitIds.has(benefit.id);
                          const categoryMeta = getBenefitCategoryMeta(benefit.category);
                          const CategoryIcon = categoryMeta.icon;
                          return (
                            <label
                              key={benefit.id}
                              className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 transition-colors ${
                                checked
                                  ? 'border-slate-300 bg-slate-50/90 dark:border-slate-700 dark:bg-slate-800/60'
                                  : 'border-slate-200/70 bg-white opacity-60 hover:opacity-85 dark:border-slate-800 dark:bg-slate-900'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => handleToggleBenefitId(benefit.id)}
                                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900 dark:border-slate-600 dark:bg-slate-800"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="text-xs font-semibold text-slate-900 dark:text-white">
                                    {benefit.title}
                                  </span>
                                  <span className="shrink-0 text-xs font-bold text-slate-900 tabular-nums dark:text-white">
                                    {formatMoney(benefit.amount, benefit.currency)}
                                  </span>
                                </div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                                  <span className="rounded bg-slate-200/70 px-1.5 py-0.2 font-medium text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                                    {formatFrequencyLabel(benefit.frequency)}
                                  </span>
                                  <span
                                    className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.2 font-medium ${categoryMeta.badgeClass}`}
                                  >
                                    <CategoryIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                                    {categoryMeta.label}
                                  </span>
                                  {benefit.notes && <span className="truncate">{benefit.notes}</span>}
                                </div>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </>
                  )}
                  <p className="mt-2 text-[11px] text-slate-400 dark:text-slate-500">
                    {CARD_PRESETS_DISCLAIMER}
                  </p>
                </div>

                {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
              </form>
            )
          ) : (
            /* Mode B: Fully Custom Card */
            <form
              id="custom-card-form"
              onSubmit={(e) => {
                e.preventDefault();
                submitCustomCard(false);
              }}
              className="space-y-4"
            >
              {/* Live Mini Card Preview */}
              <div
                className="relative overflow-hidden rounded-xl p-4 text-white shadow-xs"
                style={{
                  background: `linear-gradient(135deg, ${customColor} 0%, #0f172a 100%)`,
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-medium text-white/75">
                      {customIssuer.trim() || '发卡行'}
                    </p>
                    <h3 className="mt-0.5 text-base font-semibold">
                      {customName.trim() || '自定义信用卡'}
                      {customNickname.trim() ? ` · ${customNickname.trim()}` : ''}
                    </h3>
                  </div>
                  <span className="rounded-lg bg-white/15 px-2 py-1 text-xs font-semibold tabular-nums backdrop-blur-xs">
                    年费 {formatMoney(Number(customAnnualFee) || 0)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="custom-card-name"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    卡片名称 <span className="text-rose-500">*</span>
                  </label>
                  <input
                    ref={customNameInputRef}
                    id="custom-card-name"
                    type="text"
                    maxLength={60}
                    value={customName}
                    onChange={(e) => {
                      setCustomName(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="例如：My Travel Rewards Card"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300 sm:text-sm"
                  />
                </div>

                <div>
                  <label
                    htmlFor="custom-card-issuer"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    发卡行
                  </label>
                  <input
                    id="custom-card-issuer"
                    type="text"
                    maxLength={40}
                    value={customIssuer}
                    onChange={(e) => setCustomIssuer(e.target.value)}
                    placeholder="例如：Chase / Citi / 招商银行"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300 sm:text-sm"
                  />
                </div>

                <div>
                  <label
                    htmlFor="custom-card-nickname"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    别名 / 后四位
                  </label>
                  <input
                    id="custom-card-nickname"
                    type="text"
                    maxLength={30}
                    value={customNickname}
                    onChange={(e) => setCustomNickname(e.target.value)}
                    placeholder="例如：尾号 0000"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300 sm:text-sm"
                  />
                </div>

                <div>
                  <label
                    htmlFor="custom-card-fee"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    年费（USD）
                  </label>
                  <input
                    id="custom-card-fee"
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    value={customAnnualFee}
                    onChange={(e) => {
                      setCustomAnnualFee(e.target.value);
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
                      value={customMonth}
                      onChange={(e) => {
                        const nextM = Number(e.target.value);
                        setCustomMonth(nextM);
                        const maxD = getDaysInMonth(2024, nextM);
                        if (customDay > maxD) setCustomDay(maxD);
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
                      value={customEffectiveDay}
                      onChange={(e) => setCustomDay(Number(e.target.value))}
                      className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-base text-slate-900 outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white sm:text-sm"
                    >
                      {customDayOptions.map((d) => (
                        <option key={d} value={d}>
                          {d} 日
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  卡面主题色
                </span>
                <div className="mt-2 flex flex-wrap gap-2">
                  {CARD_COLOR_SWATCHES.map((swatch) => {
                    const active = customColor.toLowerCase() === swatch.hex.toLowerCase();
                    return (
                      <button
                        key={swatch.hex}
                        type="button"
                        title={swatch.name}
                        aria-label={`选择颜色 ${swatch.name}`}
                        onClick={() => setCustomColor(swatch.hex)}
                        className={`flex h-7 w-7 items-center justify-center rounded-full transition-transform ${
                          active
                            ? 'scale-110 ring-2 ring-slate-900 ring-offset-2 dark:ring-white dark:ring-offset-slate-900'
                            : 'hover:scale-105'
                        }`}
                        style={{ backgroundColor: swatch.hex }}
                      >
                        {active && <Check className="h-3.5 w-3.5 text-white" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
            </form>
          )}
        </div>

        {/* Modal Footer */}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50/70 px-5 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] dark:border-slate-800 dark:bg-slate-900/80 sm:py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            取消
          </button>

          {mode === 'preset' && selectedPreset && (
            <button
              type="submit"
              form="preset-import-form"
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              {selectedBenefitIds.size > 0
                ? `一键导入（含 ${selectedBenefitIds.size} 项福利）`
                : '一键导入卡片'}
            </button>
          )}

          {mode === 'custom' && (
            <>
              <button
                type="button"
                onClick={() => submitCustomCard(true)}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                创建并添加福利
              </button>
              <button
                type="submit"
                form="custom-card-form"
                className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
              >
                创建卡片
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
