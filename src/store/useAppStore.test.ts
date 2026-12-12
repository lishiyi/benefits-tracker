import { describe, expect, it } from 'vitest';
import { createDemoAppData } from '../data/demoData';
import { makeBenefitRecordKey } from '../types/models';
import { appStoreReducer, type AppStoreState } from './useAppStore';

function createInitialState(): AppStoreState {
  return {
    data: createDemoAppData('2026-05-10'),
    loadStatus: 'loaded',
  };
}

describe('appStoreReducer', () => {
  it('redeems a benefit in full and updates lastModified', () => {
    const state = createInitialState();
    const now = '2026-05-10T15:00:00.000Z';

    const next = appStoreReducer(state, {
      type: 'REDEEM_BENEFIT_FULL',
      benefitId: 'demo-ben-rideshare',
      cycleKey: '2026-05',
      amount: 15,
      now,
    });

    const key = makeBenefitRecordKey('demo-ben-rideshare', '2026-05');
    expect(next.data.lastModified).toBe(now);
    expect(next.data.benefitRecords[key]).toEqual({
      benefitId: 'demo-ben-rideshare',
      cycleKey: '2026-05',
      usedAmount: 15,
      skipped: false,
      updatedAt: now,
      note: undefined,
    });
  });

  it('accumulates partial redemption amounts and stores optional note', () => {
    const state = createInitialState();
    const key = makeBenefitRecordKey('demo-ben-dining-quarterly', '2026-Q2');
    // Demo data starts at $30 used
    expect(state.data.benefitRecords[key]?.usedAmount).toBe(30);

    const next = appStoreReducer(state, {
      type: 'REDEEM_BENEFIT_PARTIAL',
      benefitId: 'demo-ben-dining-quarterly',
      cycleKey: '2026-Q2',
      deltaAmount: 15.5,
      note: 'Lunch order',
      now: '2026-05-10T16:00:00.000Z',
    });

    expect(next.data.benefitRecords[key]?.usedAmount).toBe(45.5);
    expect(next.data.benefitRecords[key]?.skipped).toBe(false);
    expect(next.data.benefitRecords[key]?.note).toBe('Lunch order');
  });

  it('skips and restores a benefit cleanly', () => {
    const state = createInitialState();
    const key = makeBenefitRecordKey('demo-ben-rideshare', '2026-05');

    const skipped = appStoreReducer(state, {
      type: 'SKIP_BENEFIT',
      benefitId: 'demo-ben-rideshare',
      cycleKey: '2026-05',
      now: '2026-05-10T17:00:00.000Z',
    });
    expect(skipped.data.benefitRecords[key]?.skipped).toBe(true);

    const restored = appStoreReducer(skipped, {
      type: 'RESTORE_BENEFIT',
      benefitId: 'demo-ben-rideshare',
      cycleKey: '2026-05',
      now: '2026-05-10T18:00:00.000Z',
    });
    expect(restored.data.benefitRecords[key]).toBeUndefined();
  });

  it('marks voucher used and restores it to active', () => {
    const state = createInitialState();
    const used = appStoreReducer(state, {
      type: 'SET_VOUCHER_STATUS',
      voucherId: 'demo-vch-airline',
      status: 'used',
      now: '2026-05-10T19:00:00.000Z',
    });
    expect(used.data.vouchers.find((v) => v.id === 'demo-vch-airline')?.status).toBe('used');

    const restored = appStoreReducer(used, {
      type: 'SET_VOUCHER_STATUS',
      voucherId: 'demo-vch-airline',
      status: 'active',
      now: '2026-05-10T19:05:00.000Z',
    });
    expect(restored.data.vouchers.find((v) => v.id === 'demo-vch-airline')?.status).toBe('active');
  });

  it('clears all data to an empty schema v1 state', () => {
    const state = createInitialState();
    const cleared = appStoreReducer(state, {
      type: 'CLEAR_ALL_DATA',
      now: '2026-05-10T20:00:00.000Z',
    });
    expect(cleared.data.cards).toHaveLength(0);
    expect(cleared.data.benefits).toHaveLength(0);
    expect(cleared.data.vouchers).toHaveLength(0);
    expect(cleared.loadStatus).toBe('empty');
  });
});
