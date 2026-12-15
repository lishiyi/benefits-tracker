import {
  CURRENT_SCHEMA_VERSION,
  makeBenefitRecordKey,
  type AppData,
  type Benefit,
  type BenefitFrequency,
  type BenefitRecord,
  type BenefitRedemptionStatus,
  type Card,
  type RenewalDecision,
  type Voucher,
  type VoucherStatus,
  type VoucherType,
} from '../types/models';

export const STORAGE_KEY = 'cardperk:app-data';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Transforms a persisted payload from version `N` to version `N + 1`. */
export type MigrationFn = (data: Record<string, unknown>) => Record<string, unknown>;

export type MigrationRegistry = Record<number, MigrationFn>;

export interface LoadAppDataResult {
  data: AppData;
  status: 'empty' | 'loaded' | 'migrated' | 'recovered';
  error?: string;
}

export interface SaveAppDataResult {
  ok: boolean;
  data: AppData;
  error?: string;
}

/**
 * Ordered schema migration map keyed by source `schemaVersion`.
 * Example when bumping to version 2:
 *   `1: (data) => ({ ...data, schemaVersion: 2, ... })`
 */
export const SCHEMA_MIGRATIONS: MigrationRegistry = {};

const VALID_FREQUENCIES: ReadonlySet<string> = new Set<BenefitFrequency>([
  'monthly',
  'quarterly',
  'semi-annual',
  'annual-calendar',
  'annual-cardmember',
]);

const VALID_VOUCHER_TYPES: ReadonlySet<string> = new Set<VoucherType>([
  'fnc',
  'airline-credit',
  'gift-card',
  'coupon',
  'other',
]);

const VALID_VOUCHER_STATUSES: ReadonlySet<string> = new Set<VoucherStatus>([
  'active',
  'used',
  'expired',
]);

const VALID_REDEMPTION_STATUSES: ReadonlySet<string> = new Set<BenefitRedemptionStatus>([
  'posted',
  'pending',
]);

const VALID_RENEWAL_DECISIONS: ReadonlySet<string> = new Set<RenewalDecision>([
  'keep',
  'downgrade',
  'cancel',
  'undecided',
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isOptionalNonNegativeFiniteNumber(value: unknown): value is number | undefined {
  return value === undefined || (typeof value === 'number' && Number.isFinite(value) && value >= 0);
}

function isOptionalString(value: unknown): value is string | undefined {
  return value === undefined || typeof value === 'string';
}

function isOptionalStringArray(value: unknown): value is string[] | undefined {
  return value === undefined || (Array.isArray(value) && value.every((item) => typeof item === 'string'));
}

function isValidRetentionOffer(value: unknown): boolean {
  if (!isPlainObject(value)) {
    return false;
  }
  return (
    typeof value.summary === 'string' &&
    isOptionalNonNegativeFiniteNumber(value.bonusValue) &&
    isOptionalNonNegativeFiniteNumber(value.minSpend) &&
    isOptionalString(value.deadline)
  );
}

function isValidRenewalReview(value: unknown): boolean {
  if (!isPlainObject(value)) {
    return false;
  }
  return (
    typeof value.id === 'string' &&
    typeof value.cycleYear === 'number' &&
    Number.isInteger(value.cycleYear) &&
    typeof value.anniversaryDate === 'string' &&
    typeof value.annualFee === 'number' &&
    Number.isFinite(value.annualFee) &&
    value.annualFee >= 0 &&
    typeof value.decision === 'string' &&
    VALID_RENEWAL_DECISIONS.has(value.decision) &&
    isOptionalString(value.decidedAt) &&
    (value.retentionOffer === undefined || isValidRetentionOffer(value.retentionOffer)) &&
    isOptionalString(value.note)
  );
}

function isValidCard(value: unknown): value is Card {
  if (!isPlainObject(value)) {
    return false;
  }
  return (
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.issuer === 'string' &&
    typeof value.nickname === 'string' &&
    isFiniteNumber(value.annualFee) &&
    typeof value.anniversaryDate === 'string' &&
    typeof value.color === 'string' &&
    typeof value.archived === 'boolean' &&
    typeof value.createdAt === 'string' &&
    isOptionalString(value.presetId) &&
    isOptionalStringArray(value.dismissedPresetBenefitIds) &&
    (value.renewalReviews === undefined ||
      (Array.isArray(value.renewalReviews) && value.renewalReviews.every(isValidRenewalReview)))
  );
}

function isValidBenefit(value: unknown): value is Benefit {
  if (!isPlainObject(value)) {
    return false;
  }
  return (
    typeof value.id === 'string' &&
    typeof value.cardId === 'string' &&
    typeof value.title === 'string' &&
    typeof value.category === 'string' &&
    isFiniteNumber(value.amount) &&
    isOptionalNonNegativeFiniteNumber(value.personalValue) &&
    typeof value.currency === 'string' &&
    typeof value.frequency === 'string' &&
    VALID_FREQUENCIES.has(value.frequency) &&
    isOptionalString(value.notes) &&
    isOptionalString(value.presetBenefitId)
  );
}

function isOptionalRedemptionStatus(value: unknown): value is BenefitRedemptionStatus | undefined {
  return value === undefined || (typeof value === 'string' && VALID_REDEMPTION_STATUSES.has(value));
}

function isValidRedemptionEntry(value: unknown): boolean {
  if (!isPlainObject(value)) {
    return false;
  }
  return (
    typeof value.amount === 'number' &&
    Number.isFinite(value.amount) &&
    value.amount >= 0 &&
    isOptionalRedemptionStatus(value.status) &&
    isOptionalString(value.spentDate) &&
    isOptionalString(value.updatedAt) &&
    isOptionalString(value.note)
  );
}

function isValidBenefitRecord(value: unknown): value is BenefitRecord {
  if (!isPlainObject(value)) {
    return false;
  }
  return (
    typeof value.benefitId === 'string' &&
    typeof value.cycleKey === 'string' &&
    isFiniteNumber(value.usedAmount) &&
    isOptionalRedemptionStatus(value.status) &&
    isOptionalString(value.spentDate) &&
    (value.entries === undefined ||
      (Array.isArray(value.entries) && value.entries.every(isValidRedemptionEntry))) &&
    typeof value.skipped === 'boolean' &&
    typeof value.updatedAt === 'string' &&
    isOptionalString(value.note)
  );
}

function isValidVoucher(value: unknown): value is Voucher {
  if (!isPlainObject(value)) {
    return false;
  }
  return (
    typeof value.id === 'string' &&
    isOptionalString(value.cardId) &&
    typeof value.title === 'string' &&
    typeof value.type === 'string' &&
    VALID_VOUCHER_TYPES.has(value.type) &&
    isFiniteNumber(value.value) &&
    isOptionalNonNegativeFiniteNumber(value.personalValue) &&
    typeof value.currency === 'string' &&
    typeof value.expirationDate === 'string' &&
    isOptionalString(value.code) &&
    isOptionalString(value.note) &&
    typeof value.status === 'string' &&
    VALID_VOUCHER_STATUSES.has(value.status)
  );
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
    return null;
  } catch {
    return null;
  }
}

export function createEmptyAppData(now: string = new Date().toISOString()): AppData {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    lastModified: now,
    cards: [],
    benefits: [],
    benefitRecords: {},
    vouchers: [],
  };
}

/**
 * Runs sequential version migrations from `raw.schemaVersion` up to `targetVersion`.
 * Returns `null` when the version is invalid, ahead of `targetVersion`, or missing a migration step.
 */
export function migrateRawAppData(
  raw: Record<string, unknown>,
  migrations: MigrationRegistry = SCHEMA_MIGRATIONS,
  targetVersion: number = CURRENT_SCHEMA_VERSION,
): { payload: Record<string, unknown>; migrated: boolean } | null {
  const initialVersion = raw.schemaVersion;
  if (typeof initialVersion !== 'number' || !Number.isInteger(initialVersion) || initialVersion < 1) {
    return null;
  }
  if (initialVersion > targetVersion) {
    return null;
  }

  let current: Record<string, unknown> = raw;
  let version = initialVersion;
  let migrated = false;

  while (version < targetVersion) {
    const step = migrations[version];
    if (!step) {
      return null;
    }
    const next = step(current);
    if (!isPlainObject(next)) {
      return null;
    }
    const nextVersion = typeof next.schemaVersion === 'number' ? next.schemaVersion : version + 1;
    if (!Number.isInteger(nextVersion) || nextVersion <= version) {
      return null;
    }
    current = { ...next, schemaVersion: nextVersion };
    version = nextVersion;
    migrated = true;
  }

  return { payload: current, migrated };
}

function sanitizeAppData(payload: Record<string, unknown>, fallbackNow: string): AppData | null {
  if (
    !Array.isArray(payload.cards) ||
    !Array.isArray(payload.benefits) ||
    !Array.isArray(payload.vouchers) ||
    !isPlainObject(payload.benefitRecords)
  ) {
    return null;
  }

  const cards = payload.cards.filter(isValidCard);
  const benefits = payload.benefits.filter(isValidBenefit);
  const vouchers = payload.vouchers.filter(isValidVoucher);

  const benefitRecords: Record<string, BenefitRecord> = {};
  for (const record of Object.values(payload.benefitRecords)) {
    if (isValidBenefitRecord(record)) {
      const normalizedKey = makeBenefitRecordKey(record.benefitId, record.cycleKey);
      benefitRecords[normalizedKey] = record;
    }
  }

  const lastModified =
    typeof payload.lastModified === 'string' && payload.lastModified.length > 0
      ? payload.lastModified
      : fallbackNow;

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    lastModified,
    cards,
    benefits,
    benefitRecords,
    vouchers,
  };
}

/**
 * Safely parses, migrates, and validates a serialized `AppData` JSON string.
 * Never throws; returns a clean empty state with `status: 'recovered'` on corruption.
 */
export function parseAppDataJson(
  rawJson: string | null,
  options?: {
    now?: string;
    migrations?: MigrationRegistry;
    targetVersion?: number;
  },
): LoadAppDataResult {
  const now = options?.now ?? new Date().toISOString();

  if (rawJson === null || rawJson.trim().length === 0) {
    return {
      data: createEmptyAppData(now),
      status: 'empty',
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    return {
      data: createEmptyAppData(now),
      status: 'recovered',
      error: `Failed to parse stored JSON: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  if (!isPlainObject(parsed)) {
    return {
      data: createEmptyAppData(now),
      status: 'recovered',
      error: 'Stored payload is not a JSON object.',
    };
  }

  const migratedResult = migrateRawAppData(
    parsed,
    options?.migrations ?? SCHEMA_MIGRATIONS,
    options?.targetVersion ?? CURRENT_SCHEMA_VERSION,
  );
  if (!migratedResult) {
    return {
      data: createEmptyAppData(now),
      status: 'recovered',
      error: `Unsupported or unmigratable schemaVersion: ${String(parsed.schemaVersion)}`,
    };
  }

  const sanitized = sanitizeAppData(migratedResult.payload, now);
  if (!sanitized) {
    return {
      data: createEmptyAppData(now),
      status: 'recovered',
      error: 'Stored payload is missing required entity collections.',
    };
  }

  return {
    data: sanitized,
    status: migratedResult.migrated ? 'migrated' : 'loaded',
  };
}

/**
 * Loads `AppData` from `localStorage` along with load/recovery status metadata.
 * Guaranteed not to throw even when storage is unavailable or corrupted.
 */
export function loadAppDataWithStatus(
  storage: StorageLike | null = getDefaultStorage(),
  now: string = new Date().toISOString(),
): LoadAppDataResult {
  if (!storage) {
    return {
      data: createEmptyAppData(now),
      status: 'recovered',
      error: 'localStorage is unavailable in the current environment.',
    };
  }

  try {
    const raw = storage.getItem(STORAGE_KEY);
    return parseAppDataJson(raw, { now });
  } catch (err) {
    return {
      data: createEmptyAppData(now),
      status: 'recovered',
      error: `Unable to read localStorage: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/** Convenience loader returning validated `AppData` directly without throwing. */
export function loadAppData(
  storage: StorageLike | null = getDefaultStorage(),
  now?: string,
): AppData {
  return loadAppDataWithStatus(storage, now).data;
}

/** Persists `AppData` to `localStorage`, stamping `schemaVersion` and `lastModified`. */
export function saveAppData(
  data: AppData,
  storage: StorageLike | null = getDefaultStorage(),
  now: string = new Date().toISOString(),
): SaveAppDataResult {
  const payload: AppData = {
    ...data,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    lastModified: now,
  };

  if (!storage) {
    return {
      ok: false,
      data: payload,
      error: 'localStorage is unavailable in the current environment.',
    };
  }

  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(payload));
    return { ok: true, data: payload };
  } catch (err) {
    return {
      ok: false,
      data: payload,
      error: `Unable to write localStorage: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/** Clears persisted CardPerk data from `localStorage`. */
export function clearAppData(storage: StorageLike | null = getDefaultStorage()): boolean {
  if (!storage) {
    return false;
  }
  try {
    storage.removeItem(STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}
