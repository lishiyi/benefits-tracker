import { useEffect } from 'react';
import {
  AlertTriangle,
  CloudDownload,
  CloudUpload,
  HardDrive,
  Cloud,
  X,
} from 'lucide-react';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import type { SyncConflictEvaluation } from '../sync/syncCommon';
import { formatTimestamp } from '../utils/formatters';

interface SyncConflictModalProps {
  open: boolean;
  conflict: SyncConflictEvaluation | null;
  providerLabel?: string;
  busy?: boolean;
  onUseRemote: () => void;
  onForcePushLocal: () => void;
  onCancel: () => void;
}

function getConflictHeadline(conflict: SyncConflictEvaluation, providerLabel?: string): string {
  const remoteName = providerLabel ? `云端（${providerLabel}）` : '云端';
  switch (conflict.reason) {
    case 'remote-newer':
      return `检测到${remoteName}有更新的修改，已拦截推送以防丢失云端数据。`;
    case 'local-newer':
      return '检测到当前设备有更新的修改，已拦截拉取以防丢失本地数据。';
    case 'diverged-same-timestamp':
      return '本地与云端时间戳相同，但数据内容存在差异，请手动选择保留哪一端。';
    case 'diverged-both-modified':
      return `本地与${remoteName}相对上次同步基线均有修改，为避免覆盖任一端变更，请手动选择保留哪一端。`;
    case 'empty-local-overwrite':
      return `当前本地数据为空，而${remoteName}仍存有数据，已拦截空数据覆盖，请确认保留哪一端。`;
    case 'uninitialized-divergence':
      return `本地与${remoteName}均存在不同的非空数据且尚无共同同步基线，为避免静默覆盖，请手动选择保留哪一端。`;
    case 'local-changed-during-pull':
      return '云端拉取期间本地数据发生了新修改，已拦截自动覆盖，请手动确认保留哪一端。';
    case 'invalid-timestamp':
      return '无法比较两端时间戳，为避免误覆盖，请手动选择同步方向。';
    default:
      return '检测到双端数据冲突，请主动选择覆盖方向。';
  }
}

export function SyncConflictModal({
  open,
  conflict,
  providerLabel,
  busy = false,
  onUseRemote,
  onForcePushLocal,
  onCancel,
}: SyncConflictModalProps) {
  useBodyScrollLock(open && Boolean(conflict));

  useEffect(() => {
    if (!open || busy) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, busy, onCancel]);

  if (!open || !conflict) {
    return null;
  }

  const { localSummary, remoteSummary, reason, isLocalEmpty, isRemoteEmpty } = conflict;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="sync-conflict-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) {
          onCancel();
        }
      }}
    >
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-2xl border border-slate-200 bg-white px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-2xl sm:p-5">
        <div
          aria-hidden="true"
          className="mx-auto mb-3 h-1 w-9 rounded-full bg-slate-300 dark:bg-slate-700 sm:hidden"
        />
        {/* Header */}
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <h2
              id="sync-conflict-title"
              className="text-base font-semibold text-slate-900 dark:text-white"
            >
              同步冲突确认
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {getConflictHeadline(conflict, providerLabel)}
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="关闭弹窗"
            className="-mr-1.5 -mt-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 active:scale-95 disabled:opacity-40 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Side-by-side comparison */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {/* Local card */}
          <div
            className={`rounded-xl border p-3.5 ${
              reason === 'local-newer'
                ? 'border-amber-300 bg-amber-50/40 dark:border-amber-800/70 dark:bg-amber-950/20'
                : 'border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-800/40'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white">
                <HardDrive className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                本地数据
              </span>
              {reason === 'local-newer' && (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-900/70 dark:text-amber-200">
                  较新
                </span>
              )}
            </div>

            <p className="mt-1.5 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              {formatTimestamp(localSummary.lastModified)}
            </p>

            <dl className="mt-3 space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <dt className="text-slate-500 dark:text-slate-400">信用卡</dt>
                <dd className="font-semibold text-slate-900 tabular-nums dark:text-white">
                  {localSummary.cardCount} 张
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-500 dark:text-slate-400">周期福利</dt>
                <dd className="font-semibold text-slate-900 tabular-nums dark:text-white">
                  {localSummary.benefitCount} 条
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-500 dark:text-slate-400">核销记录</dt>
                <dd className="font-semibold text-slate-900 tabular-nums dark:text-white">
                  {localSummary.benefitRecordCount} 条
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-500 dark:text-slate-400">卡券</dt>
                <dd className="font-semibold text-slate-900 tabular-nums dark:text-white">
                  {localSummary.voucherCount} 张
                </dd>
              </div>
            </dl>

            {isLocalEmpty && (
              <p className="mt-2.5 rounded-lg bg-slate-200/70 px-2 py-1 text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                提示：当前本地数据为空
              </p>
            )}
          </div>

          {/* Remote card */}
          <div
            className={`rounded-xl border p-3.5 ${
              reason === 'remote-newer' || reason === 'empty-local-overwrite'
                ? 'border-amber-300 bg-amber-50/40 dark:border-amber-800/70 dark:bg-amber-950/20'
                : 'border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-800/40'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white">
                <Cloud className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                {providerLabel ? `云端 · ${providerLabel}` : '云端数据'}
              </span>
              {reason === 'remote-newer' && (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-900/70 dark:text-amber-200">
                  较新
                </span>
              )}
              {reason === 'empty-local-overwrite' && (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-900/70 dark:text-amber-200">
                  含云端数据
                </span>
              )}
            </div>

            <p className="mt-1.5 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              {formatTimestamp(remoteSummary.lastModified)}
            </p>

            <dl className="mt-3 space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <dt className="text-slate-500 dark:text-slate-400">信用卡</dt>
                <dd className="font-semibold text-slate-900 tabular-nums dark:text-white">
                  {remoteSummary.cardCount} 张
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-500 dark:text-slate-400">周期福利</dt>
                <dd className="font-semibold text-slate-900 tabular-nums dark:text-white">
                  {remoteSummary.benefitCount} 条
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-500 dark:text-slate-400">核销记录</dt>
                <dd className="font-semibold text-slate-900 tabular-nums dark:text-white">
                  {remoteSummary.benefitRecordCount} 条
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-500 dark:text-slate-400">卡券</dt>
                <dd className="font-semibold text-slate-900 tabular-nums dark:text-white">
                  {remoteSummary.voucherCount} 张
                </dd>
              </div>
            </dl>

            {isRemoteEmpty && (
              <p className="mt-2.5 rounded-lg bg-slate-200/70 px-2 py-1 text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                提示：云端数据为空
              </p>
            )}
          </div>
        </div>

        {/* Decision Buttons */}
        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
          >
            取消
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={onForcePushLocal}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300 dark:hover:bg-rose-950"
          >
            <CloudUpload className="h-3.5 w-3.5" aria-hidden="true" />
            用本地强制覆盖云端
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={onUseRemote}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
          >
            <CloudDownload className="h-3.5 w-3.5" aria-hidden="true" />
            使用云端覆盖本地
          </button>
        </div>
      </div>
    </div>
  );
}
