import {
  summarizeAppData,
  toCanonicalAppData,
  validateAppDataBackup,
  type AppDataSummary,
} from '../storage/backupValidator';
import type { LoadAppDataResult, StorageLike } from '../storage/localStore';
import type { AppData } from '../types/models';

export interface AutoPushSafetyContext {
  loadStatus?: LoadAppDataResult['status'];
  isReadOnly?: boolean;
}

/**
 * Unified safety gate determining whether local state is eligible for automatic cloud push.
 * Invariant: degraded (`'recovered'`) or ahead-of-client (`'future-version'`) local data
 * MUST NEVER automatically push to and overwrite cloud backups.
 */
export function canAutoPush(context?: AutoPushSafetyContext): boolean {
  if (!context) {
    return true;
  }
  if (context.isReadOnly) {
    return false;
  }
  if (context.loadStatus === 'recovered' || context.loadStatus === 'future-version') {
    return false;
  }
  return true;
}

/** Shared canonical filename used across all cloud sync providers. */
export const SYNC_DATA_FILENAME = 'cardperk-data.json';

export type SyncDirection = 'pull' | 'push';

export type SyncActionDirection = 'pull' | 'push' | 'create';

export type SyncConflictReason =
  | 'remote-newer'
  | 'local-newer'
  | 'diverged-same-timestamp'
  | 'diverged-both-modified'
  | 'empty-local-overwrite'
  | 'uninitialized-divergence'
  | 'local-changed-during-pull'
  | 'invalid-timestamp';

export interface EvaluateSyncConflictOptions {
  /** Content hash recorded at the last completed sync baseline, if any. */
  lastSyncedHash?: string;
}

export interface SyncSummaryComparison {
  localSummary: AppDataSummary;
  remoteSummary: AppDataSummary;
  isLocalEmpty: boolean;
  isRemoteEmpty: boolean;
}

export interface SyncConflictEvaluation extends SyncSummaryComparison {
  direction: SyncDirection;
  hasConflict: boolean;
  /** True when both sides have identical canonical content (no transfer needed). */
  inSync: boolean;
  reason?: SyncConflictReason;
  localHash: string;
  remoteHash: string;
  lastSyncedHash?: string;
}

export type RemotePayloadValidationResult =
  | {
      ok: true;
      data: AppData;
      summary: AppDataSummary;
      contentHash: string;
    }
  | {
      ok: false;
      error: string;
    };

// --- Module-level Sync Runtime Mutex Lock (prevents concurrent auto/manual/cross-provider syncs) ---

export type SyncOperationKind =
  | 'gdrive-auto-push'
  | 'gdrive-push'
  | 'gdrive-pull'
  | 'gist-create'
  | 'gist-push'
  | 'gist-pull';

export const SYNC_BUSY_ERROR_MESSAGE = '当前已有云同步操作正在进行中，请稍候完成后再试。';

let activeSyncOperation: SyncOperationKind | null = null;
const syncLockListeners = new Set<(activeOperation: SyncOperationKind | null) => void>();

function notifySyncLockListeners(): void {
  for (const listener of syncLockListeners) {
    listener(activeSyncOperation);
  }
}

/** Returns whether any cloud sync network operation is currently in flight. */
export function isSyncOperationInFlight(): boolean {
  return activeSyncOperation !== null;
}

/** Returns the currently active cloud sync operation kind, or `null` when idle. */
export function getActiveSyncOperation(): SyncOperationKind | null {
  return activeSyncOperation;
}

/** Subscribes to module-level sync mutex state transitions. */
export function subscribeSyncLock(
  listener: (activeOperation: SyncOperationKind | null) => void,
): () => void {
  syncLockListeners.add(listener);
  return () => {
    syncLockListeners.delete(listener);
  };
}

/**
 * Attempts to acquire the global cloud sync mutex lock.
 * Returns a one-shot release function on success, or `null` if another sync operation is in flight.
 */
export function acquireSyncLock(operation: SyncOperationKind): (() => void) | null {
  if (activeSyncOperation !== null) {
    return null;
  }
  activeSyncOperation = operation;
  notifySyncLockListeners();

  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;
    if (activeSyncOperation === operation) {
      activeSyncOperation = null;
      notifySyncLockListeners();
    }
  };
}

/** Resets the module-level sync lock (intended strictly for test teardown). */
export function resetSyncLockForTesting(): void {
  if (activeSyncOperation !== null) {
    activeSyncOperation = null;
    notifySyncLockListeners();
  }
}

/** Safely resolves `window.localStorage` / `globalThis.localStorage` when available. */
export function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
    return null;
  } catch {
    return null;
  }
}

/** Returns true when a portfolio contains zero cards, benefits, records, and vouchers. */
export function isEmptyPortfolio(summary: AppDataSummary): boolean {
  return (
    summary.cardCount === 0 &&
    summary.benefitCount === 0 &&
    summary.benefitRecordCount === 0 &&
    summary.voucherCount === 0
  );
}

/**
 * Serializes canonical `AppData` excluding `lastModified` and normalizing passive date-derived
 * voucher expiration (`active` vs `expired`) so content equality and digests remain insensitive
 * to key ordering, extra non-domain properties, timestamp-only edits, or midnight auto-expiry
 * transitions while preserving explicit `'used'` status and `expirationDate` edits.
 */
export function serializeDataBodyWithoutTimestamp(data: AppData): string {
  const canonical = toCanonicalAppData(data);
  const normalizedVouchers = canonical.vouchers.map((voucher) => ({
    ...voucher,
    // `'active'` vs `'expired'` is passively derived from `expirationDate` and current date;
    // normalize both to `'active'` for sync hashing so passive startup expiry never causes drift.
    status: voucher.status === 'used' ? 'used' : 'active',
  }));

  return JSON.stringify({
    schemaVersion: canonical.schemaVersion,
    cards: canonical.cards,
    benefits: canonical.benefits,
    benefitRecords: canonical.benefitRecords,
    vouchers: normalizedVouchers,
  });
}

/**
 * Computes a deterministic, synchronous 64-bit hex digest (dual 32-bit FNV-1a)
 * of the canonical credential-free `AppData` payload body (excluding `lastModified`).
 */
export function computeAppDataContentHash(data: AppData): string {
  const input = serializeDataBodyWithoutTimestamp(data);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;

  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);

    h2 ^= code + ((i & 0xff) << 8);
    h2 = Math.imul(h2, 0x85ebca6b);
  }

  // Final avalanche mixing
  h1 ^= h1 >>> 16;
  h1 = Math.imul(h1, 0x85ebca6b);
  h1 ^= h1 >>> 13;

  h2 ^= h2 >>> 16;
  h2 = Math.imul(h2, 0xc2b2ae35);
  h2 ^= h2 >>> 15;

  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

/** Generates side-by-side local and remote entity summaries for UI comparison and conflict checks. */
export function buildSyncSummaryComparison(
  localData: AppData,
  remoteData: AppData,
): SyncSummaryComparison {
  const localSummary = summarizeAppData(localData);
  const remoteSummary = summarizeAppData(remoteData);
  return {
    localSummary,
    remoteSummary,
    isLocalEmpty: isEmptyPortfolio(localSummary),
    isRemoteEmpty: isEmptyPortfolio(remoteSummary),
  };
}

/** Builds a conflict evaluation when local state mutated while a manual pull was in flight. */
export function buildLocalChangedDuringPullConflict(
  localData: AppData,
  remoteData: AppData,
  lastSyncedHash?: string,
): SyncConflictEvaluation {
  const comparison = buildSyncSummaryComparison(localData, remoteData);
  const baselineHash = lastSyncedHash?.trim() || undefined;
  return {
    direction: 'pull',
    hasConflict: true,
    inSync: false,
    reason: 'local-changed-during-pull',
    localHash: computeAppDataContentHash(localData),
    remoteHash: computeAppDataContentHash(remoteData),
    ...(baselineHash ? { lastSyncedHash: baselineHash } : {}),
    ...comparison,
  };
}

/**
 * Strictly validates a downloaded remote JSON payload using `validateAppDataBackup`.
 * Rejects any malformed JSON or schema violation before data can enter local state.
 */
export function validateRemoteSyncPayload(
  rawContent: string,
  filename: string = SYNC_DATA_FILENAME,
): RemotePayloadValidationResult {
  const validation = validateAppDataBackup(rawContent);
  if (!validation.ok) {
    return {
      ok: false,
      error: `云端 ${filename} 校验失败：${validation.errors[0] ?? '数据格式无效'}`,
    };
  }
  return {
    ok: true,
    data: validation.data,
    summary: validation.summary,
    contentHash: computeAppDataContentHash(validation.data),
  };
}

/**
 * Pure 3-way conflict detection engine comparing local, remote, and optional `lastSyncedHash`
 * baseline before executing a Push or Pull:
 *
 * 1. Invalid timestamps on either side always flag `'invalid-timestamp'`.
 * 2. Identical canonical content hashes short-circuit as `inSync: true` (no transfer needed).
 * 3. Empty-portfolio write guard: pushing an empty local portfolio over non-empty remote data
 *    ALWAYS flags `'empty-local-overwrite'` (requires explicit user confirmation).
 * 4. 3-way baseline check when `lastSyncedHash` is available:
 *    - Only local changed (`remoteHash === lastSyncedHash`) -> safe on `push`; conflict on `pull`.
 *    - Only remote changed (`localHash === lastSyncedHash`) -> safe on `pull`; conflict on `push`.
 *    - Both changed relative to baseline -> ALWAYS `'diverged-both-modified'` regardless of timestamps.
 * 5. Fallback when `lastSyncedHash` is absent (first bind / legacy config / post-reset):
 *    - Pulling into an empty local portfolio -> always safe (no local data can be lost; avoids
 *      false `local-newer` conflicts from freshly generated `lastModified` timestamps on new devices).
 *    - Equal timestamps with different content -> `'diverged-same-timestamp'`.
 *    - Unfavorable timestamp direction -> `'remote-newer'` (push) or `'local-newer'` (pull).
 *    - Both sides non-empty with differing content -> `'uninitialized-divergence'` (never silently overwrite).
 */
export function evaluateSyncConflict(
  direction: SyncDirection,
  localData: AppData,
  remoteData: AppData,
  options?: EvaluateSyncConflictOptions,
): SyncConflictEvaluation {
  const comparison = buildSyncSummaryComparison(localData, remoteData);
  const localBody = serializeDataBodyWithoutTimestamp(localData);
  const remoteBody = serializeDataBodyWithoutTimestamp(remoteData);
  const localHash = computeAppDataContentHash(localData);
  const remoteHash = computeAppDataContentHash(remoteData);
  const baselineHash = options?.lastSyncedHash?.trim() || undefined;
  const baseFields = {
    direction,
    localHash,
    remoteHash,
    ...(baselineHash ? { lastSyncedHash: baselineHash } : {}),
    ...comparison,
  };

  const localMs = Date.parse(localData.lastModified);
  const remoteMs = Date.parse(remoteData.lastModified);

  if (Number.isNaN(localMs) || Number.isNaN(remoteMs)) {
    return {
      ...baseFields,
      hasConflict: true,
      inSync: false,
      reason: 'invalid-timestamp',
    };
  }

  // Identical canonical content (independent of timestamps and passive voucher expiry): in sync.
  if (localHash === remoteHash && localBody === remoteBody) {
    return {
      ...baseFields,
      hasConflict: false,
      inSync: true,
    };
  }

  // Empty-portfolio write guard: never allow silent overwrite of non-empty cloud data with empty local data.
  if (direction === 'push' && comparison.isLocalEmpty && !comparison.isRemoteEmpty) {
    return {
      ...baseFields,
      hasConflict: true,
      inSync: false,
      reason: 'empty-local-overwrite',
    };
  }

  // 3-way hash baseline comparison (eliminates multi-device clock skew and last-writer-wins silent clobbering).
  if (baselineHash) {
    const localChanged = localHash !== baselineHash;
    const remoteChanged = remoteHash !== baselineHash;

    if (localChanged && remoteChanged) {
      return {
        ...baseFields,
        hasConflict: true,
        inSync: false,
        reason: 'diverged-both-modified',
      };
    }

    if (localChanged && !remoteChanged) {
      // Only local modified since last sync.
      if (direction === 'push') {
        return {
          ...baseFields,
          hasConflict: false,
          inSync: false,
        };
      }
      return {
        ...baseFields,
        hasConflict: true,
        inSync: false,
        reason: 'local-newer',
      };
    }

    if (!localChanged && remoteChanged) {
      // Only remote modified since last sync.
      if (direction === 'pull') {
        return {
          ...baseFields,
          hasConflict: false,
          inSync: false,
        };
      }
      return {
        ...baseFields,
        hasConflict: true,
        inSync: false,
        reason: 'remote-newer',
      };
    }
  }

  // Fallback without a sync baseline (first bind, legacy config, or post-reset/cross-provider switch).
  // Pulling into an empty local portfolio has no local data at risk; allow before timestamp checks
  // because freshly initialized empty AppData naturally carries a newer `lastModified` than cloud backups.
  if (direction === 'pull' && comparison.isLocalEmpty) {
    return {
      ...baseFields,
      hasConflict: false,
      inSync: false,
    };
  }

  if (localMs === remoteMs) {
    return {
      ...baseFields,
      hasConflict: true,
      inSync: false,
      reason: 'diverged-same-timestamp',
    };
  }

  if (direction === 'push' && remoteMs > localMs) {
    return {
      ...baseFields,
      hasConflict: true,
      inSync: false,
      reason: 'remote-newer',
    };
  }

  if (direction === 'pull' && localMs > remoteMs) {
    return {
      ...baseFields,
      hasConflict: true,
      inSync: false,
      reason: 'local-newer',
    };
  }

  // Without a common baseline, never silently overwrite when both sides have distinct non-empty data.
  if (!comparison.isLocalEmpty && !comparison.isRemoteEmpty) {
    return {
      ...baseFields,
      hasConflict: true,
      inSync: false,
      reason: 'uninitialized-divergence',
    };
  }

  return {
    ...baseFields,
    hasConflict: false,
    inSync: false,
  };
}
