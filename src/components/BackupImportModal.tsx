import { useEffect } from 'react';
import { FileCheck2, X } from 'lucide-react';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import type { AppDataSummary } from '../storage/backupValidator';
import { formatTimestamp } from '../utils/formatters';

interface BackupImportModalProps {
  open: boolean;
  incomingSummary: AppDataSummary | null;
  currentSummary: AppDataSummary;
  sourceLabel?: string;
  migrated?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function BackupImportModal({
  open,
  incomingSummary,
  currentSummary,
  sourceLabel,
  migrated = false,
  onConfirm,
  onCancel,
}: BackupImportModalProps) {
  useBodyScrollLock(open && Boolean(incomingSummary));

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onCancel]);

  if (!open || !incomingSummary) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="backup-import-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onCancel();
        }
      }}
    >
      <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-2xl border border-slate-200 bg-white px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-2xl sm:p-5">
        <div
          aria-hidden="true"
          className="mx-auto mb-3 h-1 w-9 rounded-full bg-slate-300 dark:bg-slate-700 sm:hidden"
        />
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
            <FileCheck2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <h2
              id="backup-import-title"
              className="text-base font-semibold text-slate-900 dark:text-white"
            >
              确认恢复备份数据
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {sourceLabel ? `来源：${sourceLabel} · ` : ''}Schema 校验已通过
              {migrated ? '（已自动迁移至最新 Schema）' : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="关闭弹窗"
            className="-mr-1.5 -mt-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 active:scale-95 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Incoming Backup Summary */}
        <div className="mt-4 rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3.5 dark:border-emerald-900/60 dark:bg-emerald-950/20">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
              即将导入的数据摘要
            </span>
            <span className="text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              Schema v{incomingSummary.schemaVersion}
            </span>
          </div>

          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-white/90 px-2 py-2 dark:bg-slate-900/80">
              <p className="text-lg font-bold text-slate-900 tabular-nums dark:text-white">
                {incomingSummary.cardCount}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                张卡
                {incomingSummary.archivedCardCount > 0
                  ? `（含 ${incomingSummary.archivedCardCount} 归档）`
                  : ''}
              </p>
            </div>
            <div className="rounded-lg bg-white/90 px-2 py-2 dark:bg-slate-900/80">
              <p className="text-lg font-bold text-slate-900 tabular-nums dark:text-white">
                {incomingSummary.benefitCount}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">条福利</p>
            </div>
            <div className="rounded-lg bg-white/90 px-2 py-2 dark:bg-slate-900/80">
              <p className="text-lg font-bold text-slate-900 tabular-nums dark:text-white">
                {incomingSummary.voucherCount}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">张卡券</p>
            </div>
          </div>

          <p className="mt-2.5 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
            含 {incomingSummary.benefitRecordCount} 条核销记录 · 修改时间：
            {formatTimestamp(incomingSummary.lastModified)}
          </p>
        </div>

        {/* Current Local Data Warning */}
        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
          <p className="font-medium text-slate-700 dark:text-slate-200">
            导入将覆盖当前本地数据（不会修改你的 Gist 凭证）：
          </p>
          <p className="mt-0.5 tabular-nums text-slate-500 dark:text-slate-400">
            当前本地共有 {currentSummary.cardCount} 张卡、{currentSummary.benefitCount} 条福利、
            {currentSummary.voucherCount} 张卡券。
          </p>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            取消
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
          >
            确认覆盖本地数据
          </button>
        </div>
      </div>
    </div>
  );
}
