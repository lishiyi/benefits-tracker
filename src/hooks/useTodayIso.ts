import { useEffect, useState } from 'react';
import { getLocalTodayIso } from '../engine/cycleEngine';

export interface TodayIsoTrackerTargets {
  windowTarget?: Pick<Window, 'addEventListener' | 'removeEventListener'> | null;
  documentTarget?:
    | (Pick<Document, 'addEventListener' | 'removeEventListener'> & {
        readonly visibilityState: DocumentVisibilityState;
      })
    | null;
  getNow?: () => Date;
  setTimeoutFn?: typeof globalThis.setTimeout;
  clearTimeoutFn?: typeof globalThis.clearTimeout;
}

/**
 * Computes milliseconds from `now` until `00:00:01` of the next local calendar day.
 * Using local calendar components (`new Date(y, m, d + 1, 0, 0, 1)`) naturally honors DST shifts.
 */
export function msUntilNextLocalMidnight(now: Date = new Date()): number {
  const nextMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    1,
    0,
  );
  return Math.max(1_000, nextMidnight.getTime() - now.getTime());
}

/**
 * Subscribes to local calendar day rollovers via:
 * 1. A scheduled timer targeting the next local midnight (`00:00:01`), rescheduled across days.
 * 2. `document` `visibilitychange` (when transitioning back to `'visible'`).
 * 3. `window` `focus`.
 *
 * Only invokes `onChange` when the local `YYYY-MM-DD` string actually changes.
 * Returns a cleanup function that cancels the timer and detaches all listeners.
 */
export function subscribeTodayIsoChanges(
  initialTodayIso: string,
  onChange: (nextTodayIso: string) => void,
  targets?: TodayIsoTrackerTargets,
): () => void {
  const getNow = targets?.getNow ?? (() => new Date());
  const setTimeoutFn = targets?.setTimeoutFn ?? globalThis.setTimeout;
  const clearTimeoutFn = targets?.clearTimeoutFn ?? globalThis.clearTimeout;
  const win =
    targets && 'windowTarget' in targets
      ? targets.windowTarget
      : typeof window !== 'undefined'
        ? window
        : null;
  const doc =
    targets && 'documentTarget' in targets
      ? targets.documentTarget
      : typeof document !== 'undefined'
        ? document
        : null;

  let currentTodayIso = initialTodayIso;
  let timerId: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  const clearScheduledTimer = () => {
    if (timerId !== undefined) {
      clearTimeoutFn(timerId);
      timerId = undefined;
    }
  };

  const checkAndNotify = () => {
    const nextIso = getLocalTodayIso(getNow());
    if (nextIso !== currentTodayIso) {
      currentTodayIso = nextIso;
      onChange(nextIso);
    }
  };

  const scheduleNextMidnight = () => {
    if (disposed) {
      return;
    }
    clearScheduledTimer();
    const delayMs = msUntilNextLocalMidnight(getNow());
    timerId = setTimeoutFn(() => {
      timerId = undefined;
      if (disposed) {
        return;
      }
      checkAndNotify();
      scheduleNextMidnight();
    }, delayMs);
  };

  const handleResume = () => {
    if (disposed) {
      return;
    }
    checkAndNotify();
    scheduleNextMidnight();
  };

  const handleVisibilityChange = () => {
    if (!doc || doc.visibilityState === 'visible') {
      handleResume();
    }
  };

  scheduleNextMidnight();
  doc?.addEventListener('visibilitychange', handleVisibilityChange);
  win?.addEventListener('focus', handleResume);

  return () => {
    disposed = true;
    clearScheduledTimer();
    doc?.removeEventListener('visibilitychange', handleVisibilityChange);
    win?.removeEventListener('focus', handleResume);
  };
}

/**
 * Reactive React hook returning the current local calendar date (`YYYY-MM-DD`).
 * Automatically updates when crossing local midnight or resuming from background/sleep,
 * without causing unnecessary re-renders when the calendar day has not changed.
 */
export function useTodayIso(): string {
  const [todayIso, setTodayIso] = useState<string>(() => getLocalTodayIso());

  useEffect(() => {
    const currentIso = getLocalTodayIso();
    setTodayIso((prev) => (prev === currentIso ? prev : currentIso));
    return subscribeTodayIsoChanges(currentIso, (nextIso) => {
      setTodayIso((prev) => (prev === nextIso ? prev : nextIso));
    });
  }, []);

  return todayIso;
}
