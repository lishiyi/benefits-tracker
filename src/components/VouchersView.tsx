import { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  History,
  Plus,
  Ticket,
} from 'lucide-react';
import {
  ALL_VOUCHER_TYPES,
  buildVoucherWalletSnapshot,
  type VoucherTypeFilter,
} from '../engine/voucherEngine';
import { useAppStore, type VoucherDraft } from '../store/useAppStore';
import type { Voucher } from '../types/models';
import { formatMoney, formatVoucherTypeLabel } from '../utils/formatters';
import { ConfirmDialog } from './ConfirmDialog';
import { VoucherCard } from './VoucherCard';
import { VoucherEditorModal } from './VoucherEditorModal';

export function VouchersView() {
  const {
    data,
    todayIso,
    valuationMode,
    addVoucher,
    updateVoucher,
    deleteVoucher,
    markVoucherUsed,
    restoreVoucher,
  } = useAppStore();

  const [typeFilter, setTypeFilter] = useState<VoucherTypeFilter>('all');
  const [showHistory, setShowHistory] = useState(false);
  const [editorState, setEditorState] = useState<{
    open: boolean;
    voucher: Voucher | null;
  }>({ open: false, voucher: null });
  const [deleteTarget, setDeleteTarget] = useState<Voucher | null>(null);

  const snapshot = useMemo(
    () => buildVoucherWalletSnapshot(data, todayIso, typeFilter, valuationMode),
    [data, todayIso, typeFilter, valuationMode],
  );

  const handleSaveVoucher = (draft: VoucherDraft, existingVoucherId?: string) => {
    if (existingVoucherId) {
      updateVoucher(existingVoucherId, draft);
    } else {
      addVoucher(draft);
    }
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    deleteVoucher(deleteTarget.id);
    setDeleteTarget(null);
  };

  const isHistoryExpanded = showHistory || (snapshot.activeVouchers.length === 0 && snapshot.historyVouchers.length > 0);

  return (
    <div className="space-y-5">
      {/* Header & Summary */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900 sm:px-5">
        <div>
          <h1 className="text-base font-semibold text-slate-900 dark:text-white sm:text-lg">
            卡券钱包
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
            可用 {snapshot.summary.activeCount} 张 ·{' '}
            {valuationMode === 'personal' ? '个人估值合计' : '面值合计'}{' '}
            {formatMoney(snapshot.summary.activeTotalValue)}
            {snapshot.summary.urgentCount > 0 && (
              <span className="ml-1.5 font-semibold text-rose-600 dark:text-rose-400">
                · {snapshot.summary.urgentCount} 张 7 天内到期
              </span>
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setEditorState({ open: true, voucher: null })}
          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200 sm:text-sm"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          新增卡券
        </button>
      </section>

      {/* Type Filter Chips */}
      {snapshot.summary.totalCount > 0 && (
        <section
          aria-label="按类型筛选卡券"
          className="touch-chrome no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap"
        >
          <button
            type="button"
            onClick={() => setTypeFilter('all')}
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition-all active:scale-[0.98] ${
              typeFilter === 'all'
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <span>全部</span>
            <span className="tabular-nums opacity-75">{snapshot.summary.totalCount}</span>
          </button>

          {ALL_VOUCHER_TYPES.map((type) => {
            const count = snapshot.summary.countsByType[type];
            const selected = typeFilter === type;
            return (
              <button
                key={type}
                type="button"
                onClick={() => setTypeFilter(type)}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition-all active:scale-[0.98] ${
                  selected
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <span>{formatVoucherTypeLabel(type)}</span>
                {count > 0 && <span className="tabular-nums opacity-75">{count}</span>}
              </button>
            );
          })}
        </section>
      )}

      {/* Main Active Vouchers List or Empty States */}
      {snapshot.summary.totalCount === 0 ? (
        <section className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center dark:border-slate-700 dark:bg-slate-900">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <Ticket className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-slate-900 dark:text-white">
            卡券钱包空空如也
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400 sm:text-sm">
            把酒店免费房券 (FNC)、航司电子代金券、礼品卡和优惠券集中收进这里，按到期天数自动倒计时提醒。
          </p>
          <div className="mt-6">
            <button
              type="button"
              onClick={() => setEditorState({ open: true, voucher: null })}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-xs transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              添加第一张卡券
            </button>
          </div>
        </section>
      ) : snapshot.activeVouchers.length === 0 ? (
        <section className="rounded-2xl border border-slate-200 bg-white px-5 py-8 text-center dark:border-slate-800 dark:bg-slate-900">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
            {typeFilter === 'all'
              ? '当前没有待使用的有效卡券'
              : `「${formatVoucherTypeLabel(typeFilter)}」分类下暂无待使用卡券`}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {snapshot.historyVouchers.length > 0
              ? '已使用或已过期的卡券已归入下方历史区。'
              : '点击右上角「新增卡券」记录新的电子凭证。'}
          </p>
        </section>
      ) : (
        <section aria-label="可用卡券列表" className="space-y-3">
          <div className="flex items-center justify-between px-0.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              待使用 · 按到期日升序
            </h2>
            <span className="text-xs text-slate-400 tabular-nums dark:text-slate-500">
              {snapshot.activeVouchers.length} 张
            </span>
          </div>

          <div className="space-y-3">
            {snapshot.activeVouchers.map((item) => (
              <VoucherCard
                key={item.voucher.id}
                item={item}
                valuationMode={valuationMode}
                onEdit={(voucher) => setEditorState({ open: true, voucher })}
                onDelete={setDeleteTarget}
                onMarkUsed={markVoucherUsed}
                onRestore={restoreVoucher}
              />
            ))}
          </div>
        </section>
      )}

      {/* History Section (Used & Expired) */}
      {snapshot.historyVouchers.length > 0 && (
        <section
          aria-label="历史卡券"
          className="rounded-2xl border border-slate-200 bg-white/70 dark:border-slate-800 dark:bg-slate-900/50"
        >
          <button
            type="button"
            onClick={() => setShowHistory((prev) => !prev)}
            aria-expanded={isHistoryExpanded}
            className="touch-chrome flex w-full items-center justify-between px-4 py-3 text-left text-sm font-medium text-slate-600 transition-colors hover:text-slate-900 active:opacity-80 dark:text-slate-300 dark:hover:text-white"
          >
            <span className="inline-flex items-center gap-2">
              {isHistoryExpanded ? (
                <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
              )}
              <History className="h-4 w-4 text-slate-400" aria-hidden="true" />
              <span>历史记录（已使用 / 已过期）</span>
            </span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600 tabular-nums dark:bg-slate-800 dark:text-slate-300">
              {snapshot.historyVouchers.length} 张
            </span>
          </button>

          {isHistoryExpanded && (
            <div className="space-y-3 border-t border-slate-200/80 p-3.5 dark:border-slate-800 sm:p-4">
              {snapshot.historyVouchers.map((item) => (
                <VoucherCard
                  key={item.voucher.id}
                  item={item}
                  onEdit={(voucher) => setEditorState({ open: true, voucher })}
                  onDelete={setDeleteTarget}
                  onMarkUsed={markVoucherUsed}
                  onRestore={restoreVoucher}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {/* Voucher Editor Modal */}
      <VoucherEditorModal
        open={editorState.open}
        voucher={editorState.voucher}
        cards={data.cards}
        onClose={() => setEditorState({ open: false, voucher: null })}
        onSave={handleSaveVoucher}
      />

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        open={deleteTarget !== null}
        title={deleteTarget ? `删除卡券「${deleteTarget.title}」？` : ''}
        description="删除后将永久移除该卡券及其券码与备注信息，且无法撤销。"
        confirmLabel="确认删除"
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
