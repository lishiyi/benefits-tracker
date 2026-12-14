import {
  summarizeAppData,
  toCanonicalAppData,
  validateAppDataBackup,
  type AppDataSummary,
} from '../storage/backupValidator';
import type { StorageLike } from '../storage/localStore';
import type { AppData } from '../types/models';

/** Shared canonical filename used across all cloud sync providers. */
export const SYNC_DATA_FILENAME = 'cardperk-data.json';

export type SyncDirection = 'pull' | 'push';

export type SyncActionDirection = 'pull' | 'push' | 'create';

export type SyncConflictReason =
  | 'remote-newer'
  | 'local-newer'
  | 'diverged-same-timestamp'
  | 'invalid-timestamp';

export interface SyncSummaryComparison {
  localSummary: AppDataSummary;
  remoteSummary: AppDataSummary;
  isLocalEmpty: boolean;
  isRemoteEmpty: boolean;
}

export interface SyncConflictEvaluation extends SyncSummaryComparison {
  direction: SyncDirection;
  hasConflict: boolean;
  /** True when both sides have identical timestamps and identical canonical content. */
  inSync: boolean;
  reason?: SyncConflictReason;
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
 * Serializes canonical `AppData` excluding `lastModified` so content equality and digests
 * remain insensitive to key ordering, extra non-domain properties, or timestamp-only edits.
 */
export function serializeDataBodyWithoutTimestamp(data: AppData): string {
  const canonical = toCanonicalAppData(data);
  return JSON.stringify({
    schemaVersion: canonical.schemaVersion,
    cards: canonical.cards,
    benefits: canonical.benefits,
    benefitRecords: canonical.benefitRecords,
    vouchers: canonical.vouchers,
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
 * Pure conflict detection engine comparing local and remote `lastModified` timestamps
 * and canonical payloads before executing a Push or Pull.
 *
 * - On `push`: flags conflict if remote is strictly newer, timestamps match but content differs,
 *   or either timestamp is unparseable.
 * - On `pull`: flags conflict if local is strictly newer, timestamps match but content differs,
 *   or either timestamp is unparseable.
 */
export function evaluateSyncConflict(
  direction: SyncDirection,
  localData: AppData,
  remoteData: AppData,
): SyncConflictEvaluation {
  const comparison = buildSyncSummaryComparison(localData, remoteData);

  const localMs = Date.parse(localData.lastModified);
  const remoteMs = Date.parse(remoteData.lastModified);

  if (Number.isNaN(localMs) || Number.isNaN(remoteMs)) {
    return {
      direction,
      hasConflict: true,
      inSync: false,
      reason: 'invalid-timestamp',
      ...comparison,
    };
  }

  const sameBody =
    serializeDataBodyWithoutTimestamp(localData) === serializeDataBodyWithoutTimestamp(remoteData);

  if (localMs === remoteMs) {
    if (sameBody) {
      return {
        direction,
        hasConflict: false,
        inSync: true,
        ...comparison,
      };
    }
    return {
      direction,
      hasConflict: true,
      inSync: false,
      reason: 'diverged-same-timestamp',
      ...comparison,
    };
  }

  if (direction === 'push' && remoteMs > localMs) {
    return {
      direction,
      hasConflict: true,
      inSync: false,
      reason: 'remote-newer',
      ...comparison,
    };
  }

  if (direction === 'pull' && localMs > remoteMs) {
    return {
      direction,
      hasConflict: true,
      inSync: false,
      reason: 'local-newer',
      ...comparison,
    };
  }

  return {
    direction,
    hasConflict: false,
    inSync: false,
    ...comparison,
  };
}
