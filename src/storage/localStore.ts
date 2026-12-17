import { parseAnniversaryDate, parseDateInput } from '../engine/cycleEngine';
import {
  CURRENT_SCHEMA_VERSION,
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
  type Voucher,
  type VoucherStatus,
  type VoucherType,
} from '../types/models';

export const STORAGE_KEY = 'cardperk:app-data';
export const CORRUPT_BACKUP_PREFIX = 'cardperk:app-data:corrupt-';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  readonly length?: number;
  key?(index: number): string | null;
}

/** Transforms a persisted payload from version `N` to version `N + 1`. */
export type MigrationFn = (data: Record<string, unknown>) => Record<string, unknown>;

export type MigrationRegistry = Record<number, MigrationFn>;

export interface LoadAppDataResult {
  data: AppData;
  status: 'empty' | 'loaded' | 'migrated' | 'recovered' | 'future-version';
  error?: string;
  /** Detected schemaVersion when `status === 'future-version'`. */
  detectedSchemaVersion?: number;
  /** Original raw serialized string from storage when `status === 'recovered'`. */
  rawPayload?: string;
  /** Number of malformed records dropped/quarantined during sanitization. */
  droppedCount?: number;
}

export interface SaveAppDataResult {
  ok: boolean;
  data: AppData;
  error?: string;
  /** Key where corrupt raw data was backed up prior to overwriting `STORAGE_KEY`. */
  backupKey?: string;
  /** Set when write was refused to protect newer-schema data in storage. */
  blockedReason?: 'future-version';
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

const VALID_EDITABLE_FIELDS: ReadonlySet<string> = new Set<BenefitEditableField>([
  'title',
  'category',
  'amount',
  'currency',
  'frequency',
  'notes',
]);

const DEFAULT_CARD_COLOR = '#334155';

/** Tracks already-backed-up raw payloads per storage instance to guarantee at-most-once backup. */
const backedUpPayloadsByStorage = new WeakMap<StorageLike, Map<string, string>>();

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isNonNegativeFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

const ISO_TIMESTAMP_REGEX =
  /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

/**
 * Strictly validates an ISO 8601 timestamp with explicit timezone (`Z` or `±HH:MM`)
 * and a real calendar date (rejecting non-ISO formats like `2026/12/01` and impossible dates like `2026-02-30`).
 */
export function isValidIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  const match = ISO_TIMESTAMP_REGEX.exec(value);
  if (!match || !match[1]) {
    return false;
  }
  try {
    parseDateInput(match[1]);
  } catch {
    return false;
  }
  return !Number.isNaN(Date.parse(value));
}

function isValidCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return false;
  }
  try {
    parseDateInput(value);
    return true;
  } catch {
    return false;
  }
}

function sanitizeAnniversaryDate(value: unknown): string {
  if (typeof value !== 'string') {
    return '';
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return '';
  }
  try {
    parseAnniversaryDate(trimmed);
    return trimmed;
  } catch {
    // Non-required date is malformed: clear it instead of dropping the whole card.
    return '';
  }
}

function sanitizeRetentionOffer(value: unknown): RetentionOffer | undefined {
  if (!isPlainObject(value) || !isNonEmptyString(value.summary)) {
    return undefined;
  }
  return {
    summary: value.summary,
    ...(isNonNegativeFiniteNumber(value.bonusValue) ? { bonusValue: value.bonusValue } : {}),
    ...(isNonNegativeFiniteNumber(value.minSpend) ? { minSpend: value.minSpend } : {}),
    ...(isValidCalendarDate(value.deadline) ? { deadline: value.deadline.trim() } : {}),
  };
}

function sanitizeRenewalReview(value: unknown): RenewalReview | null {
  if (!isPlainObject(value)) {
    return null;
  }
  if (
    !isNonEmptyString(value.id) ||
    typeof value.cycleYear !== 'number' ||
    !Number.isInteger(value.cycleYear) ||
    value.cycleYear < 1900 ||
    value.cycleYear > 9999 ||
    !isValidCalendarDate(value.anniversaryDate) ||
    !isNonNegativeFiniteNumber(value.annualFee) ||
    typeof value.decision !== 'string' ||
    !VALID_RENEWAL_DECISIONS.has(value.decision)
  ) {
    return null;
  }

  const retentionOffer = sanitizeRetentionOffer(value.retentionOffer);
  return {
    id: value.id,
    cycleYear: value.cycleYear,
    anniversaryDate: value.anniversaryDate.trim(),
    annualFee: value.annualFee,
    decision: value.decision as RenewalDecision,
    ...(isValidIsoTimestamp(value.decidedAt) ? { decidedAt: value.decidedAt } : {}),
    ...(retentionOffer !== undefined ? { retentionOffer } : {}),
    ...(typeof value.note === 'string' ? { note: value.note } : {}),
  };
}

function sanitizePresetSyncSnapshot(value: unknown): BenefitPresetSyncSnapshot | undefined {
  if (!isPlainObject(value)) {
    return undefined;
  }
  if (
    !isNonEmptyString(value.title) ||
    typeof value.category !== 'string' ||
    !isNonNegativeFiniteNumber(value.amount) ||
    !isNonEmptyString(value.currency) ||
    typeof value.frequency !== 'string' ||
    !VALID_FREQUENCIES.has(value.frequency)
  ) {
    return undefined;
  }
  return {
    title: value.title,
    category: value.category,
    amount: value.amount,
    currency: value.currency,
    frequency: value.frequency as BenefitFrequency,
    ...(typeof value.notes === 'string' && value.notes.trim().length > 0
      ? { notes: value.notes }
      : {}),
  };
}

function sanitizeCard(
  value: unknown,
  fallbackNow: string,
): { card: Card | null; droppedSubRecords: number } {
  if (!isPlainObject(value)) {
    return { card: null, droppedSubRecords: 0 };
  }
  if (!isNonEmptyString(value.id) || !isNonEmptyString(value.name)) {
    return { card: null, droppedSubRecords: 0 };
  }

  let droppedSubRecords = 0;

  let dismissedPresetBenefitIds: string[] | undefined;
  if (Array.isArray(value.dismissedPresetBenefitIds)) {
    const validIds = value.dismissedPresetBenefitIds.filter(
      (entry): entry is string => typeof entry === 'string' && entry.length > 0,
    );
    if (validIds.length > 0) {
      dismissedPresetBenefitIds = validIds;
    }
  }

  let renewalReviews: RenewalReview[] | undefined;
  if (Array.isArray(value.renewalReviews)) {
    const validReviews: RenewalReview[] = [];
    for (const rawReview of value.renewalReviews) {
      const sanitizedReview = sanitizeRenewalReview(rawReview);
      if (sanitizedReview) {
        validReviews.push(sanitizedReview);
      } else {
        droppedSubRecords += 1;
      }
    }
    if (validReviews.length > 0) {
      renewalReviews = validReviews;
    }
  }

  const card: Card = {
    id: value.id,
    name: value.name,
    issuer: typeof value.issuer === 'string' ? value.issuer : '',
    nickname: typeof value.nickname === 'string' ? value.nickname : '',
    annualFee: isNonNegativeFiniteNumber(value.annualFee) ? value.annualFee : 0,
    anniversaryDate: sanitizeAnniversaryDate(value.anniversaryDate),
    color: isNonEmptyString(value.color) ? value.color : DEFAULT_CARD_COLOR,
    archived: typeof value.archived === 'boolean' ? value.archived : false,
    createdAt: isValidIsoTimestamp(value.createdAt) ? value.createdAt : fallbackNow,
    ...(isNonEmptyString(value.presetId) ? { presetId: value.presetId } : {}),
    ...(dismissedPresetBenefitIds !== undefined ? { dismissedPresetBenefitIds } : {}),
    ...(renewalReviews !== undefined ? { renewalReviews } : {}),
  };

  return { card, droppedSubRecords };
}

function sanitizeBenefit(value: unknown): Benefit | null {
  if (!isPlainObject(value)) {
    return null;
  }
  if (
    !isNonEmptyString(value.id) ||
    !isNonEmptyString(value.cardId) ||
    !isNonEmptyString(value.title) ||
    !isNonNegativeFiniteNumber(value.amount) ||
    typeof value.frequency !== 'string' ||
    !VALID_FREQUENCIES.has(value.frequency)
  ) {
    return null;
  }

  let userEditedFields: BenefitEditableField[] | undefined;
  if (Array.isArray(value.userEditedFields)) {
    const deduped = Array.from(
      new Set(
        value.userEditedFields.filter(
          (field): field is BenefitEditableField =>
            typeof field === 'string' && VALID_EDITABLE_FIELDS.has(field),
        ),
      ),
    );
    if (deduped.length > 0) {
      userEditedFields = deduped;
    }
  }

  const presetSyncedSnapshot = sanitizePresetSyncSnapshot(value.presetSyncedSnapshot);

  return {
    id: value.id,
    cardId: value.cardId,
    title: value.title,
    category: typeof value.category === 'string' && value.category.trim().length > 0 ? value.category : '其他',
    amount: value.amount,
    ...(isNonNegativeFiniteNumber(value.personalValue) ? { personalValue: value.personalValue } : {}),
    currency: isNonEmptyString(value.currency) ? value.currency : 'USD',
    frequency: value.frequency as BenefitFrequency,
    ...(typeof value.notes === 'string' ? { notes: value.notes } : {}),
    ...(isNonEmptyString(value.presetBenefitId) ? { presetBenefitId: value.presetBenefitId } : {}),
    ...(typeof value.presetNotes === 'string' && value.presetNotes.length > 0
      ? { presetNotes: value.presetNotes }
      : {}),
    ...(value.isCustom === true ? { isCustom: true } : {}),
    ...(userEditedFields !== undefined ? { userEditedFields } : {}),
    ...(presetSyncedSnapshot !== undefined ? { presetSyncedSnapshot } : {}),
  };
}

function sanitizeRedemptionEntry(value: unknown): BenefitRedemptionEntry | null {
  if (!isPlainObject(value) || !isNonNegativeFiniteNumber(value.amount)) {
    return null;
  }
  return {
    amount: value.amount,
    ...(typeof value.status === 'string' && VALID_REDEMPTION_STATUSES.has(value.status)
      ? { status: value.status as BenefitRedemptionStatus }
      : {}),
    ...(isValidCalendarDate(value.spentDate) ? { spentDate: value.spentDate.trim() } : {}),
    ...(isValidIsoTimestamp(value.updatedAt) ? { updatedAt: value.updatedAt } : {}),
    ...(typeof value.note === 'string' ? { note: value.note } : {}),
  };
}

function sanitizeBenefitRecord(
  value: unknown,
  fallbackNow: string,
): { record: BenefitRecord | null; droppedSubRecords: number } {
  if (!isPlainObject(value)) {
    return { record: null, droppedSubRecords: 0 };
  }
  if (
    !isNonEmptyString(value.benefitId) ||
    !isNonEmptyString(value.cycleKey) ||
    !isNonNegativeFiniteNumber(value.usedAmount)
  ) {
    return { record: null, droppedSubRecords: 0 };
  }

  let droppedSubRecords = 0;
  let entries: BenefitRedemptionEntry[] | undefined;
  if (Array.isArray(value.entries)) {
    const validEntries: BenefitRedemptionEntry[] = [];
    for (const rawEntry of value.entries) {
      const sanitizedEntry = sanitizeRedemptionEntry(rawEntry);
      if (sanitizedEntry) {
        validEntries.push(sanitizedEntry);
      } else {
        droppedSubRecords += 1;
      }
    }
    if (validEntries.length > 0) {
      entries = validEntries;
    }
  }

  const record: BenefitRecord = {
    benefitId: value.benefitId,
    cycleKey: value.cycleKey,
    usedAmount: value.usedAmount,
    ...(typeof value.status === 'string' && VALID_REDEMPTION_STATUSES.has(value.status)
      ? { status: value.status as BenefitRedemptionStatus }
      : {}),
    ...(isValidCalendarDate(value.spentDate) ? { spentDate: value.spentDate.trim() } : {}),
    ...(entries !== undefined ? { entries } : {}),
    skipped: typeof value.skipped === 'boolean' ? value.skipped : false,
    updatedAt: isValidIsoTimestamp(value.updatedAt) ? value.updatedAt : fallbackNow,
    ...(typeof value.note === 'string' ? { note: value.note } : {}),
  };

  return { record, droppedSubRecords };
}

function sanitizeVoucher(value: unknown): Voucher | null {
  if (!isPlainObject(value)) {
    return null;
  }
  if (
    !isNonEmptyString(value.id) ||
    !isNonEmptyString(value.title) ||
    typeof value.type !== 'string' ||
    !VALID_VOUCHER_TYPES.has(value.type) ||
    !isNonNegativeFiniteNumber(value.value) ||
    !isValidCalendarDate(value.expirationDate) ||
    typeof value.status !== 'string' ||
    !VALID_VOUCHER_STATUSES.has(value.status)
  ) {
    return null;
  }

  return {
    id: value.id,
    ...(isNonEmptyString(value.cardId) ? { cardId: value.cardId } : {}),
    title: value.title,
    type: value.type as VoucherType,
    value: value.value,
    ...(isNonNegativeFiniteNumber(value.personalValue) ? { personalValue: value.personalValue } : {}),
    currency: isNonEmptyString(value.currency) ? value.currency : 'USD',
    expirationDate: value.expirationDate.trim(),
    ...(typeof value.code === 'string' ? { code: value.code } : {}),
    ...(typeof value.note === 'string' ? { note: value.note } : {}),
    status: value.status as VoucherStatus,
  };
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
 * Backs up a raw unparseable/corrupted storage string under `cardperk:app-data:corrupt-<timestamp>`
 * before the primary key is overwritten. Safe against quota errors and deduplicated so the same
 * raw payload is never backed up more than once.
 */
export function backupCorruptRawData(
  rawPayload: string,
  storage: StorageLike | null = getDefaultStorage(),
  timestampMs: number = Date.now(),
): string | null {
  if (!storage || rawPayload.length === 0) {
    return null;
  }

  const memoryMap = backedUpPayloadsByStorage.get(storage);
  const cachedKey = memoryMap?.get(rawPayload);
  if (cachedKey) {
    try {
      if (storage.getItem(cachedKey) === rawPayload) {
        return cachedKey;
      }
    } catch {
      // Fall through to storage scan / write.
    }
  }

  // When storage supports key enumeration (e.g., browser localStorage), avoid duplicate backups across reloads.
  try {
    if (typeof storage.length === 'number' && typeof storage.key === 'function') {
      for (let i = 0; i < storage.length; i += 1) {
        const existingKey = storage.key(i);
        if (existingKey && existingKey.startsWith(CORRUPT_BACKUP_PREFIX)) {
          if (storage.getItem(existingKey) === rawPayload) {
            const nextMap = memoryMap ?? new Map<string, string>();
            nextMap.set(rawPayload, existingKey);
            backedUpPayloadsByStorage.set(storage, nextMap);
            return existingKey;
          }
        }
      }
    }
  } catch {
    // Ignore enumeration errors.
  }

  const backupKey = `${CORRUPT_BACKUP_PREFIX}${timestampMs}`;
  try {
    storage.setItem(backupKey, rawPayload);
    const nextMap = memoryMap ?? new Map<string, string>();
    nextMap.set(rawPayload, backupKey);
    backedUpPayloadsByStorage.set(storage, nextMap);
    return backupKey;
  } catch {
    // QuotaExceededError or SecurityError: never throw or block recovery.
    return null;
  }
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

function sanitizeAppData(
  payload: Record<string, unknown>,
  fallbackNow: string,
): { data: AppData; droppedCount: number } | null {
  if (
    !Array.isArray(payload.cards) ||
    !Array.isArray(payload.benefits) ||
    !Array.isArray(payload.vouchers) ||
    !isPlainObject(payload.benefitRecords)
  ) {
    return null;
  }

  let droppedCount = 0;

  const cards: Card[] = [];
  for (const rawCard of payload.cards) {
    const { card, droppedSubRecords } = sanitizeCard(rawCard, fallbackNow);
    droppedCount += droppedSubRecords;
    if (card) {
      cards.push(card);
    } else {
      droppedCount += 1;
    }
  }

  const benefits: Benefit[] = [];
  for (const rawBenefit of payload.benefits) {
    const benefit = sanitizeBenefit(rawBenefit);
    if (benefit) {
      benefits.push(benefit);
    } else {
      droppedCount += 1;
    }
  }

  const vouchers: Voucher[] = [];
  for (const rawVoucher of payload.vouchers) {
    const voucher = sanitizeVoucher(rawVoucher);
    if (voucher) {
      vouchers.push(voucher);
    } else {
      droppedCount += 1;
    }
  }

  const benefitRecords: Record<string, BenefitRecord> = {};
  for (const rawRecord of Object.values(payload.benefitRecords)) {
    const { record, droppedSubRecords } = sanitizeBenefitRecord(rawRecord, fallbackNow);
    droppedCount += droppedSubRecords;
    if (record) {
      const normalizedKey = makeBenefitRecordKey(record.benefitId, record.cycleKey);
      benefitRecords[normalizedKey] = record;
    } else {
      droppedCount += 1;
    }
  }

  const lastModified = isValidIsoTimestamp(payload.lastModified)
    ? payload.lastModified
    : fallbackNow;

  return {
    data: {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      lastModified,
      cards,
      benefits,
      benefitRecords,
      vouchers,
    },
    droppedCount,
  };
}

/**
 * Safely parses, migrates, and validates a serialized `AppData` JSON string.
 * Never throws; distinguishes `future-version` (strict read-only protection) from `recovered`
 * (corrupt JSON, invalid structure, or quarantined/dropped records).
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
  const targetVersion = options?.targetVersion ?? CURRENT_SCHEMA_VERSION;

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
      rawPayload: rawJson,
      error: `Failed to parse stored JSON: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  if (!isPlainObject(parsed)) {
    return {
      data: createEmptyAppData(now),
      status: 'recovered',
      rawPayload: rawJson,
      error: 'Stored payload is not a JSON object.',
    };
  }

  if (
    typeof parsed.schemaVersion === 'number' &&
    Number.isInteger(parsed.schemaVersion) &&
    parsed.schemaVersion > targetVersion
  ) {
    return {
      data: createEmptyAppData(now),
      status: 'future-version',
      detectedSchemaVersion: parsed.schemaVersion,
      error: `本地数据版本 (v${parsed.schemaVersion}) 高于当前应用支持的版本 (v${targetVersion})，已进入只读保护模式，请刷新或更新应用后再编辑。`,
    };
  }

  const migratedResult = migrateRawAppData(
    parsed,
    options?.migrations ?? SCHEMA_MIGRATIONS,
    targetVersion,
  );
  if (!migratedResult) {
    return {
      data: createEmptyAppData(now),
      status: 'recovered',
      rawPayload: rawJson,
      error: `Unsupported or unmigratable schemaVersion: ${String(parsed.schemaVersion)}`,
    };
  }

  const sanitized = sanitizeAppData(migratedResult.payload, now);
  if (!sanitized) {
    return {
      data: createEmptyAppData(now),
      status: 'recovered',
      rawPayload: rawJson,
      error: 'Stored payload is missing required entity collections.',
    };
  }

  if (sanitized.droppedCount > 0) {
    return {
      data: sanitized.data,
      status: 'recovered',
      rawPayload: rawJson,
      droppedCount: sanitized.droppedCount,
      error: `检测到 ${sanitized.droppedCount} 条异常记录已在加载时隔离，原始数据将在首次写入前自动备份。`,
    };
  }

  return {
    data: sanitized.data,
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

/**
 * Persists `AppData` to `localStorage`, stamping `schemaVersion` and `lastModified`.
 * - Strictly refuses to overwrite storage containing a future `schemaVersion`.
 * - Automatically backs up corrupted/recovered raw storage payloads to
 *   `cardperk:app-data:corrupt-<timestamp>` once before overwriting `STORAGE_KEY`.
 */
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

  let backupKey: string | undefined;
  try {
    const existingRaw = storage.getItem(STORAGE_KEY);
    if (existingRaw !== null && existingRaw.trim().length > 0) {
      const inspection = parseAppDataJson(existingRaw, { now });
      if (inspection.status === 'future-version') {
        return {
          ok: false,
          data: payload,
          blockedReason: 'future-version',
          error:
            inspection.error ??
            '当前本地数据版本高于应用支持版本，已启用只读保护，禁止覆盖原数据。',
        };
      }
      if (inspection.status === 'recovered') {
        const parsedTs = Date.parse(now);
        const backupTimestamp = Number.isNaN(parsedTs) ? Date.now() : parsedTs;
        backupKey = backupCorruptRawData(existingRaw, storage, backupTimestamp) ?? undefined;
      }
    }
  } catch {
    // Ignore pre-write read errors so we still attempt setItem and report write errors accurately.
  }

  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(payload));
    return {
      ok: true,
      data: payload,
      ...(backupKey ? { backupKey } : {}),
    };
  } catch (err) {
    return {
      ok: false,
      data: payload,
      ...(backupKey ? { backupKey } : {}),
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
