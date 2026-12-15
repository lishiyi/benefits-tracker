import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildDashboardSnapshot } from '../engine/dashboardEngine';
import { appStoreReducer, type AppStoreState } from '../store/useAppStore';
import { CURRENT_SCHEMA_VERSION, type AppData } from '../types/models';
import { msUntilNextLocalMidnight, subscribeTodayIsoChanges } from './useTodayIso';

function createEventHub() {
  const listeners = new Map<string, Set<() => void>>();
  return {
    addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
      const fn = typeof listener === 'function' ? () => listener(new Event(type)) : () => listener.handleEvent(new Event(type));
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      // Keep original reference mapping via WeakMap-like lookup on wrapper if needed
      (listener as unknown as { __wrapped?: () => void }).__wrapped = fn;
      set.add(fn);
    },
    removeEventListener(type: string, listener: EventListenerOrEventListenerObject) {
      const fn = (listener as unknown as { __wrapped?: () => void }).__wrapped;
      if (fn) {
        listeners.get(type)?.delete(fn);
      }
    },
    dispatch(type: string) {
      for (const fn of Array.from(listeners.get(type) ?? [])) {
        fn();
      }
    },
    listenerCount(type: string): number {
      return listeners.get(type)?.size ?? 0;
    },
  };
}

describe('useTodayIso — midnight rollover & background resume', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('computes milliseconds until 00:00:01 of the next local calendar day', () => {
    const lateYearEnd = new Date(2026, 11, 31, 23, 59, 50, 0);
    expect(msUntilNextLocalMidnight(lateYearEnd)).toBe(11_000);

    const justAfterMidnight = new Date(2026, 5, 15, 0, 0, 0, 0);
    const expectedNext = new Date(2026, 5, 16, 0, 0, 1, 0).getTime() - justAfterMidnight.getTime();
    expect(msUntilNextLocalMidnight(justAfterMidnight)).toBe(expectedNext);
  });

  it('updates todayIso across consecutive local midnights and cleans up timers/listeners on unsubscribe', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 15, 23, 59, 50, 0));

    const winHub = createEventHub();
    const docHub = Object.assign(createEventHub(), {
      visibilityState: 'visible' as DocumentVisibilityState,
    });
    const updates: string[] = [];

    const unsubscribe = subscribeTodayIsoChanges('2026-06-15', (nextIso) => updates.push(nextIso), {
      windowTarget: winHub as unknown as Window,
      documentTarget: docHub as unknown as Document,
    });

    expect(winHub.listenerCount('focus')).toBe(1);
    expect(docHub.listenerCount('visibilitychange')).toBe(1);

    // 10s later -> 00:00:00 (timer targets 00:00:01, so still waiting)
    vi.advanceTimersByTime(10_000);
    expect(updates).toEqual([]);

    // 1s later -> 00:00:01 on 2026-06-16 -> fires once
    vi.advanceTimersByTime(1_000);
    expect(updates).toEqual(['2026-06-16']);

    // Rescheduled timer fires again after the next local midnight (2026-06-17)
    vi.advanceTimersByTime(24 * 60 * 60 * 1000 + 2_000);
    expect(updates).toEqual(['2026-06-16', '2026-06-17']);

    unsubscribe();
    expect(winHub.listenerCount('focus')).toBe(0);
    expect(docHub.listenerCount('visibilitychange')).toBe(0);

    // Further time advancement must not trigger callbacks after cleanup.
    vi.advanceTimersByTime(48 * 60 * 60 * 1000);
    expect(updates).toEqual(['2026-06-16', '2026-06-17']);
  });

  it('updates todayIso on visibilitychange (visible) and focus, skipping redundant same-day notifications', () => {
    vi.useFakeTimers();
    let now = new Date(2026, 5, 15, 18, 0, 0, 0);
    vi.setSystemTime(now);

    const winHub = createEventHub();
    const docHub = Object.assign(createEventHub(), {
      visibilityState: 'hidden' as DocumentVisibilityState,
    });
    const updates: string[] = [];

    const unsubscribe = subscribeTodayIsoChanges('2026-06-15', (nextIso) => updates.push(nextIso), {
      windowTarget: winHub as unknown as Window,
      documentTarget: docHub as unknown as Document,
      getNow: () => now,
    });

    // Same day focus -> no redundant update.
    winHub.dispatch('focus');
    expect(updates).toEqual([]);

    // Advance into next day while hidden -> visibilitychange while hidden does nothing.
    now = new Date(2026, 5, 16, 8, 30, 0, 0);
    vi.setSystemTime(now);
    docHub.dispatch('visibilitychange');
    expect(updates).toEqual([]);

    // Returning to foreground ('visible') immediately emits new day.
    docHub.visibilityState = 'visible';
    docHub.dispatch('visibilitychange');
    expect(updates).toEqual(['2026-06-16']);

    // Repeated focus on the same new day does not emit duplicate notification.
    winHub.dispatch('focus');
    expect(updates).toEqual(['2026-06-16']);

    // Advance another day and trigger window focus.
    now = new Date(2026, 5, 17, 9, 0, 0, 0);
    vi.setSystemTime(now);
    winHub.dispatch('focus');
    expect(updates).toEqual(['2026-06-16', '2026-06-17']);

    unsubscribe();
  });

  it('drives voucher expiration and urgent badge recalculation when todayIso rolls over via visibilitychange', () => {
    vi.useFakeTimers();
    let now = new Date(2026, 5, 15, 22, 0, 0, 0);
    vi.setSystemTime(now);

    const initialData: AppData = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      lastModified: '2026-06-15T12:00:00.000Z',
      cards: [],
      benefits: [],
      benefitRecords: {},
      vouchers: [
        {
          id: 'vch-expiring-today',
          title: 'Expiring Today Voucher',
          type: 'coupon',
          value: 50,
          currency: 'USD',
          expirationDate: '2026-06-15', // urgent (0 days left) on 06-15, expired on 06-16
          status: 'active',
        },
        {
          id: 'vch-entering-urgent',
          title: 'Entering Urgent Voucher',
          type: 'fnc',
          value: 200,
          currency: 'USD',
          expirationDate: '2026-06-23', // 8 days left (warning) on 06-15, 7 days left (urgent) on 06-16
          status: 'active',
        },
      ],
    };

    let storeState: AppStoreState = {
      data: initialData,
      loadStatus: 'loaded',
    };

    // On 2026-06-15: vch-expiring-today is urgent (0d), vch-entering-urgent is warning (8d).
    expect(buildDashboardSnapshot(storeState.data, '2026-06-15').kpi.urgentItemCount).toBe(1);

    const docHub = Object.assign(createEventHub(), {
      visibilityState: 'hidden' as DocumentVisibilityState,
    });
    let observedTodayIso = '2026-06-15';

    const unsubscribe = subscribeTodayIsoChanges(
      observedTodayIso,
      (nextIso) => {
        observedTodayIso = nextIso;
        storeState = appStoreReducer(storeState, {
          type: 'SYNC_EXPIRED_VOUCHERS',
          todayIso: nextIso,
        });
      },
      {
        windowTarget: null,
        documentTarget: docHub as unknown as Document,
        getNow: () => now,
      },
    );

    // Simulate PWA waking up next morning (2026-06-16).
    now = new Date(2026, 5, 16, 7, 15, 0, 0);
    vi.setSystemTime(now);
    docHub.visibilityState = 'visible';
    docHub.dispatch('visibilitychange');

    expect(observedTodayIso).toBe('2026-06-16');
    expect(storeState.data.vouchers.find((v) => v.id === 'vch-expiring-today')?.status).toBe(
      'expired',
    );
    expect(storeState.data.vouchers.find((v) => v.id === 'vch-entering-urgent')?.status).toBe(
      'active',
    );

    // Urgent badge recalculates on 2026-06-16: expired voucher drops out, 06-23 voucher enters urgent (7d left).
    const nextSnap = buildDashboardSnapshot(storeState.data, observedTodayIso);
    expect(nextSnap.kpi.urgentItemCount).toBe(1);
    expect(nextSnap.activeGroups.urgent.map((item) => item.id)).toEqual([
      'voucher::vch-entering-urgent',
    ]);

    unsubscribe();
  });
});
