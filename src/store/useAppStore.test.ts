import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDemoAppData } from '../data/demoData';
import { makeBenefitRecordKey } from '../types/models';
import { appStoreReducer, cloneBenefitRecord, type AppStoreState } from './useAppStore';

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

  it('adds a card with batch benefits, updates its anniversaryDate, archives, and cascades delete', () => {
    const state = createInitialState();
    const initialCardCount = state.data.cards.length;
    const initialBenefitCount = state.data.benefits.length;

    const added = appStoreReducer(state, {
      type: 'ADD_CARD_WITH_BENEFITS',
      card: {
        id: 'card-new-1',
        name: 'Sample Travel Card',
        issuer: 'Demo Bank',
        nickname: 'Card #1',
        annualFee: 395,
        anniversaryDate: '04-15',
        color: '#0f172a',
        archived: false,
        createdAt: '2026-05-10T21:00:00.000Z',
      },
      benefits: [
        {
          id: 'ben-new-1',
          cardId: 'card-new-1',
          title: 'Annual Travel Credit',
          category: 'Travel',
          amount: 300,
          currency: 'USD',
          frequency: 'annual-cardmember',
        },
      ],
      now: '2026-05-10T21:00:00.000Z',
    });

    expect(added.data.cards).toHaveLength(initialCardCount + 1);
    expect(added.data.benefits).toHaveLength(initialBenefitCount + 1);

    const updated = appStoreReducer(added, {
      type: 'UPDATE_CARD',
      cardId: 'card-new-1',
      patch: { nickname: 'Card #2', anniversaryDate: '09-01', annualFee: 450 },
      now: '2026-05-10T21:05:00.000Z',
    });
    const editedCard = updated.data.cards.find((c) => c.id === 'card-new-1');
    expect(editedCard?.nickname).toBe('Card #2');
    expect(editedCard?.anniversaryDate).toBe('09-01');
    expect(editedCard?.annualFee).toBe(450);

    const archived = appStoreReducer(updated, {
      type: 'SET_CARD_ARCHIVED',
      cardId: 'card-new-1',
      archived: true,
      now: '2026-05-10T21:10:00.000Z',
    });
    expect(archived.data.cards.find((c) => c.id === 'card-new-1')?.archived).toBe(true);

    // Add a record for ben-new-1, then delete the card and ensure records + benefits cascade
    const withRecord = appStoreReducer(archived, {
      type: 'REDEEM_BENEFIT_FULL',
      benefitId: 'ben-new-1',
      cycleKey: 'CM-2025-09-01',
      amount: 300,
      now: '2026-05-10T21:12:00.000Z',
    });
    const recKey = makeBenefitRecordKey('ben-new-1', 'CM-2025-09-01');
    expect(withRecord.data.benefitRecords[recKey]).toBeDefined();

    const deleted = appStoreReducer(withRecord, {
      type: 'DELETE_CARD',
      cardId: 'card-new-1',
      now: '2026-05-10T21:15:00.000Z',
    });
    expect(deleted.data.cards.find((c) => c.id === 'card-new-1')).toBeUndefined();
    expect(deleted.data.benefits.find((b) => b.id === 'ben-new-1')).toBeUndefined();
    expect(deleted.data.benefitRecords[recKey]).toBeUndefined();
  });

  it('adds, updates, and deletes individual benefits while cleaning up records', () => {
    const state = createInitialState();

    const withNewBenefit = appStoreReducer(state, {
      type: 'ADD_BENEFIT',
      benefit: {
        id: 'ben-custom-1',
        cardId: 'demo-card-platinum',
        title: 'Custom Monthly Credit',
        category: 'Dining',
        amount: 25,
        currency: 'USD',
        frequency: 'monthly',
      },
      now: '2026-05-10T22:00:00.000Z',
    });
    expect(withNewBenefit.data.benefits.some((b) => b.id === 'ben-custom-1')).toBe(true);

    const updated = appStoreReducer(withNewBenefit, {
      type: 'UPDATE_BENEFIT',
      benefitId: 'ben-custom-1',
      patch: { title: 'Updated Credit', amount: 35, frequency: 'quarterly' },
      now: '2026-05-10T22:05:00.000Z',
    });
    const target = updated.data.benefits.find((b) => b.id === 'ben-custom-1');
    expect(target?.title).toBe('Updated Credit');
    expect(target?.amount).toBe(35);
    expect(target?.frequency).toBe('quarterly');

    const withRecord = appStoreReducer(updated, {
      type: 'REDEEM_BENEFIT_FULL',
      benefitId: 'ben-custom-1',
      cycleKey: '2026-Q2',
      amount: 35,
      now: '2026-05-10T22:06:00.000Z',
    });

    const deleted = appStoreReducer(withRecord, {
      type: 'DELETE_BENEFIT',
      benefitId: 'ben-custom-1',
      now: '2026-05-10T22:10:00.000Z',
    });
    expect(deleted.data.benefits.find((b) => b.id === 'ben-custom-1')).toBeUndefined();
    expect(
      deleted.data.benefitRecords[makeBenefitRecordKey('ben-custom-1', '2026-Q2')],
    ).toBeUndefined();
  });

  it('adds, updates (with expiration status transitions), auto-expires, deletes vouchers, and replaces AppData', () => {
    const state = createInitialState();

    const added = appStoreReducer(state, {
      type: 'ADD_VOUCHER',
      voucher: {
        id: 'vch-new-1',
        title: 'Demo Airline Credit',
        type: 'airline-credit',
        value: 150,
        currency: 'USD',
        expirationDate: '2026-06-01',
        code: 'DEMO-AIR-150',
        status: 'active',
      },
      now: '2026-05-10T23:00:00.000Z',
    });
    expect(added.data.vouchers.some((v) => v.id === 'vch-new-1')).toBe(true);

    // Passive expiration sync marks overdue vouchers expired WITHOUT changing lastModified
    const syncedExpired = appStoreReducer(added, {
      type: 'SYNC_EXPIRED_VOUCHERS',
      todayIso: '2026-06-05',
    });
    expect(syncedExpired.data.vouchers.find((v) => v.id === 'vch-new-1')?.status).toBe('expired');
    expect(syncedExpired.data.lastModified).toBe('2026-05-10T23:00:00.000Z');

    // Extending expirationDate on an expired voucher automatically reactivates it
    const extended = appStoreReducer(syncedExpired, {
      type: 'UPDATE_VOUCHER',
      voucherId: 'vch-new-1',
      patch: { expirationDate: '2026-08-01', note: 'Extended voucher' },
      todayIso: '2026-06-05',
      now: '2026-06-05T10:00:00.000Z',
    });
    const edited = extended.data.vouchers.find((v) => v.id === 'vch-new-1');
    expect(edited?.status).toBe('active');
    expect(edited?.note).toBe('Extended voucher');

    const deleted = appStoreReducer(extended, {
      type: 'DELETE_VOUCHER',
      voucherId: 'vch-new-1',
      now: '2026-06-05T10:05:00.000Z',
    });
    expect(deleted.data.vouchers.some((v) => v.id === 'vch-new-1')).toBe(false);

    // REPLACE_APP_DATA preserves payload.lastModified exactly (critical for Gist pull parity)
    const remotePayload = createDemoAppData('2026-07-01');
    const replaced = appStoreReducer(deleted, {
      type: 'REPLACE_APP_DATA',
      payload: remotePayload,
    });
    expect(replaced.data).toEqual(remotePayload);
    expect(replaced.data.lastModified).toBe(remotePayload.lastModified);
  });

  it('supports full pending -> confirm posted and full pending -> revert back to unused flows', () => {
    const state = createInitialState();
    const key = makeBenefitRecordKey('demo-ben-rideshare', '2026-05');

    // Mark full $15 as pending on 2026-05-01
    const pendingState = appStoreReducer(state, {
      type: 'MARK_BENEFIT_PENDING',
      benefitId: 'demo-ben-rideshare',
      cycleKey: '2026-05',
      deltaAmount: 15,
      spentDate: '2026-05-01',
      note: 'Airport ride',
      now: '2026-05-01T12:00:00.000Z',
    });

    const pendingRecord = pendingState.data.benefitRecords[key];
    expect(pendingRecord?.usedAmount).toBe(15);
    expect(pendingRecord?.status).toBe('pending');
    expect(pendingRecord?.spentDate).toBe('2026-05-01');
    expect(pendingRecord?.entries).toHaveLength(1);
    expect(pendingRecord?.entries?.[0]?.status).toBe('pending');

    // Confirm posted -> status becomes posted & timestamp updates
    const confirmedState = appStoreReducer(pendingState, {
      type: 'CONFIRM_BENEFIT_PENDING',
      benefitId: 'demo-ben-rideshare',
      cycleKey: '2026-05',
      now: '2026-05-08T09:00:00.000Z',
    });
    const confirmedRecord = confirmedState.data.benefitRecords[key];
    expect(confirmedRecord?.usedAmount).toBe(15);
    expect(confirmedRecord?.status).toBe('posted');
    expect(confirmedRecord?.spentDate).toBeUndefined();
    expect(confirmedRecord?.updatedAt).toBe('2026-05-08T09:00:00.000Z');
    expect(confirmedRecord?.entries?.[0]?.status).toBe('posted');
    expect(confirmedRecord?.entries?.[0]?.updatedAt).toBe('2026-05-08T09:00:00.000Z');

    // Revert full pending -> removes record completely so benefit returns to unused
    const revertedState = appStoreReducer(pendingState, {
      type: 'REVERT_BENEFIT_PENDING',
      benefitId: 'demo-ben-rideshare',
      cycleKey: '2026-05',
      now: '2026-05-02T10:00:00.000Z',
    });
    expect(revertedState.data.benefitRecords[key]).toBeUndefined();
    expect(revertedState.data.lastModified).toBe('2026-05-02T10:00:00.000Z');
  });

  it('preserves prior posted amount when adding and reverting partial pending redemption', () => {
    const state = createInitialState();
    const key = makeBenefitRecordKey('demo-ben-dining-quarterly', '2026-Q2');
    // Starts with legacy $30 posted (no status/entries)
    expect(state.data.benefitRecords[key]?.usedAmount).toBe(30);
    expect(state.data.benefitRecords[key]?.status).toBeUndefined();

    // Add $20 partial pending on 2026-05-10
    const withPartialPending = appStoreReducer(state, {
      type: 'REDEEM_BENEFIT_PARTIAL',
      benefitId: 'demo-ben-dining-quarterly',
      cycleKey: '2026-Q2',
      deltaAmount: 20,
      status: 'pending',
      spentDate: '2026-05-10',
      note: 'Pending dinner charge',
      now: '2026-05-10T18:00:00.000Z',
    });

    const mixedRecord = withPartialPending.data.benefitRecords[key];
    expect(mixedRecord?.usedAmount).toBe(50);
    expect(mixedRecord?.status).toBe('pending');
    expect(mixedRecord?.spentDate).toBe('2026-05-10');
    expect(mixedRecord?.entries).toHaveLength(2);
    expect(mixedRecord?.entries?.[0]?.amount).toBe(30);
    expect(mixedRecord?.entries?.[0]?.status).toBe('posted');
    expect(mixedRecord?.entries?.[1]?.amount).toBe(20);
    expect(mixedRecord?.entries?.[1]?.status).toBe('pending');

    // Revert pending -> rolls back only the $20 pending, keeping $30 posted intact!
    const revertedPartial = appStoreReducer(withPartialPending, {
      type: 'REVERT_BENEFIT_PENDING',
      benefitId: 'demo-ben-dining-quarterly',
      cycleKey: '2026-Q2',
      now: '2026-05-11T10:00:00.000Z',
    });

    const afterRevert = revertedPartial.data.benefitRecords[key];
    expect(afterRevert?.usedAmount).toBe(30);
    expect(afterRevert?.status).toBe('posted');
    expect(afterRevert?.spentDate).toBeUndefined();
    expect(afterRevert?.entries).toHaveLength(1);
    expect(afterRevert?.entries?.[0]?.amount).toBe(30);
  });

  it('enforces strict read-only protection in reducer when loadStatus is future-version', () => {
    const state: AppStoreState = {
      data: createDemoAppData('2026-05-10'),
      loadStatus: 'future-version',
      detectedSchemaVersion: 99,
      storageError: 'Future version detected',
    };

    const afterClear = appStoreReducer(state, {
      type: 'CLEAR_ALL_DATA',
      now: '2026-05-11T00:00:00.000Z',
    });
    expect(afterClear).toBe(state);

    const afterRedeem = appStoreReducer(state, {
      type: 'REDEEM_BENEFIT_FULL',
      benefitId: 'demo-ben-rideshare',
      cycleKey: '2026-05',
      amount: 15,
      now: '2026-05-11T00:00:00.000Z',
    });
    expect(afterRedeem).toBe(state);

    const afterReplace = appStoreReducer(state, {
      type: 'REPLACE_APP_DATA',
      payload: createDemoAppData('2026-06-01'),
    });
    expect(afterReplace).toBe(state);
  });

  it('marks manually added benefits as isCustom and tracks only changed fields in userEditedFields on UPDATE_BENEFIT', () => {
    const state = createInitialState();

    const added = appStoreReducer(state, {
      type: 'ADD_BENEFIT',
      benefit: {
        id: 'ben-manual-1',
        cardId: 'demo-card-platinum',
        title: 'Manual Benefit',
        category: '餐饮',
        amount: 20,
        currency: 'USD',
        frequency: 'monthly',
      },
      now: '2026-05-10T22:00:00.000Z',
    });
    expect(added.data.benefits.find((b) => b.id === 'ben-manual-1')?.isCustom).toBe(true);

    // Edit only amount and notes (passing unchanged title/category/currency/frequency like BenefitEditorModal does)
    const edited = appStoreReducer(added, {
      type: 'UPDATE_BENEFIT',
      benefitId: 'ben-manual-1',
      patch: {
        title: 'Manual Benefit',
        category: '餐饮',
        amount: 35,
        currency: 'USD',
        frequency: 'monthly',
        notes: 'My custom note',
      },
      now: '2026-05-10T22:05:00.000Z',
    });
    const updated = edited.data.benefits.find((b) => b.id === 'ben-manual-1');
    expect(updated?.amount).toBe(35);
    expect(updated?.notes).toBe('My custom note');
    expect(updated?.userEditedFields).toEqual(['amount', 'notes']);

    // Clearing notes to undefined updates notes cleanly
    const clearedNotes = appStoreReducer(edited, {
      type: 'UPDATE_BENEFIT',
      benefitId: 'ben-manual-1',
      patch: { notes: undefined },
      now: '2026-05-10T22:10:00.000Z',
    });
    expect(clearedNotes.data.benefits.find((b) => b.id === 'ben-manual-1')?.notes).toBeUndefined();
  });

  it('preserves lastModified during passive startup APPLY_PRESET_SYNC while allowing manual preset sync to advance it', () => {
    const state = createInitialState();
    const originalLastModified = state.data.lastModified;
    const syncedPayload = {
      ...state.data,
      lastModified: '2026-12-14T12:00:00.000Z',
    };

    const passiveResult = appStoreReducer(state, {
      type: 'APPLY_PRESET_SYNC',
      payload: syncedPayload,
      preserveLastModified: true,
    });
    expect(passiveResult.data.lastModified).toBe(originalLastModified);

    const manualResult = appStoreReducer(state, {
      type: 'APPLY_PRESET_SYNC',
      payload: syncedPayload,
    });
    expect(manualResult.data.lastModified).toBe('2026-12-14T12:00:00.000Z');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('derives local calendar spentDate from UTC year-end timestamps in REDEEM_BENEFIT_PARTIAL and buildRecordFromEntries', () => {
    const offsetMs = -8 * 60 * 60 * 1000;
    vi.spyOn(Date.prototype, 'getFullYear').mockImplementation(function (this: Date) {
      return new Date(this.getTime() + offsetMs).getUTCFullYear();
    });
    vi.spyOn(Date.prototype, 'getMonth').mockImplementation(function (this: Date) {
      return new Date(this.getTime() + offsetMs).getUTCMonth();
    });
    vi.spyOn(Date.prototype, 'getDate').mockImplementation(function (this: Date) {
      return new Date(this.getTime() + offsetMs).getUTCDate();
    });

    const state = createInitialState();
    const key = makeBenefitRecordKey('demo-ben-rideshare', '2026-12');

    // 2026-12-31 21:00 in UTC-8 -> 2027-01-01T05:00:00.000Z in UTC.
    const afterPartial = appStoreReducer(state, {
      type: 'REDEEM_BENEFIT_PARTIAL',
      benefitId: 'demo-ben-rideshare',
      cycleKey: '2026-12',
      deltaAmount: 15,
      status: 'pending',
      now: '2027-01-01T05:00:00.000Z',
    });

    const record = afterPartial.data.benefitRecords[key];
    expect(record?.spentDate).toBe('2026-12-31');
    expect(record?.entries?.[0]?.spentDate).toBe('2026-12-31');

    // Also verify buildRecordFromEntries fallback when an existing entry has no spentDate and only a UTC timestamp.
    const withLegacyEntry: AppStoreState = {
      ...afterPartial,
      data: {
        ...afterPartial.data,
        benefitRecords: {
          ...afterPartial.data.benefitRecords,
          [key]: {
            benefitId: 'demo-ben-rideshare',
            cycleKey: '2026-12',
            usedAmount: 25,
            status: 'pending',
            entries: [
              {
                amount: 10,
                status: 'pending',
                updatedAt: '2027-01-01T05:00:00.000Z',
              },
              {
                amount: 15,
                status: 'pending',
                spentDate: '2027-01-02',
                updatedAt: '2027-01-02T12:00:00.000Z',
              },
            ],
            skipped: false,
            updatedAt: '2027-01-02T12:00:00.000Z',
          },
        },
      },
    };

    const afterConfirmSecond = appStoreReducer(withLegacyEntry, {
      type: 'CONFIRM_BENEFIT_PENDING',
      benefitId: 'demo-ben-rideshare',
      cycleKey: '2026-12',
      entryIndex: 1,
      now: '2027-01-03T12:00:00.000Z',
    });

    expect(afterConfirmSecond.data.benefitRecords[key]?.spentDate).toBe('2026-12-31');
  });

  it('preserves recovered loadStatus during routine local edits and resets only on full replacement or explicit acknowledgement', () => {
    const recoveredState: AppStoreState = {
      data: createDemoAppData('2026-05-10'),
      loadStatus: 'recovered',
      storageError: 'Recovered from partially corrupt localStorage',
    };

    // Routine edits (including adding a card or voucher) MUST NOT clear 'recovered'
    const afterAddVoucher = appStoreReducer(recoveredState, {
      type: 'ADD_VOUCHER',
      voucher: {
        id: 'vch-recovered-1',
        title: 'Demo Voucher',
        type: 'gift-card',
        value: 50,
        currency: 'USD',
        expirationDate: '2026-12-31',
        status: 'active',
      },
      now: '2026-05-11T00:00:00.000Z',
    });
    expect(afterAddVoucher.loadStatus).toBe('recovered');

    const afterAddCard = appStoreReducer(afterAddVoucher, {
      type: 'ADD_CARD_WITH_BENEFITS',
      card: {
        id: 'card-recovered-1',
        name: 'Sample Card',
        issuer: 'Demo Bank',
        nickname: '0000',
        annualFee: 95,
        anniversaryDate: '01-01',
        color: '#0f172a',
        archived: false,
        createdAt: '2026-05-11T00:00:00.000Z',
      },
      benefits: [],
      now: '2026-05-11T00:01:00.000Z',
    });
    expect(afterAddCard.loadStatus).toBe('recovered');

    // Full cloud replacement via REPLACE_APP_DATA safely resets loadStatus to 'loaded'
    const afterCloudReplace = appStoreReducer(afterAddCard, {
      type: 'REPLACE_APP_DATA',
      payload: createDemoAppData('2026-05-12'),
    });
    expect(afterCloudReplace.loadStatus).toBe('loaded');
    expect(afterCloudReplace.storageError).toBeUndefined();

    // Explicit user acknowledgement via ACKNOWLEDGE_RECOVERY resets 'recovered' -> 'loaded'
    const afterAck = appStoreReducer(recoveredState, {
      type: 'ACKNOWLEDGE_RECOVERY',
    });
    expect(afterAck.loadStatus).toBe('loaded');
    expect(afterAck.storageError).toBeUndefined();

    // ACKNOWLEDGE_RECOVERY must never unlock strict 'future-version' read-only mode
    const futureState: AppStoreState = {
      data: createDemoAppData('2026-05-10'),
      loadStatus: 'future-version',
      detectedSchemaVersion: 99,
      storageError: 'Future schema detected',
    };
    expect(appStoreReducer(futureState, { type: 'ACKNOWLEDGE_RECOVERY' })).toBe(futureState);
  });

  it('precisely undoes full redemption back to prior $20 partial redemption without clearing history', () => {
    const state = createInitialState();
    const benefitId = 'demo-ben-rideshare';
    const cycleKey = '2026-05';
    const key = makeBenefitRecordKey(benefitId, cycleKey);

    // Step 1: Partial redeem $20 (on a $50-style flow)
    const afterPartial = appStoreReducer(state, {
      type: 'REDEEM_BENEFIT_PARTIAL',
      benefitId,
      cycleKey,
      deltaAmount: 20,
      note: 'Airport ride',
      now: '2026-05-10T10:00:00.000Z',
    });
    expect(afterPartial.data.benefitRecords[key]?.usedAmount).toBe(20);
    const snapshotBeforeFull = cloneBenefitRecord(afterPartial.data.benefitRecords[key]);

    // Step 2: One-click full redeem ($50)
    const afterFull = appStoreReducer(afterPartial, {
      type: 'REDEEM_BENEFIT_FULL',
      benefitId,
      cycleKey,
      amount: 50,
      now: '2026-05-10T10:05:00.000Z',
    });
    expect(afterFull.data.benefitRecords[key]?.usedAmount).toBe(50);

    // Step 3: Undo via snapshot restore -> must return to exact $20 & note, and advance lastModified
    const afterUndo = appStoreReducer(afterFull, {
      type: 'RESTORE_BENEFIT_RECORD_SNAPSHOT',
      benefitId,
      cycleKey,
      record: snapshotBeforeFull,
      now: '2026-05-10T10:05:03.000Z',
    });
    expect(afterUndo.data.lastModified).toBe('2026-05-10T10:05:03.000Z');
    expect(afterUndo.data.benefitRecords[key]).toEqual({
      benefitId,
      cycleKey,
      usedAmount: 20,
      skipped: false,
      updatedAt: '2026-05-10T10:00:00.000Z',
      note: 'Airport ride',
    });
  });

  it('precisely undoes pending -> confirm back to pending state with original entries', () => {
    const state = createInitialState();
    const benefitId = 'demo-ben-rideshare';
    const cycleKey = '2026-05';
    const key = makeBenefitRecordKey(benefitId, cycleKey);

    const afterPending = appStoreReducer(state, {
      type: 'MARK_BENEFIT_PENDING',
      benefitId,
      cycleKey,
      deltaAmount: 15,
      spentDate: '2026-05-08',
      note: 'Pending statement credit',
      now: '2026-05-10T11:00:00.000Z',
    });
    expect(afterPending.data.benefitRecords[key]?.status).toBe('pending');
    const snapshotBeforeConfirm = cloneBenefitRecord(afterPending.data.benefitRecords[key]);

    const afterConfirm = appStoreReducer(afterPending, {
      type: 'CONFIRM_BENEFIT_PENDING',
      benefitId,
      cycleKey,
      now: '2026-05-10T11:05:00.000Z',
    });
    expect(afterConfirm.data.benefitRecords[key]?.status).toBe('posted');

    const afterUndo = appStoreReducer(afterConfirm, {
      type: 'RESTORE_BENEFIT_RECORD_SNAPSHOT',
      benefitId,
      cycleKey,
      record: snapshotBeforeConfirm,
      now: '2026-05-10T11:05:02.000Z',
    });
    expect(afterUndo.data.lastModified).toBe('2026-05-10T11:05:02.000Z');
    expect(afterUndo.data.benefitRecords[key]?.status).toBe('pending');
    expect(afterUndo.data.benefitRecords[key]?.spentDate).toBe('2026-05-08');
    expect(afterUndo.data.benefitRecords[key]?.entries).toHaveLength(1);
    expect(afterUndo.data.benefitRecords[key]?.entries?.[0]?.status).toBe('pending');
  });

  it('precisely undoes skip back to undefined when no prior record existed, and undoes voucher used back to active', () => {
    const state = createInitialState();
    const benefitId = 'demo-ben-rideshare';
    const cycleKey = '2026-05';
    const key = makeBenefitRecordKey(benefitId, cycleKey);

    const prevRecord = cloneBenefitRecord(state.data.benefitRecords[key]);
    expect(prevRecord).toBeUndefined();

    const afterSkip = appStoreReducer(state, {
      type: 'SKIP_BENEFIT',
      benefitId,
      cycleKey,
      now: '2026-05-10T12:00:00.000Z',
    });
    expect(afterSkip.data.benefitRecords[key]?.skipped).toBe(true);

    const afterUndoSkip = appStoreReducer(afterSkip, {
      type: 'RESTORE_BENEFIT_RECORD_SNAPSHOT',
      benefitId,
      cycleKey,
      record: prevRecord,
      now: '2026-05-10T12:00:02.000Z',
    });
    expect(afterUndoSkip.data.benefitRecords[key]).toBeUndefined();
    expect(afterUndoSkip.data.lastModified).toBe('2026-05-10T12:00:02.000Z');

    // Voucher used -> undo back to active
    const voucherId = 'demo-vch-airline';
    const prevStatus = state.data.vouchers.find((v) => v.id === voucherId)?.status ?? 'active';
    expect(prevStatus).toBe('active');

    const afterUsed = appStoreReducer(state, {
      type: 'SET_VOUCHER_STATUS',
      voucherId,
      status: 'used',
      now: '2026-05-10T12:10:00.000Z',
    });
    expect(afterUsed.data.vouchers.find((v) => v.id === voucherId)?.status).toBe('used');

    const afterUndoVoucher = appStoreReducer(afterUsed, {
      type: 'SET_VOUCHER_STATUS',
      voucherId,
      status: prevStatus,
      now: '2026-05-10T12:10:02.000Z',
    });
    expect(afterUndoVoucher.data.vouchers.find((v) => v.id === voucherId)?.status).toBe('active');
    expect(afterUndoVoucher.data.lastModified).toBe('2026-05-10T12:10:02.000Z');
  });
});



