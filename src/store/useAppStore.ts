import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { CARD_PRESETS } from '../data/cardPresets';
import { resolveCardPresetsForDate } from '../data/rotatingCategories';
import { createDemoAppData } from '../data/demoData';
import {
  calculateDaysRemaining,
  formatCalendarDate,
  getLocalTodayIso,
  parseDateInput,
  toLocalCalendarDateIso,
} from '../engine/cycleEngine';
import { useTodayIso } from '../hooks/useTodayIso';
import {
  syncAppDataWithPresets,
  type PresetSyncResult,
} from '../engine/presetSyncEngine';
import { expireOverdueVouchers } from '../engine/voucherEngine';
import {
  clearAppData,
  createEmptyAppData,
  loadAppDataWithStatus,
  saveAppData,
  type LoadAppDataResult,
} from '../storage/localStore';
import { resetSyncBaselinesForLocalReset } from '../sync/syncCoordinator';
import {
  makeBenefitRecordKey,
  type AppData,
  type Benefit,
  type BenefitEditableField,
  type BenefitFrequency,
  type BenefitPresetSyncSnapshot,
  type BenefitRecord,
  type BenefitRedemptionEntry,
  type BenefitRedemptionStatus,
  type Card,
  type RenewalDecision,
  type RenewalReview,
  type RetentionOffer,
  type ValuationMode,
  type Voucher,
  type VoucherStatus,
  type VoucherType,
} from '../types/models';

export const VALUATION_MODE_STORAGE_KEY = 'cardperk:valuation-mode';

export function readValuationMode(storage?: Pick<Storage, 'getItem'>): ValuationMode {
  try {
    const store = storage ?? window.localStorage;
    const raw = store.getItem(VALUATION_MODE_STORAGE_KEY);
    if (raw === 'personal' || raw === 'face') {
      return raw;
    }
    return 'face';
  } catch {
    return 'face';
  }
}

export function writeValuationMode(
  mode: ValuationMode,
  storage?: Pick<Storage, 'setItem'>,
): void {
  try {
    const store = storage ?? window.localStorage;
    store.setItem(VALUATION_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage errors (e.g. private mode or quota exceeded).
  }
}

export interface CardDraft {
  name: string;
  issuer: string;
  nickname: string;
  annualFee: number;
  /** Cardmember anniversary date in `MM-DD` format. */
  anniversaryDate: string;
  color: string;
  presetId?: string;
  dismissedPresetBenefitIds?: string[];
}

export type CardUpdatePatch = Partial<CardDraft>;

export interface RenewalReviewDraft {
  id?: string;
  cycleYear: number;
  anniversaryDate: string;
  annualFee: number;
  decision: RenewalDecision;
  retentionOffer?: RetentionOffer;
  note?: string;
}

export interface BenefitDraft {
  title: string;
  category: string;
  amount: number;
  personalValue?: number;
  currency: string;
  frequency: BenefitFrequency;
  notes?: string;
  presetBenefitId?: string;
  presetNotes?: string;
  presetSyncedSnapshot?: BenefitPresetSyncSnapshot;
}

export type BenefitUpdatePatch = Partial<BenefitDraft>;

export interface VoucherDraft {
  title: string;
  type: VoucherType;
  value: number;
  personalValue?: number;
  currency: string;
  /** Expiration date in `YYYY-MM-DD` format. */
  expirationDate: string;
  cardId?: string;
  code?: string;
  note?: string;
}

export type VoucherUpdatePatch = Partial<VoucherDraft> & {
  status?: VoucherStatus;
};

export interface AppStoreState {
  data: AppData;
  loadStatus: LoadAppDataResult['status'];
  storageError?: string;
  detectedSchemaVersion?: number;
}

type AppStoreAction =
  | {
      type: 'REDEEM_BENEFIT_FULL';
      benefitId: string;
      cycleKey: string;
      amount: number;
      now: string;
    }
  | {
      type: 'REDEEM_BENEFIT_PARTIAL';
      benefitId: string;
      cycleKey: string;
      deltaAmount: number;
      note?: string;
      status?: BenefitRedemptionStatus;
      spentDate?: string;
      now: string;
    }
  | {
      type: 'MARK_BENEFIT_PENDING';
      benefitId: string;
      cycleKey: string;
      deltaAmount: number;
      spentDate: string;
      note?: string;
      now: string;
    }
  | {
      type: 'CONFIRM_BENEFIT_PENDING';
      benefitId: string;
      cycleKey: string;
      entryIndex?: number;
      now: string;
    }
  | {
      type: 'REVERT_BENEFIT_PENDING';
      benefitId: string;
      cycleKey: string;
      entryIndex?: number;
      now: string;
    }
  | {
      type: 'SKIP_BENEFIT';
      benefitId: string;
      cycleKey: string;
      now: string;
    }
  | {
      type: 'RESTORE_BENEFIT';
      benefitId: string;
      cycleKey: string;
      now: string;
    }
  | {
      type: 'RESTORE_BENEFIT_RECORD_SNAPSHOT';
      benefitId: string;
      cycleKey: string;
      record: BenefitRecord | undefined;
      now: string;
    }
  | {
      type: 'SET_VOUCHER_STATUS';
      voucherId: string;
      status: VoucherStatus;
      now: string;
    }
  | {
      type: 'ADD_VOUCHER';
      voucher: Voucher;
      now: string;
    }
  | {
      type: 'UPDATE_VOUCHER';
      voucherId: string;
      patch: VoucherUpdatePatch;
      todayIso: string;
      now: string;
    }
  | {
      type: 'DELETE_VOUCHER';
      voucherId: string;
      now: string;
    }
  | {
      type: 'SYNC_EXPIRED_VOUCHERS';
      todayIso: string;
    }
  | {
      type: 'ADD_CARD_WITH_BENEFITS';
      card: Card;
      benefits: Benefit[];
      now: string;
    }
  | {
      type: 'UPDATE_CARD';
      cardId: string;
      patch: CardUpdatePatch;
      now: string;
    }
  | {
      type: 'SET_CARD_ARCHIVED';
      cardId: string;
      archived: boolean;
      now: string;
    }
  | {
      type: 'DELETE_CARD';
      cardId: string;
      now: string;
    }
  | {
      type: 'UPSERT_RENEWAL_REVIEW';
      cardId: string;
      review: RenewalReview;
      now: string;
    }
  | {
      type: 'DELETE_RENEWAL_REVIEW';
      cardId: string;
      reviewId: string;
      now: string;
    }
  | {
      type: 'ADD_BENEFIT';
      benefit: Benefit;
      now: string;
    }
  | {
      type: 'UPDATE_BENEFIT';
      benefitId: string;
      patch: BenefitUpdatePatch;
      now: string;
    }
  | {
      type: 'DELETE_BENEFIT';
      benefitId: string;
      now: string;
    }
  | {
      type: 'REPLACE_APP_DATA';
      payload: AppData;
    }
  | {
      type: 'APPLY_PRESET_SYNC';
      payload: AppData;
      /** When true (passive startup sync), preserves existing `lastModified` to avoid spurious sync drift. */
      preserveLastModified?: boolean;
    }
  | {
      type: 'LOAD_DEMO_DATA';
      payload: AppData;
      now: string;
    }
  | {
      type: 'CLEAR_ALL_DATA';
      now: string;
    }
  | {
      type: 'ACKNOWLEDGE_RECOVERY';
    }
  | {
      type: 'SET_STORAGE_ERROR';
      error?: string;
    };

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

export function cloneBenefitRecord(
  record: BenefitRecord | undefined,
): BenefitRecord | undefined {
  if (!record) {
    return undefined;
  }
  return {
    ...record,
    ...(record.entries
      ? { entries: record.entries.map((entry) => ({ ...entry })) }
      : {}),
  };
}

function extractRecordEntries(existing: BenefitRecord | undefined): BenefitRedemptionEntry[] {
  if (!existing) {
    return [];
  }
  if (existing.entries && existing.entries.length > 0) {
    return existing.entries.map((entry) => ({ ...entry }));
  }
  const amount = Math.max(0, roundCurrency(existing.usedAmount));
  if (amount <= 0) {
    return [];
  }
  return [
    {
      amount,
      status: existing.status ?? 'posted',
      ...(existing.spentDate !== undefined ? { spentDate: existing.spentDate } : {}),
      updatedAt: existing.updatedAt,
      ...(existing.note !== undefined ? { note: existing.note } : {}),
    },
  ];
}

function buildRecordFromEntries(
  benefitId: string,
  cycleKey: string,
  entries: BenefitRedemptionEntry[],
  skipped: boolean,
  updatedAt: string,
  note?: string,
): BenefitRecord {
  const usedAmount = roundCurrency(
    entries.reduce((sum, entry) => sum + Math.max(0, roundCurrency(entry.amount)), 0),
  );
  let hasPending = false;
  let oldestPendingDate: string | undefined;

  for (const entry of entries) {
    if ((entry.status ?? 'posted') === 'pending' && entry.amount > 0) {
      hasPending = true;
      const candidate =
        toLocalCalendarDateIso(entry.spentDate) ?? toLocalCalendarDateIso(entry.updatedAt);
      if (candidate && (!oldestPendingDate || candidate < oldestPendingDate)) {
        oldestPendingDate = candidate;
      }
    }
  }

  return {
    benefitId,
    cycleKey,
    usedAmount,
    status: hasPending ? 'pending' : 'posted',
    ...(hasPending && oldestPendingDate ? { spentDate: oldestPendingDate } : {}),
    entries,
    skipped,
    updatedAt,
    ...(note !== undefined ? { note } : {}),
  };
}

function createEntityId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function appStoreReducer(state: AppStoreState, action: AppStoreAction): AppStoreState {
  // Strict read-only guard: never mutate state when localStorage contains a newer schemaVersion.
  if (state.loadStatus === 'future-version' && action.type !== 'SET_STORAGE_ERROR') {
    return state;
  }

  switch (action.type) {
    case 'REDEEM_BENEFIT_FULL': {
      const key = makeBenefitRecordKey(action.benefitId, action.cycleKey);
      const existing = state.data.benefitRecords[key];
      const nextRecord: BenefitRecord = {
        benefitId: action.benefitId,
        cycleKey: action.cycleKey,
        usedAmount: Math.max(0, roundCurrency(action.amount)),
        skipped: false,
        updatedAt: action.now,
        note: existing?.note,
      };
      return {
        ...state,
        data: {
          ...state.data,
          lastModified: action.now,
          benefitRecords: {
            ...state.data.benefitRecords,
            [key]: nextRecord,
          },
        },
      };
    }

    case 'REDEEM_BENEFIT_PARTIAL': {
      const key = makeBenefitRecordKey(action.benefitId, action.cycleKey);
      const existing = state.data.benefitRecords[key];
      const delta = Math.max(0, roundCurrency(action.deltaAmount));
      if (delta <= 0) {
        return state;
      }
      const trimmedNote = action.note?.trim();
      const resolvedNote =
        trimmedNote !== undefined ? (trimmedNote.length > 0 ? trimmedNote : undefined) : existing?.note;
      const entryStatus: BenefitRedemptionStatus = action.status ?? 'posted';
      const hasExistingLedgerOrPending =
        Boolean(existing?.entries && existing.entries.length > 0) ||
        existing?.status === 'pending';

      let nextRecord: BenefitRecord;
      if (entryStatus === 'pending' || hasExistingLedgerOrPending) {
        const entries = extractRecordEntries(existing);
        const spentDate =
          toLocalCalendarDateIso(action.spentDate) ??
          toLocalCalendarDateIso(action.now) ??
          getLocalTodayIso();
        entries.push({
          amount: delta,
          status: entryStatus,
          ...(entryStatus === 'pending' || action.spentDate ? { spentDate } : {}),
          updatedAt: action.now,
          ...(trimmedNote ? { note: trimmedNote } : {}),
        });
        nextRecord = buildRecordFromEntries(
          action.benefitId,
          action.cycleKey,
          entries,
          false,
          action.now,
          resolvedNote,
        );
      } else {
        const prevUsed = existing ? existing.usedAmount : 0;
        const nextUsed = Math.max(0, roundCurrency(prevUsed + delta));
        nextRecord = {
          benefitId: action.benefitId,
          cycleKey: action.cycleKey,
          usedAmount: nextUsed,
          skipped: false,
          updatedAt: action.now,
          note: resolvedNote,
        };
      }

      return {
        ...state,
        data: {
          ...state.data,
          lastModified: action.now,
          benefitRecords: {
            ...state.data.benefitRecords,
            [key]: nextRecord,
          },
        },
      };
    }

    case 'MARK_BENEFIT_PENDING': {
      const key = makeBenefitRecordKey(action.benefitId, action.cycleKey);
      const existing = state.data.benefitRecords[key];
      const delta = Math.max(0, roundCurrency(action.deltaAmount));
      if (delta <= 0) {
        return state;
      }
      const trimmedNote = action.note?.trim();
      const resolvedNote =
        trimmedNote !== undefined
          ? trimmedNote.length > 0
            ? trimmedNote
            : existing?.note
          : existing?.note;
      const entries = extractRecordEntries(existing);
      entries.push({
        amount: delta,
        status: 'pending',
        spentDate: action.spentDate,
        updatedAt: action.now,
        ...(trimmedNote ? { note: trimmedNote } : {}),
      });
      const nextRecord = buildRecordFromEntries(
        action.benefitId,
        action.cycleKey,
        entries,
        false,
        action.now,
        resolvedNote,
      );
      return {
        ...state,
        data: {
          ...state.data,
          lastModified: action.now,
          benefitRecords: {
            ...state.data.benefitRecords,
            [key]: nextRecord,
          },
        },
      };
    }

    case 'CONFIRM_BENEFIT_PENDING': {
      const key = makeBenefitRecordKey(action.benefitId, action.cycleKey);
      const existing = state.data.benefitRecords[key];
      if (!existing) {
        return state;
      }

      let nextRecord: BenefitRecord | null = null;
      if (existing.entries && existing.entries.length > 0) {
        let changed = false;
        const updatedEntries = existing.entries.map((entry, idx) => {
          const isPending = (entry.status ?? 'posted') === 'pending';
          const matchesTarget = action.entryIndex === undefined || action.entryIndex === idx;
          if (isPending && matchesTarget) {
            changed = true;
            return {
              ...entry,
              status: 'posted' as const,
              updatedAt: action.now,
            };
          }
          return entry;
        });
        if (!changed) {
          return state;
        }
        nextRecord = buildRecordFromEntries(
          action.benefitId,
          action.cycleKey,
          updatedEntries,
          existing.skipped,
          action.now,
          existing.note,
        );
      } else if (existing.status === 'pending') {
        nextRecord = {
          benefitId: existing.benefitId,
          cycleKey: existing.cycleKey,
          usedAmount: existing.usedAmount,
          status: 'posted',
          skipped: existing.skipped,
          updatedAt: action.now,
          ...(existing.note !== undefined ? { note: existing.note } : {}),
        };
      } else {
        return state;
      }

      return {
        ...state,
        data: {
          ...state.data,
          lastModified: action.now,
          benefitRecords: {
            ...state.data.benefitRecords,
            [key]: nextRecord,
          },
        },
      };
    }

    case 'REVERT_BENEFIT_PENDING': {
      const key = makeBenefitRecordKey(action.benefitId, action.cycleKey);
      const existing = state.data.benefitRecords[key];
      if (!existing) {
        return state;
      }

      const nextRecords = { ...state.data.benefitRecords };
      if (existing.entries && existing.entries.length > 0) {
        let removedAny = false;
        const remainingEntries = existing.entries.filter((entry, idx) => {
          const isPending = (entry.status ?? 'posted') === 'pending';
          const matchesTarget = action.entryIndex === undefined || action.entryIndex === idx;
          if (isPending && matchesTarget) {
            removedAny = true;
            return false;
          }
          return true;
        });
        if (!removedAny) {
          return state;
        }
        if (remainingEntries.length === 0) {
          if (existing.skipped) {
            nextRecords[key] = {
              benefitId: existing.benefitId,
              cycleKey: existing.cycleKey,
              usedAmount: 0,
              skipped: true,
              updatedAt: action.now,
              ...(existing.note !== undefined ? { note: existing.note } : {}),
            };
          } else {
            delete nextRecords[key];
          }
        } else {
          nextRecords[key] = buildRecordFromEntries(
            action.benefitId,
            action.cycleKey,
            remainingEntries,
            existing.skipped,
            action.now,
            existing.note,
          );
        }
      } else if (existing.status === 'pending') {
        if (existing.skipped) {
          nextRecords[key] = {
            benefitId: existing.benefitId,
            cycleKey: existing.cycleKey,
            usedAmount: 0,
            skipped: true,
            updatedAt: action.now,
            ...(existing.note !== undefined ? { note: existing.note } : {}),
          };
        } else {
          delete nextRecords[key];
        }
      } else {
        return state;
      }

      return {
        ...state,
        data: {
          ...state.data,
          lastModified: action.now,
          benefitRecords: nextRecords,
        },
      };
    }

    case 'SKIP_BENEFIT': {
      const key = makeBenefitRecordKey(action.benefitId, action.cycleKey);
      const existing = state.data.benefitRecords[key];
      const nextRecord: BenefitRecord = {
        benefitId: action.benefitId,
        cycleKey: action.cycleKey,
        usedAmount: existing?.usedAmount ?? 0,
        ...(existing?.status !== undefined ? { status: existing.status } : {}),
        ...(existing?.spentDate !== undefined ? { spentDate: existing.spentDate } : {}),
        ...(existing?.entries && existing.entries.length > 0 ? { entries: existing.entries } : {}),
        skipped: true,
        updatedAt: action.now,
        note: existing?.note,
      };
      return {
        ...state,
        data: {
          ...state.data,
          lastModified: action.now,
          benefitRecords: {
            ...state.data.benefitRecords,
            [key]: nextRecord,
          },
        },
      };
    }

    case 'RESTORE_BENEFIT': {
      const key = makeBenefitRecordKey(action.benefitId, action.cycleKey);
      const existing = state.data.benefitRecords[key];
      if (!existing) {
        return state;
      }

      const nextRecords = { ...state.data.benefitRecords };
      if (existing.skipped) {
        // If it was skipped, unskip and preserve any prior partial usage.
        if (existing.usedAmount > 0 || existing.note) {
          nextRecords[key] = {
            ...existing,
            skipped: false,
            updatedAt: action.now,
          };
        } else {
          delete nextRecords[key];
        }
      } else {
        // If it was completed, reset to unused in the current cycle.
        delete nextRecords[key];
      }

      return {
        ...state,
        data: {
          ...state.data,
          lastModified: action.now,
          benefitRecords: nextRecords,
        },
      };
    }

    case 'RESTORE_BENEFIT_RECORD_SNAPSHOT': {
      const key = makeBenefitRecordKey(action.benefitId, action.cycleKey);
      const nextRecords = { ...state.data.benefitRecords };
      const cloned = cloneBenefitRecord(action.record);
      if (cloned) {
        nextRecords[key] = cloned;
      } else {
        delete nextRecords[key];
      }
      return {
        ...state,
        data: {
          ...state.data,
          lastModified: action.now,
          benefitRecords: nextRecords,
        },
      };
    }

    case 'SET_VOUCHER_STATUS': {
      const nextVouchers = state.data.vouchers.map((voucher) =>
        voucher.id === action.voucherId ? { ...voucher, status: action.status } : voucher,
      );
      return {
        ...state,
        data: {
          ...state.data,
          lastModified: action.now,
          vouchers: nextVouchers,
        },
      };
    }

    case 'ADD_VOUCHER': {
      return {
        ...state,
        // Never clear degraded 'recovered' status during routine local edits.
        loadStatus: state.loadStatus === 'empty' ? 'loaded' : state.loadStatus,
        data: {
          ...state.data,
          lastModified: action.now,
          vouchers: [...state.data.vouchers, action.voucher],
        },
      };
    }

    case 'UPDATE_VOUCHER': {
      const nextVouchers = state.data.vouchers.map((voucher) => {
        if (voucher.id !== action.voucherId) {
          return voucher;
        }
        const trimmedCardId =
          action.patch.cardId !== undefined ? action.patch.cardId.trim() : undefined;
        const trimmedCode =
          action.patch.code !== undefined ? action.patch.code.trim() : undefined;
        const trimmedNote =
          action.patch.note !== undefined ? action.patch.note.trim() : undefined;
        const nextExpirationDate =
          action.patch.expirationDate !== undefined
            ? action.patch.expirationDate.trim()
            : voucher.expirationDate;

        let nextStatus: VoucherStatus = action.patch.status ?? voucher.status;
        if (action.patch.status === undefined && action.patch.expirationDate !== undefined) {
          const daysRemaining = calculateDaysRemaining(nextExpirationDate, action.todayIso);
          if (voucher.status === 'active' && daysRemaining < 0) {
            nextStatus = 'expired';
          } else if (voucher.status === 'expired' && daysRemaining >= 0) {
            nextStatus = 'active';
          }
        }

        return {
          ...voucher,
          ...(action.patch.title !== undefined ? { title: action.patch.title.trim() } : {}),
          ...(action.patch.type !== undefined ? { type: action.patch.type } : {}),
          ...(action.patch.value !== undefined
            ? { value: Math.max(0, roundCurrency(action.patch.value)) }
            : {}),
          ...('personalValue' in action.patch
            ? {
                personalValue:
                  action.patch.personalValue !== undefined &&
                  Number.isFinite(action.patch.personalValue)
                    ? Math.max(0, roundCurrency(action.patch.personalValue))
                    : undefined,
              }
            : {}),
          ...(action.patch.currency !== undefined
            ? { currency: action.patch.currency.trim().toUpperCase() || 'USD' }
            : {}),
          expirationDate: nextExpirationDate,
          ...(action.patch.cardId !== undefined
            ? { cardId: trimmedCardId && trimmedCardId.length > 0 ? trimmedCardId : undefined }
            : {}),
          ...(action.patch.code !== undefined
            ? { code: trimmedCode && trimmedCode.length > 0 ? trimmedCode : undefined }
            : {}),
          ...(action.patch.note !== undefined
            ? { note: trimmedNote && trimmedNote.length > 0 ? trimmedNote : undefined }
            : {}),
          status: nextStatus,
        };
      });
      return {
        ...state,
        data: {
          ...state.data,
          lastModified: action.now,
          vouchers: nextVouchers,
        },
      };
    }

    case 'DELETE_VOUCHER': {
      const nextVouchers = state.data.vouchers.filter((voucher) => voucher.id !== action.voucherId);
      return {
        ...state,
        data: {
          ...state.data,
          lastModified: action.now,
          vouchers: nextVouchers,
        },
      };
    }

    case 'SYNC_EXPIRED_VOUCHERS': {
      const { vouchers, expiredIds } = expireOverdueVouchers(state.data.vouchers, action.todayIso);
      if (expiredIds.length === 0) {
        return state;
      }
      // Preserve lastModified so passive date rollovers never trigger false sync conflicts.
      return {
        ...state,
        data: {
          ...state.data,
          vouchers,
        },
      };
    }

    case 'ADD_CARD_WITH_BENEFITS': {
      return {
        ...state,
        // Never clear degraded 'recovered' status during routine local edits.
        loadStatus: state.loadStatus === 'empty' ? 'loaded' : state.loadStatus,
        data: {
          ...state.data,
          lastModified: action.now,
          cards: [...state.data.cards, action.card],
          benefits: [...state.data.benefits, ...action.benefits],
        },
      };
    }

    case 'UPDATE_CARD': {
      const nextCards = state.data.cards.map((card) => {
        if (card.id !== action.cardId) {
          return card;
        }
        return {
          ...card,
          ...(action.patch.name !== undefined ? { name: action.patch.name.trim() } : {}),
          ...(action.patch.issuer !== undefined ? { issuer: action.patch.issuer.trim() } : {}),
          ...(action.patch.nickname !== undefined ? { nickname: action.patch.nickname.trim() } : {}),
          ...(action.patch.annualFee !== undefined
            ? { annualFee: Math.max(0, roundCurrency(action.patch.annualFee)) }
            : {}),
          ...(action.patch.anniversaryDate !== undefined
            ? { anniversaryDate: action.patch.anniversaryDate.trim() }
            : {}),
          ...(action.patch.color !== undefined ? { color: action.patch.color.trim() } : {}),
        };
      });
      return {
        ...state,
        data: {
          ...state.data,
          lastModified: action.now,
          cards: nextCards,
        },
      };
    }

    case 'SET_CARD_ARCHIVED': {
      const nextCards = state.data.cards.map((card) =>
        card.id === action.cardId ? { ...card, archived: action.archived } : card,
      );
      return {
        ...state,
        data: {
          ...state.data,
          lastModified: action.now,
          cards: nextCards,
        },
      };
    }

    case 'DELETE_CARD': {
      const removedBenefitIds = new Set(
        state.data.benefits
          .filter((benefit) => benefit.cardId === action.cardId)
          .map((benefit) => benefit.id),
      );
      const nextCards = state.data.cards.filter((card) => card.id !== action.cardId);
      const nextBenefits = state.data.benefits.filter((benefit) => benefit.cardId !== action.cardId);

      const nextRecords: Record<string, BenefitRecord> = {};
      for (const [key, record] of Object.entries(state.data.benefitRecords)) {
        if (!removedBenefitIds.has(record.benefitId)) {
          nextRecords[key] = record;
        }
      }

      const nextVouchers = state.data.vouchers.map((voucher) =>
        voucher.cardId === action.cardId ? { ...voucher, cardId: undefined } : voucher,
      );

      return {
        ...state,
        data: {
          ...state.data,
          lastModified: action.now,
          cards: nextCards,
          benefits: nextBenefits,
          benefitRecords: nextRecords,
          vouchers: nextVouchers,
        },
      };
    }

    case 'UPSERT_RENEWAL_REVIEW': {
      const nextCards = state.data.cards.map((card) => {
        if (card.id !== action.cardId) {
          return card;
        }
        const existing = card.renewalReviews ?? [];
        const matchIndex = existing.findIndex(
          (item) =>
            item.id === action.review.id || item.cycleYear === action.review.cycleYear,
        );
        const nextReviews =
          matchIndex >= 0
            ? existing.map((item, idx) => (idx === matchIndex ? action.review : item))
            : [...existing, action.review];
        nextReviews.sort((a, b) => b.cycleYear - a.cycleYear);
        return {
          ...card,
          renewalReviews: nextReviews,
        };
      });
      return {
        ...state,
        data: {
          ...state.data,
          lastModified: action.now,
          cards: nextCards,
        },
      };
    }

    case 'DELETE_RENEWAL_REVIEW': {
      const nextCards = state.data.cards.map((card) => {
        if (card.id !== action.cardId) {
          return card;
        }
        const nextReviews = (card.renewalReviews ?? []).filter(
          (item) => item.id !== action.reviewId,
        );
        return {
          ...card,
          renewalReviews: nextReviews.length > 0 ? nextReviews : undefined,
        };
      });
      return {
        ...state,
        data: {
          ...state.data,
          lastModified: action.now,
          cards: nextCards,
        },
      };
    }

    case 'ADD_BENEFIT': {
      const benefitToAdd: Benefit = action.benefit.presetBenefitId
        ? action.benefit
        : { ...action.benefit, isCustom: action.benefit.isCustom ?? true };
      return {
        ...state,
        data: {
          ...state.data,
          lastModified: action.now,
          benefits: [...state.data.benefits, benefitToAdd],
        },
      };
    }

    case 'UPDATE_BENEFIT': {
      const nextBenefits = state.data.benefits.map((benefit) => {
        if (benefit.id !== action.benefitId) {
          return benefit;
        }
        const nextTitle =
          action.patch.title !== undefined ? action.patch.title.trim() : benefit.title;
        const nextCategory =
          action.patch.category !== undefined ? action.patch.category.trim() : benefit.category;
        const nextAmount =
          action.patch.amount !== undefined
            ? Math.max(0, roundCurrency(action.patch.amount))
            : benefit.amount;
        const nextCurrency =
          action.patch.currency !== undefined
            ? action.patch.currency.trim().toUpperCase() || 'USD'
            : benefit.currency;
        const nextFrequency =
          action.patch.frequency !== undefined ? action.patch.frequency : benefit.frequency;
        const hasNotesPatch = 'notes' in action.patch;
        const trimmedNotes =
          action.patch.notes !== undefined ? action.patch.notes.trim() : undefined;
        const nextNotes = hasNotesPatch
          ? trimmedNotes && trimmedNotes.length > 0
            ? trimmedNotes
            : undefined
          : benefit.notes;

        const editedSet = new Set<BenefitEditableField>(benefit.userEditedFields ?? []);
        if (action.patch.title !== undefined && nextTitle !== benefit.title) {
          editedSet.add('title');
        }
        if (action.patch.category !== undefined && nextCategory !== benefit.category) {
          editedSet.add('category');
        }
        if (action.patch.amount !== undefined && nextAmount !== benefit.amount) {
          editedSet.add('amount');
        }
        if (action.patch.currency !== undefined && nextCurrency !== benefit.currency) {
          editedSet.add('currency');
        }
        if (action.patch.frequency !== undefined && nextFrequency !== benefit.frequency) {
          editedSet.add('frequency');
        }
        if (
          hasNotesPatch &&
          (nextNotes?.trim() || undefined) !== (benefit.notes?.trim() || undefined)
        ) {
          editedSet.add('notes');
        }

        const nextUserEditedFields = editedSet.size > 0 ? Array.from(editedSet) : undefined;

        return {
          ...benefit,
          title: nextTitle,
          category: nextCategory,
          amount: nextAmount,
          ...('personalValue' in action.patch
            ? {
                personalValue:
                  action.patch.personalValue !== undefined &&
                  Number.isFinite(action.patch.personalValue)
                    ? Math.max(0, roundCurrency(action.patch.personalValue))
                    : undefined,
              }
            : {}),
          currency: nextCurrency,
          frequency: nextFrequency,
          ...(hasNotesPatch ? { notes: nextNotes } : {}),
          ...(nextUserEditedFields !== undefined
            ? { userEditedFields: nextUserEditedFields }
            : {}),
        };
      });
      return {
        ...state,
        data: {
          ...state.data,
          lastModified: action.now,
          benefits: nextBenefits,
        },
      };
    }

    case 'DELETE_BENEFIT': {
      const targetBenefit = state.data.benefits.find((benefit) => benefit.id === action.benefitId);
      const nextBenefits = state.data.benefits.filter((benefit) => benefit.id !== action.benefitId);
      const nextRecords: Record<string, BenefitRecord> = {};
      for (const [key, record] of Object.entries(state.data.benefitRecords)) {
        if (record.benefitId !== action.benefitId) {
          nextRecords[key] = record;
        }
      }

      const nextCards =
        targetBenefit?.presetBenefitId
          ? state.data.cards.map((card) => {
              if (card.id !== targetBenefit.cardId) {
                return card;
              }
              const existingDismissed = card.dismissedPresetBenefitIds ?? [];
              if (existingDismissed.includes(targetBenefit.presetBenefitId!)) {
                return card;
              }
              return {
                ...card,
                dismissedPresetBenefitIds: [...existingDismissed, targetBenefit.presetBenefitId!],
              };
            })
          : state.data.cards;

      return {
        ...state,
        data: {
          ...state.data,
          lastModified: action.now,
          cards: nextCards,
          benefits: nextBenefits,
          benefitRecords: nextRecords,
        },
      };
    }

    case 'REPLACE_APP_DATA': {
      return {
        ...state,
        loadStatus: 'loaded',
        storageError: undefined,
        data: action.payload,
      };
    }

    case 'APPLY_PRESET_SYNC': {
      return {
        ...state,
        data: action.preserveLastModified
          ? {
              ...action.payload,
              lastModified: state.data.lastModified,
            }
          : action.payload,
      };
    }

    case 'LOAD_DEMO_DATA': {
      return {
        ...state,
        loadStatus: 'loaded',
        storageError: undefined,
        data: {
          ...action.payload,
          lastModified: action.now,
        },
      };
    }

    case 'CLEAR_ALL_DATA': {
      return {
        ...state,
        loadStatus: 'empty',
        storageError: undefined,
        data: createEmptyAppData(action.now),
      };
    }

    case 'ACKNOWLEDGE_RECOVERY': {
      if (state.loadStatus !== 'recovered') {
        return state;
      }
      return {
        ...state,
        loadStatus: 'loaded',
        storageError: undefined,
      };
    }

    case 'SET_STORAGE_ERROR': {
      return {
        ...state,
        storageError: action.error,
      };
    }
  }
}

export interface AppStoreContextValue {
  data: AppData;
  /** Reactive local calendar date (`YYYY-MM-DD`), auto-refreshed across local midnight & foreground resume. */
  todayIso: string;
  loadStatus: LoadAppDataResult['status'];
  isReadOnly: boolean;
  detectedSchemaVersion?: number;
  storageError?: string;
  isDemoDataLoaded: boolean;
  valuationMode: ValuationMode;
  setValuationMode: (mode: ValuationMode) => void;
  lastPresetSyncResult: PresetSyncResult | null;
  dismissPresetSyncBanner: () => void;
  syncPresetBenefits: (options?: { resetDismissed?: boolean }) => PresetSyncResult;
  redeemBenefitFull: (benefitId: string, cycleKey: string, amount: number) => void;
  redeemBenefitPartial: (
    benefitId: string,
    cycleKey: string,
    deltaAmount: number,
    note?: string,
    options?: { status?: BenefitRedemptionStatus; spentDate?: string },
  ) => void;
  markBenefitPending: (
    benefitId: string,
    cycleKey: string,
    deltaAmount: number,
    spentDate?: string,
    note?: string,
  ) => void;
  confirmBenefitPending: (benefitId: string, cycleKey: string, entryIndex?: number) => void;
  revertBenefitPending: (benefitId: string, cycleKey: string, entryIndex?: number) => void;
  skipBenefit: (benefitId: string, cycleKey: string) => void;
  restoreBenefit: (benefitId: string, cycleKey: string) => void;
  restoreBenefitRecordSnapshot: (
    benefitId: string,
    cycleKey: string,
    record: BenefitRecord | undefined,
  ) => void;
  markVoucherUsed: (voucherId: string) => void;
  restoreVoucher: (voucherId: string) => void;
  restoreVoucherSnapshot: (voucherId: string, status: VoucherStatus) => void;
  addVoucher: (draft: VoucherDraft) => string;
  updateVoucher: (voucherId: string, patch: VoucherUpdatePatch) => void;
  deleteVoucher: (voucherId: string) => void;
  addCardWithBenefits: (cardDraft: CardDraft, benefitDrafts?: readonly BenefitDraft[]) => string;
  updateCard: (cardId: string, patch: CardUpdatePatch) => void;
  setCardArchived: (cardId: string, archived: boolean) => void;
  deleteCard: (cardId: string) => void;
  upsertRenewalReview: (cardId: string, draft: RenewalReviewDraft) => string;
  deleteRenewalReview: (cardId: string, reviewId: string) => void;
  addBenefit: (cardId: string, benefitDraft: BenefitDraft) => string;
  updateBenefit: (benefitId: string, patch: BenefitUpdatePatch) => void;
  deleteBenefit: (benefitId: string) => void;
  replaceAppData: (payload: AppData) => void;
  acknowledgeRecovery: () => void;
  loadDemoData: () => void;
  clearAllData: () => void;
}

const AppStoreContext = createContext<AppStoreContextValue | null>(null);

function initializeState(): AppStoreState {
  const result = loadAppDataWithStatus();
  return {
    data: result.data,
    loadStatus: result.status,
    storageError: result.error,
    detectedSchemaVersion: result.detectedSchemaVersion,
  };
}

export function AppStoreProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(appStoreReducer, undefined, initializeState);
  const todayIso = useTodayIso();
  const [valuationMode, setValuationModeState] = useState<ValuationMode>(() => readValuationMode());
  const [lastPresetSyncResult, setLastPresetSyncResult] = useState<PresetSyncResult | null>(null);
  const isFirstRender = useRef(true);
  const skipNextSave = useRef(false);
  const didRunInitialPresetSync = useRef(false);

  // Automatically sync user cards against updated built-in card presets on app startup.
  useEffect(() => {
    if (didRunInitialPresetSync.current) {
      return;
    }
    didRunInitialPresetSync.current = true;
    if (state.loadStatus === 'future-version' || state.data.cards.length === 0) {
      return;
    }
    const nowDate = new Date();
    const resolvedPresets = resolveCardPresetsForDate(CARD_PRESETS, nowDate);
    const syncResult = syncAppDataWithPresets(state.data, resolvedPresets, {
      // Passive startup sync must never advance `lastModified`; only user actions bump it.
      now: state.data.lastModified,
    });
    if (syncResult.data !== state.data) {
      dispatch({
        type: 'APPLY_PRESET_SYNC',
        payload: syncResult.data,
        preserveLastModified: true,
      });
    }
    if (syncResult.changed) {
      setLastPresetSyncResult(syncResult);
    }
  }, [state.data, state.loadStatus]);

  // Automatically mark overdue active vouchers as expired in state & localStorage.
  useEffect(() => {
    if (state.loadStatus === 'future-version') {
      return;
    }
    const { expiredIds } = expireOverdueVouchers(state.data.vouchers, todayIso);
    if (expiredIds.length > 0) {
      dispatch({ type: 'SYNC_EXPIRED_VOUCHERS', todayIso });
    }
  }, [state.data.vouchers, state.loadStatus, todayIso]);

  // Persist every state change to localStorage automatically.
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    if (state.loadStatus === 'future-version') {
      return;
    }
    if (skipNextSave.current) {
      skipNextSave.current = false;
      return;
    }
    const result = saveAppData(state.data, undefined, state.data.lastModified);
    if (!result.ok && result.error) {
      dispatch({ type: 'SET_STORAGE_ERROR', error: result.error });
    }
  }, [state.data, state.loadStatus]);

  const redeemBenefitFull = useCallback((benefitId: string, cycleKey: string, amount: number) => {
    dispatch({
      type: 'REDEEM_BENEFIT_FULL',
      benefitId,
      cycleKey,
      amount,
      now: new Date().toISOString(),
    });
  }, []);

  const redeemBenefitPartial = useCallback(
    (
      benefitId: string,
      cycleKey: string,
      deltaAmount: number,
      note?: string,
      options?: { status?: BenefitRedemptionStatus; spentDate?: string },
    ) => {
      const nowDate = new Date();
      const defaultSpentDate = formatCalendarDate(parseDateInput(nowDate));
      dispatch({
        type: 'REDEEM_BENEFIT_PARTIAL',
        benefitId,
        cycleKey,
        deltaAmount,
        note,
        status: options?.status,
        spentDate:
          options?.spentDate?.trim() || (options?.status === 'pending' ? defaultSpentDate : undefined),
        now: nowDate.toISOString(),
      });
    },
    [],
  );

  const markBenefitPending = useCallback(
    (benefitId: string, cycleKey: string, deltaAmount: number, spentDate?: string, note?: string) => {
      const nowDate = new Date();
      const resolvedSpentDate = spentDate?.trim() || formatCalendarDate(parseDateInput(nowDate));
      dispatch({
        type: 'MARK_BENEFIT_PENDING',
        benefitId,
        cycleKey,
        deltaAmount,
        spentDate: resolvedSpentDate,
        note,
        now: nowDate.toISOString(),
      });
    },
    [],
  );

  const confirmBenefitPending = useCallback(
    (benefitId: string, cycleKey: string, entryIndex?: number) => {
      dispatch({
        type: 'CONFIRM_BENEFIT_PENDING',
        benefitId,
        cycleKey,
        entryIndex,
        now: new Date().toISOString(),
      });
    },
    [],
  );

  const revertBenefitPending = useCallback(
    (benefitId: string, cycleKey: string, entryIndex?: number) => {
      dispatch({
        type: 'REVERT_BENEFIT_PENDING',
        benefitId,
        cycleKey,
        entryIndex,
        now: new Date().toISOString(),
      });
    },
    [],
  );

  const skipBenefit = useCallback((benefitId: string, cycleKey: string) => {
    dispatch({
      type: 'SKIP_BENEFIT',
      benefitId,
      cycleKey,
      now: new Date().toISOString(),
    });
  }, []);

  const restoreBenefit = useCallback((benefitId: string, cycleKey: string) => {
    dispatch({
      type: 'RESTORE_BENEFIT',
      benefitId,
      cycleKey,
      now: new Date().toISOString(),
    });
  }, []);

  const restoreBenefitRecordSnapshot = useCallback(
    (benefitId: string, cycleKey: string, record: BenefitRecord | undefined) => {
      dispatch({
        type: 'RESTORE_BENEFIT_RECORD_SNAPSHOT',
        benefitId,
        cycleKey,
        record,
        now: new Date().toISOString(),
      });
    },
    [],
  );

  const markVoucherUsed = useCallback((voucherId: string) => {
    dispatch({
      type: 'SET_VOUCHER_STATUS',
      voucherId,
      status: 'used',
      now: new Date().toISOString(),
    });
  }, []);

  const restoreVoucher = useCallback(
    (voucherId: string) => {
      const target = state.data.vouchers.find((v) => v.id === voucherId);
      const todayIso = formatCalendarDate(parseDateInput(new Date()));
      const nextStatus: VoucherStatus =
        target && calculateDaysRemaining(target.expirationDate, todayIso) < 0
          ? 'expired'
          : 'active';
      dispatch({
        type: 'SET_VOUCHER_STATUS',
        voucherId,
        status: nextStatus,
        now: new Date().toISOString(),
      });
    },
    [state.data.vouchers],
  );

  const restoreVoucherSnapshot = useCallback((voucherId: string, status: VoucherStatus) => {
    dispatch({
      type: 'SET_VOUCHER_STATUS',
      voucherId,
      status,
      now: new Date().toISOString(),
    });
  }, []);

  const addVoucher = useCallback((draft: VoucherDraft): string => {
    const now = new Date().toISOString();
    const todayIso = formatCalendarDate(parseDateInput(new Date()));
    const voucherId = createEntityId('vch');
    const trimmedCardId = draft.cardId?.trim();
    const trimmedCode = draft.code?.trim();
    const trimmedNote = draft.note?.trim();
    const expirationDate = draft.expirationDate.trim();
    const status: VoucherStatus =
      calculateDaysRemaining(expirationDate, todayIso) < 0 ? 'expired' : 'active';

    const voucher: Voucher = {
      id: voucherId,
      ...(trimmedCardId ? { cardId: trimmedCardId } : {}),
      title: draft.title.trim(),
      type: draft.type,
      value: Math.max(0, roundCurrency(draft.value)),
      ...(draft.personalValue !== undefined && Number.isFinite(draft.personalValue)
        ? { personalValue: Math.max(0, roundCurrency(draft.personalValue)) }
        : {}),
      currency: draft.currency.trim().toUpperCase() || 'USD',
      expirationDate,
      ...(trimmedCode ? { code: trimmedCode } : {}),
      ...(trimmedNote ? { note: trimmedNote } : {}),
      status,
    };

    dispatch({
      type: 'ADD_VOUCHER',
      voucher,
      now,
    });
    return voucherId;
  }, []);

  const updateVoucher = useCallback((voucherId: string, patch: VoucherUpdatePatch) => {
    const now = new Date().toISOString();
    const todayIso = formatCalendarDate(parseDateInput(new Date()));
    dispatch({
      type: 'UPDATE_VOUCHER',
      voucherId,
      patch,
      todayIso,
      now,
    });
  }, []);

  const deleteVoucher = useCallback((voucherId: string) => {
    dispatch({
      type: 'DELETE_VOUCHER',
      voucherId,
      now: new Date().toISOString(),
    });
  }, []);

  const addCardWithBenefits = useCallback(
    (cardDraft: CardDraft, benefitDrafts: readonly BenefitDraft[] = []): string => {
      const now = new Date().toISOString();
      const cardId = createEntityId('card');
      const card: Card = {
        id: cardId,
        name: cardDraft.name.trim(),
        issuer: cardDraft.issuer.trim(),
        nickname: cardDraft.nickname.trim(),
        annualFee: Math.max(0, roundCurrency(cardDraft.annualFee)),
        anniversaryDate: cardDraft.anniversaryDate.trim(),
        color: cardDraft.color.trim() || '#334155',
        archived: false,
        createdAt: now,
        ...(cardDraft.presetId ? { presetId: cardDraft.presetId } : {}),
        ...(cardDraft.dismissedPresetBenefitIds && cardDraft.dismissedPresetBenefitIds.length > 0
          ? { dismissedPresetBenefitIds: [...cardDraft.dismissedPresetBenefitIds] }
          : {}),
      };
      const benefits: Benefit[] = benefitDrafts.map((draft) => {
        const title = draft.title.trim();
        const category = draft.category.trim() || '其他';
        const amount = Math.max(0, roundCurrency(draft.amount));
        const currency = draft.currency.trim().toUpperCase() || 'USD';
        const trimmedNotes = draft.notes?.trim();
        const trimmedPresetNotes = draft.presetNotes?.trim();

        if (draft.presetBenefitId) {
          const resolvedPresetNotes = trimmedPresetNotes || trimmedNotes;
          const snapshot: BenefitPresetSyncSnapshot = draft.presetSyncedSnapshot ?? {
            title,
            category,
            amount,
            currency,
            frequency: draft.frequency,
            ...(resolvedPresetNotes ? { notes: resolvedPresetNotes } : {}),
          };
          return {
            id: createEntityId('ben'),
            cardId,
            title,
            category,
            amount,
            ...(draft.personalValue !== undefined && Number.isFinite(draft.personalValue)
              ? { personalValue: Math.max(0, roundCurrency(draft.personalValue)) }
              : {}),
            currency,
            frequency: draft.frequency,
            ...(trimmedPresetNotes && trimmedNotes && trimmedNotes !== trimmedPresetNotes
              ? { notes: trimmedNotes }
              : {}),
            presetBenefitId: draft.presetBenefitId,
            ...(resolvedPresetNotes ? { presetNotes: resolvedPresetNotes } : {}),
            presetSyncedSnapshot: snapshot,
          };
        }

        return {
          id: createEntityId('ben'),
          cardId,
          title,
          category,
          amount,
          ...(draft.personalValue !== undefined && Number.isFinite(draft.personalValue)
            ? { personalValue: Math.max(0, roundCurrency(draft.personalValue)) }
            : {}),
          currency,
          frequency: draft.frequency,
          ...(trimmedNotes ? { notes: trimmedNotes } : {}),
          isCustom: true,
        };
      });
      dispatch({
        type: 'ADD_CARD_WITH_BENEFITS',
        card,
        benefits,
        now,
      });
      return cardId;
    },
    [],
  );

  const updateCard = useCallback((cardId: string, patch: CardUpdatePatch) => {
    dispatch({
      type: 'UPDATE_CARD',
      cardId,
      patch,
      now: new Date().toISOString(),
    });
  }, []);

  const setCardArchived = useCallback((cardId: string, archived: boolean) => {
    dispatch({
      type: 'SET_CARD_ARCHIVED',
      cardId,
      archived,
      now: new Date().toISOString(),
    });
  }, []);

  const deleteCard = useCallback((cardId: string) => {
    dispatch({
      type: 'DELETE_CARD',
      cardId,
      now: new Date().toISOString(),
    });
  }, []);

  const upsertRenewalReview = useCallback(
    (cardId: string, draft: RenewalReviewDraft): string => {
      const now = new Date().toISOString();
      const reviewId = draft.id?.trim() || createEntityId('rev');
      const trimmedNote = draft.note?.trim();
      const trimmedOfferSummary = draft.retentionOffer?.summary?.trim();
      const trimmedOfferDeadline = draft.retentionOffer?.deadline?.trim();
      const normalizedOffer: RetentionOffer | undefined = trimmedOfferSummary
        ? {
            summary: trimmedOfferSummary,
            ...(draft.retentionOffer?.bonusValue !== undefined &&
            Number.isFinite(draft.retentionOffer.bonusValue)
              ? { bonusValue: Math.max(0, roundCurrency(draft.retentionOffer.bonusValue)) }
              : {}),
            ...(draft.retentionOffer?.minSpend !== undefined &&
            Number.isFinite(draft.retentionOffer.minSpend)
              ? { minSpend: Math.max(0, roundCurrency(draft.retentionOffer.minSpend)) }
              : {}),
            ...(trimmedOfferDeadline ? { deadline: trimmedOfferDeadline } : {}),
          }
        : undefined;

      const review: RenewalReview = {
        id: reviewId,
        cycleYear: draft.cycleYear,
        anniversaryDate: draft.anniversaryDate.trim(),
        annualFee: Math.max(0, roundCurrency(draft.annualFee)),
        decision: draft.decision,
        ...(draft.decision !== 'undecided' ? { decidedAt: now } : {}),
        ...(normalizedOffer !== undefined ? { retentionOffer: normalizedOffer } : {}),
        ...(trimmedNote ? { note: trimmedNote } : {}),
      };

      dispatch({
        type: 'UPSERT_RENEWAL_REVIEW',
        cardId,
        review,
        now,
      });
      return reviewId;
    },
    [],
  );

  const deleteRenewalReview = useCallback((cardId: string, reviewId: string) => {
    dispatch({
      type: 'DELETE_RENEWAL_REVIEW',
      cardId,
      reviewId,
      now: new Date().toISOString(),
    });
  }, []);

  const addBenefit = useCallback((cardId: string, benefitDraft: BenefitDraft): string => {
    const now = new Date().toISOString();
    const benefitId = createEntityId('ben');
    const trimmedNotes = benefitDraft.notes?.trim();
    const benefit: Benefit = {
      id: benefitId,
      cardId,
      title: benefitDraft.title.trim(),
      category: benefitDraft.category.trim() || '其他',
      amount: Math.max(0, roundCurrency(benefitDraft.amount)),
      ...(benefitDraft.personalValue !== undefined && Number.isFinite(benefitDraft.personalValue)
        ? { personalValue: Math.max(0, roundCurrency(benefitDraft.personalValue)) }
        : {}),
      currency: benefitDraft.currency.trim().toUpperCase() || 'USD',
      frequency: benefitDraft.frequency,
      ...(trimmedNotes ? { notes: trimmedNotes } : {}),
      ...(benefitDraft.presetBenefitId
        ? { presetBenefitId: benefitDraft.presetBenefitId }
        : { isCustom: true }),
    };
    dispatch({
      type: 'ADD_BENEFIT',
      benefit,
      now,
    });
    return benefitId;
  }, []);

  const updateBenefit = useCallback((benefitId: string, patch: BenefitUpdatePatch) => {
    dispatch({
      type: 'UPDATE_BENEFIT',
      benefitId,
      patch,
      now: new Date().toISOString(),
    });
  }, []);

  const deleteBenefit = useCallback((benefitId: string) => {
    dispatch({
      type: 'DELETE_BENEFIT',
      benefitId,
      now: new Date().toISOString(),
    });
  }, []);

  const replaceAppData = useCallback((payload: AppData) => {
    dispatch({
      type: 'REPLACE_APP_DATA',
      payload,
    });
  }, []);

  const acknowledgeRecovery = useCallback(() => {
    dispatch({
      type: 'ACKNOWLEDGE_RECOVERY',
    });
  }, []);

  const loadDemoData = useCallback(() => {
    if (state.loadStatus === 'future-version') {
      return;
    }
    // Disable Google Drive auto-sync and clear all sync baselines BEFORE mutating state
    // so synthetic demo data can never auto-upload and clobber cloud backups.
    resetSyncBaselinesForLocalReset();
    const now = new Date();
    const demo = createDemoAppData(now);
    dispatch({
      type: 'LOAD_DEMO_DATA',
      payload: demo,
      now: now.toISOString(),
    });
  }, [state.loadStatus]);

  const clearAllData = useCallback(() => {
    if (state.loadStatus === 'future-version') {
      return;
    }
    // Disable Google Drive auto-sync and clear all sync baselines BEFORE clearing local data
    // so an empty portfolio can never auto-upload and overwrite cloud backups.
    resetSyncBaselinesForLocalReset();
    skipNextSave.current = true;
    clearAppData();
    setLastPresetSyncResult(null);
    dispatch({
      type: 'CLEAR_ALL_DATA',
      now: new Date().toISOString(),
    });
  }, [state.loadStatus]);

  const dismissPresetSyncBanner = useCallback(() => {
    setLastPresetSyncResult(null);
  }, []);

  const setValuationMode = useCallback((mode: ValuationMode) => {
    setValuationModeState(mode);
    writeValuationMode(mode);
  }, []);

  const syncPresetBenefits = useCallback(
    (options?: { resetDismissed?: boolean }): PresetSyncResult => {
      if (state.loadStatus === 'future-version') {
        return {
          data: state.data,
          changed: false,
          totalAdded: 0,
          totalUpdated: 0,
          totalRemoved: 0,
          cardDetails: [],
        };
      }
      const nowDate = new Date();
      const resolvedPresets = resolveCardPresetsForDate(CARD_PRESETS, nowDate);
      const syncResult = syncAppDataWithPresets(state.data, resolvedPresets, {
        now: nowDate.toISOString(),
        resetDismissed: options?.resetDismissed ?? false,
      });
      if (syncResult.data !== state.data) {
        dispatch({ type: 'APPLY_PRESET_SYNC', payload: syncResult.data });
      }
      if (syncResult.changed) {
        setLastPresetSyncResult(syncResult);
      }
      return syncResult;
    },
    [state.data, state.loadStatus],
  );

  const isDemoDataLoaded = useMemo(
    () =>
      state.data.cards.length > 0 &&
      state.data.cards.every((card) => card.id.startsWith('demo-card-')),
    [state.data.cards],
  );

  const isReadOnly = state.loadStatus === 'future-version';

  const value = useMemo<AppStoreContextValue>(
    () => ({
      data: state.data,
      todayIso,
      loadStatus: state.loadStatus,
      isReadOnly,
      detectedSchemaVersion: state.detectedSchemaVersion,
      storageError: state.storageError,
      isDemoDataLoaded,
      valuationMode,
      setValuationMode,
      lastPresetSyncResult,
      dismissPresetSyncBanner,
      syncPresetBenefits,
      redeemBenefitFull,
      redeemBenefitPartial,
      markBenefitPending,
      confirmBenefitPending,
      revertBenefitPending,
      skipBenefit,
      restoreBenefit,
      restoreBenefitRecordSnapshot,
      markVoucherUsed,
      restoreVoucher,
      restoreVoucherSnapshot,
      addVoucher,
      updateVoucher,
      deleteVoucher,
      addCardWithBenefits,
      updateCard,
      setCardArchived,
      deleteCard,
      upsertRenewalReview,
      deleteRenewalReview,
      addBenefit,
      updateBenefit,
      deleteBenefit,
      replaceAppData,
      acknowledgeRecovery,
      loadDemoData,
      clearAllData,
    }),
    [
      state.data,
      todayIso,
      state.loadStatus,
      isReadOnly,
      state.detectedSchemaVersion,
      state.storageError,
      isDemoDataLoaded,
      valuationMode,
      setValuationMode,
      lastPresetSyncResult,
      dismissPresetSyncBanner,
      syncPresetBenefits,
      redeemBenefitFull,
      redeemBenefitPartial,
      markBenefitPending,
      confirmBenefitPending,
      revertBenefitPending,
      skipBenefit,
      restoreBenefit,
      restoreBenefitRecordSnapshot,
      markVoucherUsed,
      restoreVoucher,
      restoreVoucherSnapshot,
      addVoucher,
      updateVoucher,
      deleteVoucher,
      addCardWithBenefits,
      updateCard,
      setCardArchived,
      deleteCard,
      upsertRenewalReview,
      deleteRenewalReview,
      addBenefit,
      updateBenefit,
      deleteBenefit,
      replaceAppData,
      acknowledgeRecovery,
      loadDemoData,
      clearAllData,
    ],
  );

  return createElement(AppStoreContext.Provider, { value }, children);
}

export function useAppStore(): AppStoreContextValue {
  const ctx = useContext(AppStoreContext);
  if (!ctx) {
    throw new Error('useAppStore must be used within an AppStoreProvider.');
  }
  return ctx;
}
