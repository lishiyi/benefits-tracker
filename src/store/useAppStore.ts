import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  type ReactNode,
} from 'react';
import { createDemoAppData } from '../data/demoData';
import {
  clearAppData,
  createEmptyAppData,
  loadAppDataWithStatus,
  saveAppData,
  type LoadAppDataResult,
} from '../storage/localStore';
import {
  makeBenefitRecordKey,
  type AppData,
  type BenefitRecord,
} from '../types/models';

export interface AppStoreState {
  data: AppData;
  loadStatus: LoadAppDataResult['status'];
  storageError?: string;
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
      type: 'SET_VOUCHER_STATUS';
      voucherId: string;
      status: 'active' | 'used' | 'expired';
      now: string;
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
      type: 'SET_STORAGE_ERROR';
      error?: string;
    };

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

export function appStoreReducer(state: AppStoreState, action: AppStoreAction): AppStoreState {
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
      const prevUsed = existing ? existing.usedAmount : 0;
      const nextUsed = Math.max(0, roundCurrency(prevUsed + action.deltaAmount));
      const trimmedNote = action.note?.trim();
      const nextRecord: BenefitRecord = {
        benefitId: action.benefitId,
        cycleKey: action.cycleKey,
        usedAmount: nextUsed,
        skipped: false,
        updatedAt: action.now,
        note: trimmedNote !== undefined ? (trimmedNote.length > 0 ? trimmedNote : undefined) : existing?.note,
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

    case 'SKIP_BENEFIT': {
      const key = makeBenefitRecordKey(action.benefitId, action.cycleKey);
      const existing = state.data.benefitRecords[key];
      const nextRecord: BenefitRecord = {
        benefitId: action.benefitId,
        cycleKey: action.cycleKey,
        usedAmount: existing?.usedAmount ?? 0,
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
  loadStatus: LoadAppDataResult['status'];
  storageError?: string;
  isDemoDataLoaded: boolean;
  redeemBenefitFull: (benefitId: string, cycleKey: string, amount: number) => void;
  redeemBenefitPartial: (benefitId: string, cycleKey: string, deltaAmount: number, note?: string) => void;
  skipBenefit: (benefitId: string, cycleKey: string) => void;
  restoreBenefit: (benefitId: string, cycleKey: string) => void;
  markVoucherUsed: (voucherId: string) => void;
  restoreVoucher: (voucherId: string) => void;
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
  };
}

export function AppStoreProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(appStoreReducer, undefined, initializeState);
  const isFirstRender = useRef(true);
  const skipNextSave = useRef(false);

  // Persist every state change to localStorage automatically.
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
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
  }, [state.data]);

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
    (benefitId: string, cycleKey: string, deltaAmount: number, note?: string) => {
      dispatch({
        type: 'REDEEM_BENEFIT_PARTIAL',
        benefitId,
        cycleKey,
        deltaAmount,
        note,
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

  const markVoucherUsed = useCallback((voucherId: string) => {
    dispatch({
      type: 'SET_VOUCHER_STATUS',
      voucherId,
      status: 'used',
      now: new Date().toISOString(),
    });
  }, []);

  const restoreVoucher = useCallback((voucherId: string) => {
    dispatch({
      type: 'SET_VOUCHER_STATUS',
      voucherId,
      status: 'active',
      now: new Date().toISOString(),
    });
  }, []);

  const loadDemoData = useCallback(() => {
    const now = new Date();
    const demo = createDemoAppData(now);
    dispatch({
      type: 'LOAD_DEMO_DATA',
      payload: demo,
      now: now.toISOString(),
    });
  }, []);

  const clearAllData = useCallback(() => {
    skipNextSave.current = true;
    clearAppData();
    dispatch({
      type: 'CLEAR_ALL_DATA',
      now: new Date().toISOString(),
    });
  }, []);

  const isDemoDataLoaded = useMemo(
    () =>
      state.data.cards.length > 0 &&
      state.data.cards.every((card) => card.id.startsWith('demo-card-')),
    [state.data.cards],
  );

  const value = useMemo<AppStoreContextValue>(
    () => ({
      data: state.data,
      loadStatus: state.loadStatus,
      storageError: state.storageError,
      isDemoDataLoaded,
      redeemBenefitFull,
      redeemBenefitPartial,
      skipBenefit,
      restoreBenefit,
      markVoucherUsed,
      restoreVoucher,
      loadDemoData,
      clearAllData,
    }),
    [
      state.data,
      state.loadStatus,
      state.storageError,
      isDemoDataLoaded,
      redeemBenefitFull,
      redeemBenefitPartial,
      skipBenefit,
      restoreBenefit,
      markVoucherUsed,
      restoreVoucher,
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
