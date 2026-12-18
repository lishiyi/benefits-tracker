import { useEffect } from 'react';
import { Check, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import type { ValuationMode } from '../engine/dashboardEngine';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import type { Card } from '../types/models';
import type { RadarGroupBy } from './RadarFilterBar';

export const DEFAULT_RADAR_GROUP_BY: RadarGroupBy = 'urgency';
export const DEFAULT_RADAR_VALUATION_MODE: ValuationMode = 'face';
export const DEFAULT_RADAR_HIDE_ZERO_VALUED = true;

export interface RadarSheetFilterState {
  selectedCardId: string;
  groupBy: RadarGroupBy;
  valuationMode: ValuationMode;
  hideZeroValued: boolean;
}

/**
 * Counts how many mobile sheet options currently deviate from their defaults.
 */
export function countActiveRadarSheetOptions(state: RadarSheetFilterState): number {
  let count = 0;
  if (state.selectedCardId !== 'all') {
    count += 1;
  }
  if (state.groupBy !== DEFAULT_RADAR_GROUP_BY) {
    count += 1;
  }
  if (state.valuationMode !== DEFAULT_RADAR_VALUATION_MODE) {
    count += 1;
  }
  if (state.hideZeroValued !== DEFAULT_RADAR_HIDE_ZERO_VALUED) {
    count += 1;
  }
  return count;
}

export interface RadarFilterSheetProps {
  isOpen: boolean;
  onClose: () => void;
  cards: Card[];
  selectedCardId: string;
  onCardChange: (cardId: string) => void;
  groupBy: RadarGroupBy;
  onGroupByChange: (groupBy: RadarGroupBy) => void;
  valuationMode: ValuationMode;
  onValuationModeChange: (mode: ValuationMode) => void;
  hasCustomValuation?: boolean;
  hideZeroValued: boolean;
  onToggleHideZeroValued: () => void;
  zeroValuedCount?: number;
  onResetDefaults: () => void;
}

export function RadarFilterSheet({
  isOpen,
  onClose,
  cards,
  selectedCardId,
  onCardChange,
  groupBy,
  onGroupByChange,
  valuationMode,
  onValuationModeChange,
  hasCustomValuation = false,
  hideZeroValued,
  onToggleHideZeroValued,
  zeroValuedCount = 0,
  onResetDefaults,
}: RadarFilterSheetProps) {
  useBodyScrollLock(isOpen);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  const activeCount = countActiveRadarSheetOptions({
    selectedCardId,
    groupBy,
    valuationMode,
    hideZeroValued,
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="radar-filter-sheet-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/45 p-0 backdrop-blur-[1px] sm:hidden"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="touch-chrome max-h-[85dvh] w-full overflow-y-auto overscroll-contain rounded-t-2xl border-t border-slate-200 bg-white px-4 pt-2.5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-xl dark:border-slate-800 dark:bg-slate-900">
        {/* iOS Drag Indicator */}
        <div
          aria-hidden="true"
          className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-700"
        />

        {/* Sheet Header */}
        <div className="flex items-center justify-between gap-2 pb-3">
          <div className="flex items-center gap-2">
            <SlidersHorizontal
              className="h-4 w-4 text-slate-600 dark:text-slate-300"
              aria-hidden="true"
            />
            <h2
              id="radar-filter-sheet-title"
              className="text-base font-semibold text-slate-900 dark:text-white"
            >
              筛选与视图
            </h2>
            {activeCount > 0 && (
              <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-slate-900 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-white tabular-nums dark:bg-slate-100 dark:text-slate-900">
                {activeCount}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭筛选与视图"
            className="-mr-1.5 inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 active:scale-95 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-5">
          {/* 1. Filter by Card */}
          <section aria-label="按卡片筛选" className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                按卡片筛选
              </h3>
              {selectedCardId !== 'all' && (
                <button
                  type="button"
                  onClick={() => onCardChange('all')}
                  className="text-xs font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400"
                >
                  显示全部
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => onCardChange('all')}
                aria-pressed={selectedCardId === 'all'}
                className={`inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-all active:scale-[0.98] ${
                  selectedCardId === 'all'
                    ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200'
                }`}
              >
                {selectedCardId === 'all' && (
                  <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>全部卡片</span>
              </button>

              {cards.map((card) => {
                const isSelected = selectedCardId === card.id;
                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => onCardChange(isSelected ? 'all' : card.id)}
                    aria-pressed={isSelected}
                    className={`inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-all active:scale-[0.98] ${
                      isSelected
                        ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: card.color }}
                    />
                    <span className="truncate">
                      {card.name}
                      {card.nickname ? ` · ${card.nickname}` : ''}
                    </span>
                    {isSelected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </section>

          {/* 2. Group By */}
          <section aria-label="列表分组方式" className="space-y-2">
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              列表分组方式
            </h3>
            <div
              role="group"
              aria-label="列表分组方式"
              className="grid grid-cols-2 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-950/70"
            >
              <button
                type="button"
                onClick={() => onGroupByChange('urgency')}
                aria-pressed={groupBy === 'urgency'}
                className={`min-h-10 rounded-lg px-3 py-2 text-xs font-semibold transition-all active:scale-[0.98] ${
                  groupBy === 'urgency'
                    ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                按到期紧迫度
              </button>
              <button
                type="button"
                onClick={() => onGroupByChange('category')}
                aria-pressed={groupBy === 'category'}
                className={`min-h-10 rounded-lg px-3 py-2 text-xs font-semibold transition-all active:scale-[0.98] ${
                  groupBy === 'category'
                    ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                按消费类型
              </button>
            </div>
          </section>

          {/* 3. Valuation Mode */}
          <section aria-label="金额统计口径" className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                金额统计口径
              </h3>
              {valuationMode === 'personal' && (
                <span className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                  {hasCustomValuation ? '按个人心理价值折算' : '尚未自定义，当前等同面值'}
                </span>
              )}
            </div>
            <div
              role="group"
              aria-label="金额统计口径"
              className="grid grid-cols-2 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-950/70"
            >
              <button
                type="button"
                onClick={() => onValuationModeChange('face')}
                aria-pressed={valuationMode === 'face'}
                className={`min-h-10 rounded-lg px-3 py-2 text-xs font-semibold transition-all active:scale-[0.98] ${
                  valuationMode === 'face'
                    ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                面值
              </button>
              <button
                type="button"
                onClick={() => onValuationModeChange('personal')}
                aria-pressed={valuationMode === 'personal'}
                className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-all active:scale-[0.98] ${
                  valuationMode === 'personal'
                    ? 'bg-indigo-600 text-white shadow-2xs dark:bg-indigo-500 dark:text-white'
                    : hasCustomValuation
                      ? 'text-indigo-700 dark:text-indigo-300'
                      : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <span>个人估值</span>
                {hasCustomValuation && valuationMode !== 'personal' && (
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 rounded-full bg-indigo-500 dark:bg-indigo-400"
                  />
                )}
              </button>
            </div>
          </section>

          {/* 4. Display Filter: Hide $0 Valued */}
          <section aria-label="显示过滤" className="space-y-2">
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">显示过滤</h3>
            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/40">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  隐藏 $0 估值项
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {zeroValuedCount > 0
                    ? hideZeroValued
                      ? `当前已隐藏 ${zeroValuedCount} 项个人估值为 $0 的福利`
                      : `当前有 ${zeroValuedCount} 项个人估值为 $0 的福利`
                    : '个人估值为 $0 的福利将自动收起'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={hideZeroValued}
                aria-label="隐藏 $0 估值项"
                onClick={onToggleHideZeroValued}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 dark:focus-visible:ring-slate-500 ${
                  hideZeroValued
                    ? 'bg-indigo-600 dark:bg-indigo-500'
                    : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`inline-block h-6 w-6 rounded-full bg-white shadow-xs transition-transform ${
                    hideZeroValued ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </section>
        </div>

        {/* Sheet Footer */}
        <div className="mt-6 flex items-center gap-2.5 border-t border-slate-100 pt-3.5 dark:border-slate-800">
          <button
            type="button"
            onClick={onResetDefaults}
            disabled={activeCount === 0}
            className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition-all hover:bg-slate-50 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            恢复默认筛选
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-10 flex-1 items-center justify-center rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition-all hover:bg-slate-800 active:scale-[0.98] dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
          >
            完成
          </button>
        </div>
      </div>
    </div>
  );
}
