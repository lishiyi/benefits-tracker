import { useEffect, useMemo, useState } from 'react';
import { CalendarPlus, CheckCircle2, Download, Info, X } from 'lucide-react';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { useAppStore } from '../store/useAppStore';
import {
  DEFAULT_ICS_EXPORT_OPTIONS,
  buildIcsFilename,
  downloadIcsFile,
  generateIcsContent,
  previewIcsEvents,
  type IcsExportOptions,
} from '../utils/icsExporter';

interface IcsExportPanelProps {
  /** Compact spacing when rendered inside a modal. */
  compact?: boolean;
  /** Optional callback invoked right after triggering a successful `.ics` download. */
  onDownloaded?: (eventCount: number, filename: string) => void;
}

export function IcsExportPanel({ compact = false, onDownloaded }: IcsExportPanelProps) {
  const { data } = useAppStore();
  const [options, setOptions] = useState<IcsExportOptions>(DEFAULT_ICS_EXPORT_OPTIONS);
  const [downloadNotice, setDownloadNotice] = useState<string | null>(null);

  // Preview with all categories enabled so each checkbox shows how many events it contributes.
  const fullCategoryCounts = useMemo(
    () =>
      previewIcsEvents(data, {
        ...options,
        includeVouchers: true,
        includeAnnualFees: true,
        includeMonthlyWrapUp: true,
        includeQuarterly: true,
      }).counts,
    [data, options.ignoreZeroPersonalValue, options.monthlyHorizonMonths],
  );

  const selectedPreview = useMemo(() => previewIcsEvents(data, options), [data, options]);

  const toggleOption = (
    key:
      | 'includeVouchers'
      | 'includeAnnualFees'
      | 'includeMonthlyWrapUp'
      | 'includeQuarterly'
      | 'ignoreZeroPersonalValue',
  ) => {
    setOptions((prev) => ({ ...prev, [key]: !prev[key] }));
    if (downloadNotice) setDownloadNotice(null);
  };

  const handleHorizonChange = (months: 6 | 12) => {
    setOptions((prev) => ({ ...prev, monthlyHorizonMonths: months }));
    if (downloadNotice) setDownloadNotice(null);
  };

  const handleDownload = async () => {
    if (selectedPreview.totalCount === 0) {
      return;
    }
    const now = new Date();
    const filename = buildIcsFilename(now);
    const content = generateIcsContent(data, options, now);
    const result = await downloadIcsFile(content, filename);
    if (result.method === 'cancelled') {
      setDownloadNotice(null);
      return;
    }
    setDownloadNotice(
      result.method === 'share'
        ? `已通过系统分享导出 ${filename}（共 ${selectedPreview.totalCount} 条日历提醒），可在分享菜单选择「添加到日历」或「存储到文件」。`
        : `已生成并下载 ${filename}（共 ${selectedPreview.totalCount} 条日历提醒）。`,
    );
    onDownloaded?.(selectedPreview.totalCount, filename);
  };

  const categories: ReadonlyArray<{
    key: 'includeVouchers' | 'includeAnnualFees' | 'includeMonthlyWrapUp' | 'includeQuarterly';
    label: string;
    description: string;
    count: number;
  }> = [
    {
      key: 'includeVouchers',
      label: '卡券到期提醒',
      description: '未核销且未过期卡券，提前 14 天与 3 天提醒（含面值、券码与备注）',
      count: fullCategoryCounts.vouchers,
    },
    {
      key: 'includeAnnualFees',
      label: '年费续费与退费截止日',
      description: '未来 12 个月年费前 30 天、周年日当日与后 28 天退费窗口',
      count: fullCategoryCounts.annualFees,
    },
    {
      key: 'includeMonthlyWrapUp',
      label: '月度福利扫尾日',
      description: `未来 ${options.monthlyHorizonMonths} 个月每月 25 日汇总提醒，附当月待核销清单`,
      count: fullCategoryCounts.monthlyWrapUp,
    },
    {
      key: 'includeQuarterly',
      label: '季度福利 / 5% 轮换提醒',
      description: '未来 4 个季度末前 10 天扫尾提醒，含 5% 轮换卡季度激活提醒',
      count: fullCategoryCounts.quarterly,
    },
  ];

  return (
    <div className={compact ? 'space-y-3' : 'space-y-3.5'}>
      {/* 4 Reminder Category Checkboxes */}
      <div className="space-y-2">
        {categories.map((item) => {
          const checked = options[item.key];
          return (
            <label
              key={item.key}
              className={`flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2.5 transition-colors ${
                checked
                  ? 'border-slate-300 bg-slate-50/80 dark:border-slate-700 dark:bg-slate-800/60'
                  : 'border-slate-200/80 bg-white hover:bg-slate-50/60 dark:border-slate-800 dark:bg-slate-950/40 dark:hover:bg-slate-800/30'
              }`}
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={() => toggleOption(item.key)}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-slate-900 focus:ring-slate-400 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                    {item.label}
                  </span>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums ${
                      checked && item.count > 0
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                    }`}
                  >
                    {item.count} 条
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                  {item.description}
                </p>

                {item.key === 'includeMonthlyWrapUp' && checked && (
                  <div
                    className="mt-2 inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900"
                    onClick={(e) => e.preventDefault()}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        handleHorizonChange(6);
                      }}
                      className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                        options.monthlyHorizonMonths === 6
                          ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                      }`}
                    >
                      未来 6 个月
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        handleHorizonChange(12);
                      }}
                      className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                        options.monthlyHorizonMonths === 12
                          ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                      }`}
                    >
                      未来 12 个月
                    </button>
                  </div>
                )}
              </div>
            </label>
          );
        })}
      </div>

      {/* Ignore $0 Personal Value Toggle */}
      <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/50">
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-900 dark:text-white">
            忽略个人估值为 $0 的福利
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            自动跳过估值为 $0 的周期福利与卡券，避免无关提醒打扰日历
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={options.ignoreZeroPersonalValue}
          aria-label="忽略个人估值为 $0 的福利"
          onClick={() => toggleOption('ignoreZeroPersonalValue')}
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
            options.ignoreZeroPersonalValue
              ? 'bg-emerald-600 dark:bg-emerald-500'
              : 'bg-slate-300 dark:bg-slate-700'
          }`}
        >
          <span
            className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow-xs transition-transform ${
              options.ignoreZeroPersonalValue ? 'translate-x-5.5' : 'translate-x-0.5'
            }`}
          />
        </button>
      </div>

      {/* Live Preview + Download Action */}
      <div className="flex flex-col gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/80 px-3.5 py-3 dark:border-slate-800 dark:bg-slate-800/40 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 text-xs text-slate-600 dark:text-slate-300">
          <span>即将导出共 </span>
          <strong className="text-sm font-bold text-slate-900 tabular-nums dark:text-white">
            {selectedPreview.totalCount}
          </strong>
          <span> 条日历事件</span>
          {selectedPreview.totalCount === 0 && (
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              当前选项下暂无可导出的未来提醒节点
            </p>
          )}
        </div>

        <button
          type="button"
          disabled={selectedPreview.totalCount === 0}
          onClick={() => void handleDownload()}
          className="inline-flex w-full shrink-0 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white transition-all hover:bg-slate-800 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200 sm:w-auto sm:py-2 sm:text-sm"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          下载 .ics 日历文件
        </button>
      </div>

      {/* Download Confirmation Banner */}
      {downloadNotice && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-300"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="leading-relaxed">{downloadNotice}</p>
        </div>
      )}

      {/* Usage Tip */}
      <div className="flex items-start gap-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
        <p>
          iPhone / Mac 点击下载文件可直接导入 Apple 日历；Android / 桌面端可导入 Google
          Calendar（重复导入会自动更新既有提醒，不会产生重复条目）。
        </p>
      </div>
    </div>
  );
}

interface IcsExportModalProps {
  open: boolean;
  onClose: () => void;
}

export function IcsExportModal({ open, onClose }: IcsExportModalProps) {
  useBodyScrollLock(open);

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

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ics-export-modal-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-2xl border border-slate-200 bg-white px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-2xl sm:p-5">
        <div
          aria-hidden="true"
          className="mx-auto mb-3 h-1 w-9 rounded-full bg-slate-300 dark:bg-slate-700 sm:hidden"
        />
        <div className="mb-4 flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <CalendarPlus className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <h2
              id="ics-export-modal-title"
              className="text-base font-semibold text-slate-900 dark:text-white"
            >
              日历提醒导出（.ics）
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              一键导出关键到期节点到系统日历，借助原生通知不错过福利与年费窗口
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

        <IcsExportPanel compact />
      </div>
    </div>
  );
}
