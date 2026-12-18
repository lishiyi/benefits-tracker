import { useEffect } from 'react';
import { Undo2, X } from 'lucide-react';

export interface UndoToastItem {
  id: number;
  message: string;
  onUndo: () => void;
}

export interface UndoToastProps {
  toast: UndoToastItem | null;
  durationMs?: number;
  onDismiss: () => void;
}

export const DEFAULT_UNDO_TOAST_DURATION_MS = 4000;

export function UndoToast({
  toast,
  durationMs = DEFAULT_UNDO_TOAST_DURATION_MS,
  onDismiss,
}: UndoToastProps) {
  useEffect(() => {
    if (!toast) {
      return;
    }
    const timerId = window.setTimeout(() => {
      onDismiss();
    }, durationMs);
    return () => {
      window.clearTimeout(timerId);
    };
  }, [toast, durationMs, onDismiss]);

  if (!toast) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-40 flex justify-center md:inset-x-auto md:bottom-6 md:left-1/2 md:w-auto md:min-w-[320px] md:max-w-md md:-translate-x-1/2"
    >
      <div className="touch-chrome pointer-events-auto flex w-full items-center justify-between gap-2 rounded-2xl bg-slate-900/95 py-1.5 pl-3.5 pr-1.5 text-white shadow-lg ring-1 ring-white/10 backdrop-blur-md transition-all dark:bg-slate-800/95 dark:text-slate-50 dark:ring-slate-700">
        <p className="min-w-0 flex-1 truncate text-xs font-medium sm:text-sm">
          {toast.message}
        </p>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => {
              toast.onUndo();
              onDismiss();
            }}
            className="inline-flex min-h-9 items-center gap-1 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 transition-all hover:bg-white/25 active:scale-95 dark:bg-slate-700/90 dark:text-emerald-300 dark:hover:bg-slate-600"
          >
            <Undo2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            撤销
          </button>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="关闭提示"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-white/10 hover:text-white active:scale-95"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
