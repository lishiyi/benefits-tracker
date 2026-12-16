import { Eye, EyeOff } from 'lucide-react';
import type { RadarStatusFilter } from '../engine/dashboardEngine';
import type { Card } from '../types/models';
import {
  BENEFIT_CATEGORY_MAP,
  type BenefitCategoryKey,
} from '../utils/benefitCategories';

export type RadarGroupBy = 'urgency' | 'category';

interface RadarFilterBarProps {
  cards: Card[];
  selectedCardId: string;
  onCardChange: (cardId: string) => void;
  statusFilter: RadarStatusFilter;
  onStatusChange: (status: RadarStatusFilter) => void;
  availableCategories: readonly BenefitCategoryKey[];
  selectedCategory: string;
  onCategoryChange: (category: string) => void;
  groupBy: RadarGroupBy;
  onGroupByChange: (groupBy: RadarGroupBy) => void;
  hideZeroValued?: boolean;
  onToggleHideZeroValued?: () => void;
  zeroValuedCount?: number;
  pendingCreditCount?: number;
  overduePendingCount?: number;
}

const STATUS_OPTIONS: readonly { value: RadarStatusFilter; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'available', label: '待用' },
  { value: 'pending-credit', label: '待到账' },
  { value: 'completed', label: '已用完' },
] as const;

const GROUP_BY_OPTIONS: readonly { value: RadarGroupBy; label: string }[] = [
  { value: 'urgency', label: '按到期' },
  { value: 'category', label: '按类型' },
] as const;

export function RadarFilterBar({
  cards,
  selectedCardId,
  onCardChange,
  statusFilter,
  onStatusChange,
  availableCategories,
  selectedCategory,
  onCategoryChange,
  groupBy,
  onGroupByChange,
  hideZeroValued = false,
  onToggleHideZeroValued,
  zeroValuedCount = 0,
  pendingCreditCount = 0,
  overduePendingCount = 0,
}: RadarFilterBarProps) {
  const renderStatusControl = (fullWidth: boolean) => (
    <div
      role="group"
      aria-label="按状态筛选"
      className={
        fullWidth
          ? 'grid w-full grid-cols-4 rounded-xl border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-900'
          : 'inline-flex shrink-0 rounded-xl border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-900'
      }
    >
      {STATUS_OPTIONS.map((option) => {
        const isActive = statusFilter === option.value;
        const isPendingTab = option.value === 'pending-credit';
        const showCountBadge = isPendingTab && pendingCreditCount > 0;
        const hasOverdueAlert = isPendingTab && overduePendingCount > 0;

        return (
          <button
            key={option.value}
            type="button"
            onClick={() => onStatusChange(option.value)}
            className={`inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg font-medium transition-all active:scale-[0.98] ${
              fullWidth ? 'min-h-9 px-1.5 py-1.5 text-xs' : 'px-3 py-1 text-xs'
            } ${
              isActive
                ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <span>{option.label}</span>
            {showCountBadge && (
              <span
                className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0 text-[10px] font-semibold leading-4 tabular-nums ${
                  hasOverdueAlert
                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300'
                    : 'bg-sky-100 text-sky-700 dark:bg-sky-950/80 dark:text-sky-300'
                }`}
              >
                {hasOverdueAlert && (
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 rounded-full bg-amber-500"
                  />
                )}
                {pendingCreditCount}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );

  const renderGroupByControl = (mobileSizing: boolean) => (
    <div
      role="group"
      aria-label="列表分组方式"
      className="inline-flex shrink-0 rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-900"
    >
      {GROUP_BY_OPTIONS.map((option) => {
        const isActive = groupBy === option.value;
        return (
          <button
            key={option.value}
            type="button"
            onClick={() => onGroupByChange(option.value)}
            className={`whitespace-nowrap rounded-md font-medium transition-all active:scale-[0.98] ${
              mobileSizing ? 'min-h-8 px-2.5 py-1 text-xs' : 'px-2.5 py-0.5 text-xs'
            } ${
              isActive
                ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );

  const renderCategoryStrip = (withRightFade: boolean) => (
    <div className="relative min-w-0 flex-1">
      <div
        role="group"
        aria-label="按类型筛选"
        className={`no-scrollbar flex min-w-0 items-center gap-1.5 overflow-x-auto py-0.5 ${
          withRightFade ? 'pr-6' : ''
        }`}
      >
        <button
          type="button"
          onClick={() => onCategoryChange('all')}
          className={`shrink-0 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium transition-all active:scale-[0.98] ${
            selectedCategory === 'all'
              ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
              : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
          }`}
        >
          全部类型
        </button>

        {onToggleHideZeroValued && zeroValuedCount > 0 && (
          <button
            type="button"
            onClick={onToggleHideZeroValued}
            aria-pressed={hideZeroValued}
            title={hideZeroValued ? '点击显示个人估值为 $0 的项目' : '点击隐藏个人估值为 $0 的项目'}
            className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium tabular-nums transition-all active:scale-[0.98] ${
              hideZeroValued
                ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-800/80 dark:bg-indigo-950/60 dark:text-indigo-300'
                : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
            }`}
          >
            {hideZeroValued ? (
              <EyeOff className="h-3 w-3 shrink-0" aria-hidden="true" />
            ) : (
              <Eye className="h-3 w-3 shrink-0" aria-hidden="true" />
            )}
            <span>
              {hideZeroValued ? `已隐藏 $0 (${zeroValuedCount})` : `隐藏 $0 (${zeroValuedCount})`}
            </span>
          </button>
        )}

        {availableCategories.map((catKey) => {
          const meta = BENEFIT_CATEGORY_MAP[catKey];
          const Icon = meta.icon;
          const isSelected = selectedCategory === catKey;
          return (
            <button
              key={catKey}
              type="button"
              onClick={() => onCategoryChange(isSelected ? 'all' : catKey)}
              className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium transition-all active:scale-[0.98] ${
                isSelected
                  ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{meta.label}</span>
            </button>
          );
        })}
      </div>
      {withRightFade && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-slate-50 to-transparent dark:from-slate-950"
        />
      )}
    </div>
  );

  return (
    <div className="touch-chrome space-y-1.5 sm:space-y-2">
      {/* Mobile Layout (< sm): 3 balanced rows tailored for 375px screens */}
      <div className="space-y-1.5 sm:hidden">
        {/* Mobile Row 1: Full-width Status Segmented Control */}
        {renderStatusControl(true)}

        {/* Mobile Row 2: Card Select (16px, flex-1) + Group-By Toggle */}
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <select
              aria-label="按卡片筛选"
              value={selectedCardId}
              onChange={(e) => onCardChange(e.target.value)}
              className="h-9 w-full min-w-0 truncate rounded-lg border border-slate-200 bg-white px-2.5 text-base font-medium text-slate-700 shadow-2xs transition-colors focus:border-slate-400 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:focus:border-slate-500"
            >
              <option value="all">全部卡片</option>
              {cards.map((card) => (
                <option key={card.id} value={card.id}>
                  {card.name}
                </option>
              ))}
            </select>
          </div>
          {renderGroupByControl(true)}
        </div>

        {/* Mobile Row 3: Scrollable Category Strip with subtle right fade */}
        {renderCategoryStrip(true)}
      </div>

      {/* Desktop Layout (sm+): Compact 2 rows */}
      <div className="hidden space-y-2 sm:block">
        {/* Desktop Row 1: Card Filter Pills + Status Segmented Control */}
        <div className="flex items-center justify-between gap-2">
          <div
            role="group"
            aria-label="按卡片筛选"
            className="no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pb-0.5"
          >
            <button
              type="button"
              onClick={() => onCardChange('all')}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                selectedCardId === 'all'
                  ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              全部卡片
            </button>

            {cards.map((card) => {
              const isSelected = selectedCardId === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => onCardChange(card.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                    isSelected
                      ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: card.color }}
                  />
                  <span className="max-w-[140px] truncate">{card.name}</span>
                </button>
              );
            })}
          </div>

          {renderStatusControl(false)}
        </div>

        {/* Desktop Row 2: Category Filter Strip + Group-By Toggle */}
        <div className="flex items-center justify-between gap-2">
          {renderCategoryStrip(false)}
          {renderGroupByControl(false)}
        </div>
      </div>
    </div>
  );
}
