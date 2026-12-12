import type { RadarStatusFilter } from '../engine/dashboardEngine';
import type { Card } from '../types/models';

interface RadarFilterBarProps {
  cards: Card[];
  selectedCardId: string;
  onCardChange: (cardId: string) => void;
  statusFilter: RadarStatusFilter;
  onStatusChange: (status: RadarStatusFilter) => void;
}

const STATUS_OPTIONS: readonly { value: RadarStatusFilter; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'available', label: '待用' },
  { value: 'completed', label: '已用完' },
] as const;

export function RadarFilterBar({
  cards,
  selectedCardId,
  onCardChange,
  statusFilter,
  onStatusChange,
}: RadarFilterBarProps) {
  return (
    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
      {/* Card Filter Pills */}
      <div
        role="group"
        aria-label="按卡片筛选"
        className="flex items-center gap-1.5 overflow-x-auto pb-0.5"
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

      {/* Status Segmented Control */}
      <div
        role="group"
        aria-label="按状态筛选"
        className="inline-flex shrink-0 self-start rounded-xl border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-900 sm:self-auto"
      >
        {STATUS_OPTIONS.map((option) => {
          const isActive = statusFilter === option.value;
          return (
            <button
              key={option.value}
              type="button"
              onClick={() => onStatusChange(option.value)}
              className={`rounded-lg px-3 py-1 text-xs font-medium transition-colors ${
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
    </div>
  );
}
