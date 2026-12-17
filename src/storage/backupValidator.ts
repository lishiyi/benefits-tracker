import {
  formatCalendarDate,
  parseAnniversaryDate,
  parseDateInput,
  type DateInput,
} from '../engine/cycleEngine';
import {
  SCHEMA_MIGRATIONS,
  isValidIsoTimestamp,
  migrateRawAppData,
  type MigrationRegistry,
} from './localStore';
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

export interface AppDataSummary {
  schemaVersion: number;
  lastModified: string;
  cardCount: number;
  activeCardCount: number;
  archivedCardCount: number;
  benefitCount: number;
  benefitRecordCount: number;
  voucherCount: number;
  activeVoucherCount: number;
}

export type BackupValidationResult =
  | {
      ok: true;
      data: AppData;
      summary: AppDataSummary;
      migrated: boolean;
    }
  | {
      ok: false;
      errors: string[];
    };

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

const MAX_REPORTED_ERRORS = 12;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isNonNegativeFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isOptionalNonNegativeFiniteNumber(value: unknown): value is number | undefined {
  return value === undefined || isNonNegativeFiniteNumber(value);
}

function isOptionalString(value: unknown): value is string | undefined {
  return value === undefined || typeof value === 'string';
}

function pushError(errors: string[], message: string): void {
  if (errors.length < MAX_REPORTED_ERRORS) {
    errors.push(message);
  }
}

/** Computes a concise entity count summary for UI confirmation and conflict dialogs. */
export function summarizeAppData(data: AppData): AppDataSummary {
  const activeCardCount = data.cards.filter((card) => !card.archived).length;
  const archivedCardCount = data.cards.length - activeCardCount;
  const activeVoucherCount = data.vouchers.filter((voucher) => voucher.status === 'active').length;

  return {
    schemaVersion: data.schemaVersion,
    lastModified: data.lastModified,
    cardCount: data.cards.length,
    activeCardCount,
    archivedCardCount,
    benefitCount: data.benefits.length,
    benefitRecordCount: Object.keys(data.benefitRecords).length,
    voucherCount: data.vouchers.length,
    activeVoucherCount,
  };
}

/**
 * Produces a canonical, credential-free JSON representation of `AppData`.
 * Explicitly whitelists domain fields so sync tokens/config can never leak into exports or Gists.
 */
export function toCanonicalAppData(data: AppData): AppData {
  const cards: Card[] = data.cards.map((card) => ({
    id: card.id,
    name: card.name,
    issuer: card.issuer,
    nickname: card.nickname,
    annualFee: card.annualFee,
    anniversaryDate: card.anniversaryDate,
    color: card.color,
    archived: card.archived,
    createdAt: card.createdAt,
    ...(card.presetId !== undefined ? { presetId: card.presetId } : {}),
    ...(card.dismissedPresetBenefitIds && card.dismissedPresetBenefitIds.length > 0
      ? { dismissedPresetBenefitIds: [...card.dismissedPresetBenefitIds] }
      : {}),
    ...(card.renewalReviews && card.renewalReviews.length > 0
      ? {
          renewalReviews: card.renewalReviews.map((review) => ({
            id: review.id,
            cycleYear: review.cycleYear,
            anniversaryDate: review.anniversaryDate,
            annualFee: review.annualFee,
            decision: review.decision,
            ...(review.decidedAt !== undefined ? { decidedAt: review.decidedAt } : {}),
            ...(review.retentionOffer !== undefined
              ? {
                  retentionOffer: {
                    summary: review.retentionOffer.summary,
                    ...(review.retentionOffer.bonusValue !== undefined
                      ? { bonusValue: review.retentionOffer.bonusValue }
                      : {}),
                    ...(review.retentionOffer.minSpend !== undefined
                      ? { minSpend: review.retentionOffer.minSpend }
                      : {}),
                    ...(review.retentionOffer.deadline !== undefined
                      ? { deadline: review.retentionOffer.deadline }
                      : {}),
                  },
                }
              : {}),
            ...(review.note !== undefined ? { note: review.note } : {}),
          })),
        }
      : {}),
  }));

  const benefits: Benefit[] = data.benefits.map((benefit) => ({
    id: benefit.id,
    cardId: benefit.cardId,
    title: benefit.title,
    category: benefit.category,
    amount: benefit.amount,
    ...(benefit.personalValue !== undefined ? { personalValue: benefit.personalValue } : {}),
    currency: benefit.currency,
    frequency: benefit.frequency,
    ...(benefit.notes !== undefined ? { notes: benefit.notes } : {}),
    ...(benefit.presetBenefitId !== undefined ? { presetBenefitId: benefit.presetBenefitId } : {}),
    ...(benefit.presetNotes !== undefined ? { presetNotes: benefit.presetNotes } : {}),
    ...(benefit.isCustom === true ? { isCustom: true } : {}),
    ...(benefit.userEditedFields && benefit.userEditedFields.length > 0
      ? { userEditedFields: [...benefit.userEditedFields] }
      : {}),
    ...(benefit.presetSyncedSnapshot !== undefined
      ? {
          presetSyncedSnapshot: {
            title: benefit.presetSyncedSnapshot.title,
            category: benefit.presetSyncedSnapshot.category,
            amount: benefit.presetSyncedSnapshot.amount,
            currency: benefit.presetSyncedSnapshot.currency,
            frequency: benefit.presetSyncedSnapshot.frequency,
            ...(benefit.presetSyncedSnapshot.notes !== undefined
              ? { notes: benefit.presetSyncedSnapshot.notes }
              : {}),
          },
        }
      : {}),
  }));

  const benefitRecords: Record<string, BenefitRecord> = {};
  for (const key of Object.keys(data.benefitRecords).sort()) {
    const record = data.benefitRecords[key];
    if (!record) continue;
    const normalizedKey = makeBenefitRecordKey(record.benefitId, record.cycleKey);
    const canonicalEntries: BenefitRedemptionEntry[] | undefined =
      record.entries && record.entries.length > 0
        ? record.entries.map((entry) => ({
            amount: entry.amount,
            ...(entry.status !== undefined ? { status: entry.status } : {}),
            ...(entry.spentDate !== undefined ? { spentDate: entry.spentDate } : {}),
            ...(entry.updatedAt !== undefined ? { updatedAt: entry.updatedAt } : {}),
            ...(entry.note !== undefined ? { note: entry.note } : {}),
          }))
        : undefined;
    benefitRecords[normalizedKey] = {
      benefitId: record.benefitId,
      cycleKey: record.cycleKey,
      usedAmount: record.usedAmount,
      ...(record.status !== undefined ? { status: record.status } : {}),
      ...(record.spentDate !== undefined ? { spentDate: record.spentDate } : {}),
      ...(canonicalEntries !== undefined ? { entries: canonicalEntries } : {}),
      skipped: record.skipped,
      updatedAt: record.updatedAt,
      ...(record.note !== undefined ? { note: record.note } : {}),
    };
  }

  const vouchers: Voucher[] = data.vouchers.map((voucher) => ({
    id: voucher.id,
    ...(voucher.cardId !== undefined ? { cardId: voucher.cardId } : {}),
    title: voucher.title,
    type: voucher.type,
    value: voucher.value,
    ...(voucher.personalValue !== undefined ? { personalValue: voucher.personalValue } : {}),
    currency: voucher.currency,
    expirationDate: voucher.expirationDate,
    ...(voucher.code !== undefined ? { code: voucher.code } : {}),
    ...(voucher.note !== undefined ? { note: voucher.note } : {}),
    status: voucher.status,
  }));

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    lastModified: data.lastModified,
    cards,
    benefits,
    benefitRecords,
    vouchers,
  };
}

/**
 * Serializes canonical `AppData` as formatted JSON for local backup download or cloud upload.
 * Self-checks the output with `validateAppDataBackup` so invalid payloads can never be
 * silently exported or pushed to cloud storage.
 */
export function serializeAppDataForBackup(data: AppData): string {
  const json = JSON.stringify(toCanonicalAppData(data), null, 2);
  const validation = validateAppDataBackup(json);
  if (!validation.ok) {
    throw new Error(
      `无法导出或同步备份数据：数据自检未通过（${validation.errors.slice(0, 3).join('；')}）`,
    );
  }
  return json;
}

/** Builds a dated backup filename, e.g. `cardperk-backup-2026-12-12.json`. */
export function buildBackupFilename(today: DateInput = new Date()): string {
  const dateStr = formatCalendarDate(parseDateInput(today));
  return `cardperk-backup-${dateStr}.json`;
}

/**
 * Strictly validates an untrusted backup JSON string or parsed object against the `AppData` schema.
 * Unlike `localStore.parseAppDataJson` (which silently drops malformed items to prevent boot crashes),
 * this validator rejects ANY corrupted or structurally invalid record so bad imports never taint local data.
 */
export function validateAppDataBackup(
  input: string | unknown,
  options?: {
    migrations?: MigrationRegistry;
    targetVersion?: number;
  },
): BackupValidationResult {
  let parsed: unknown = input;
  if (typeof input === 'string') {
    if (input.trim().length === 0) {
      return { ok: false, errors: ['JSON 内容为空。'] };
    }
    try {
      parsed = JSON.parse(input);
    } catch (err) {
      return {
        ok: false,
        errors: [`JSON 语法解析失败：${err instanceof Error ? err.message : String(err)}`],
      };
    }
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, errors: ['根节点必须是 JSON 对象。'] };
  }

  const targetVersion = options?.targetVersion ?? CURRENT_SCHEMA_VERSION;
  const rawVersion = parsed.schemaVersion;
  if (typeof rawVersion !== 'number' || !Number.isInteger(rawVersion) || rawVersion < 1) {
    return { ok: false, errors: ['缺少有效的 schemaVersion 字段（必须为正整数）。'] };
  }
  if (rawVersion > targetVersion) {
    return {
      ok: false,
      errors: [
        `备份数据的 schemaVersion (${rawVersion}) 高于当前应用支持的版本 (${targetVersion})，请先升级应用。`,
      ],
    };
  }

  const migratedResult = migrateRawAppData(
    parsed,
    options?.migrations ?? SCHEMA_MIGRATIONS,
    targetVersion,
  );
  if (!migratedResult) {
    return {
      ok: false,
      errors: [`无法将 schemaVersion ${rawVersion} 迁移到当前版本 ${targetVersion}。`],
    };
  }

  const payload = migratedResult.payload;
  const errors: string[] = [];

  if (!isValidIsoTimestamp(payload.lastModified)) {
    pushError(errors, 'lastModified 必须是合法的 ISO 8601 时间字符串。');
  }

  if (!Array.isArray(payload.cards)) {
    pushError(errors, 'cards 必须是数组。');
  }
  if (!Array.isArray(payload.benefits)) {
    pushError(errors, 'benefits 必须是数组。');
  }
  if (!isPlainObject(payload.benefitRecords)) {
    pushError(errors, 'benefitRecords 必须是键值对象。');
  }
  if (!Array.isArray(payload.vouchers)) {
    pushError(errors, 'vouchers 必须是数组。');
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const rawCards = payload.cards as unknown[];
  const rawBenefits = payload.benefits as unknown[];
  const rawRecords = payload.benefitRecords as Record<string, unknown>;
  const rawVouchers = payload.vouchers as unknown[];

  const cards: Card[] = [];
  const cardIds = new Set<string>();

  for (let i = 0; i < rawCards.length; i += 1) {
    const item = rawCards[i];
    if (!isPlainObject(item)) {
      pushError(errors, `cards[${i}] 必须是对象。`);
      continue;
    }
    if (!isNonEmptyString(item.id)) {
      pushError(errors, `cards[${i}].id 必须是非空字符串。`);
      continue;
    }
    if (cardIds.has(item.id)) {
      pushError(errors, `cards[${i}].id ("${item.id}") 存在重复。`);
      continue;
    }
    if (!isNonEmptyString(item.name)) {
      pushError(errors, `cards[${i}].name 必须是非空字符串。`);
      continue;
    }
    if (typeof item.issuer !== 'string') {
      pushError(errors, `cards[${i}].issuer 必须是字符串。`);
      continue;
    }
    if (item.nickname !== undefined && typeof item.nickname !== 'string') {
      pushError(errors, `cards[${i}].nickname 若存在必须是字符串。`);
      continue;
    }
    if (!isNonNegativeFiniteNumber(item.annualFee)) {
      pushError(errors, `cards[${i}].annualFee 必须是大于等于 0 的数字。`);
      continue;
    }
    if (item.anniversaryDate !== undefined && typeof item.anniversaryDate !== 'string') {
      pushError(errors, `cards[${i}].anniversaryDate 必须是 MM-DD 字符串。`);
      continue;
    }
    const normalizedAnniversaryDate =
      typeof item.anniversaryDate === 'string' ? item.anniversaryDate.trim() : '';
    if (normalizedAnniversaryDate.length > 0) {
      try {
        parseAnniversaryDate(normalizedAnniversaryDate);
      } catch {
        pushError(
          errors,
          `cards[${i}].anniversaryDate ("${normalizedAnniversaryDate}") 不是合法的 MM-DD 日期。`,
        );
        continue;
      }
    }
    if (!isNonEmptyString(item.color)) {
      pushError(errors, `cards[${i}].color 必须是非空字符串。`);
      continue;
    }
    if (item.archived !== undefined && typeof item.archived !== 'boolean') {
      pushError(errors, `cards[${i}].archived 若存在必须是布尔值。`);
      continue;
    }
    if (!isValidIsoTimestamp(item.createdAt)) {
      pushError(errors, `cards[${i}].createdAt 必须是合法的 ISO 时间字符串。`);
      continue;
    }
    if (!isOptionalString(item.presetId)) {
      pushError(errors, `cards[${i}].presetId 若存在必须是字符串。`);
      continue;
    }
    if (
      item.dismissedPresetBenefitIds !== undefined &&
      (!Array.isArray(item.dismissedPresetBenefitIds) ||
        !item.dismissedPresetBenefitIds.every((entry) => typeof entry === 'string'))
    ) {
      pushError(errors, `cards[${i}].dismissedPresetBenefitIds 若存在必须是字符串数组。`);
      continue;
    }

    let normalizedRenewalReviews: RenewalReview[] | undefined;
    if (item.renewalReviews !== undefined) {
      if (!Array.isArray(item.renewalReviews)) {
        pushError(errors, `cards[${i}].renewalReviews 若存在必须是数组。`);
        continue;
      }
      const reviewIds = new Set<string>();
      const validReviews: RenewalReview[] = [];
      let reviewsValid = true;
      for (let r = 0; r < item.renewalReviews.length; r += 1) {
        const rawReview = item.renewalReviews[r];
        if (!isPlainObject(rawReview)) {
          pushError(errors, `cards[${i}].renewalReviews[${r}] 必须是对象。`);
          reviewsValid = false;
          continue;
        }
        if (!isNonEmptyString(rawReview.id)) {
          pushError(errors, `cards[${i}].renewalReviews[${r}].id 必须是非空字符串。`);
          reviewsValid = false;
          continue;
        }
        if (reviewIds.has(rawReview.id)) {
          pushError(errors, `cards[${i}].renewalReviews[${r}].id ("${rawReview.id}") 存在重复。`);
          reviewsValid = false;
          continue;
        }
        if (
          typeof rawReview.cycleYear !== 'number' ||
          !Number.isInteger(rawReview.cycleYear) ||
          rawReview.cycleYear < 1900 ||
          rawReview.cycleYear > 9999
        ) {
          pushError(errors, `cards[${i}].renewalReviews[${r}].cycleYear 必须是合法年份整数。`);
          reviewsValid = false;
          continue;
        }
        if (typeof rawReview.anniversaryDate !== 'string') {
          pushError(
            errors,
            `cards[${i}].renewalReviews[${r}].anniversaryDate 必须是 YYYY-MM-DD 字符串。`,
          );
          reviewsValid = false;
          continue;
        }
        try {
          parseDateInput(rawReview.anniversaryDate);
        } catch {
          pushError(
            errors,
            `cards[${i}].renewalReviews[${r}].anniversaryDate ("${rawReview.anniversaryDate}") 不是合法的 YYYY-MM-DD 日期。`,
          );
          reviewsValid = false;
          continue;
        }
        if (!isNonNegativeFiniteNumber(rawReview.annualFee)) {
          pushError(errors, `cards[${i}].renewalReviews[${r}].annualFee 必须是大于等于 0 的数字。`);
          reviewsValid = false;
          continue;
        }
        if (typeof rawReview.decision !== 'string' || !VALID_RENEWAL_DECISIONS.has(rawReview.decision)) {
          pushError(
            errors,
            `cards[${i}].renewalReviews[${r}].decision ("${String(rawReview.decision)}") 不是受支持的续费决策。`,
          );
          reviewsValid = false;
          continue;
        }
        if (rawReview.decidedAt !== undefined && !isValidIsoTimestamp(rawReview.decidedAt)) {
          pushError(
            errors,
            `cards[${i}].renewalReviews[${r}].decidedAt 若存在必须是合法的 ISO 时间字符串。`,
          );
          reviewsValid = false;
          continue;
        }
        if (!isOptionalString(rawReview.note)) {
          pushError(errors, `cards[${i}].renewalReviews[${r}].note 若存在必须是字符串。`);
          reviewsValid = false;
          continue;
        }

        let normalizedOffer: RetentionOffer | undefined;
        if (rawReview.retentionOffer !== undefined) {
          const rawOffer = rawReview.retentionOffer;
          if (!isPlainObject(rawOffer)) {
            pushError(errors, `cards[${i}].renewalReviews[${r}].retentionOffer 若存在必须是对象。`);
            reviewsValid = false;
            continue;
          }
          if (!isNonEmptyString(rawOffer.summary)) {
            pushError(
              errors,
              `cards[${i}].renewalReviews[${r}].retentionOffer.summary 必须是非空字符串。`,
            );
            reviewsValid = false;
            continue;
          }
          if (!isOptionalNonNegativeFiniteNumber(rawOffer.bonusValue)) {
            pushError(
              errors,
              `cards[${i}].renewalReviews[${r}].retentionOffer.bonusValue 若存在必须是大于等于 0 的数字。`,
            );
            reviewsValid = false;
            continue;
          }
          if (!isOptionalNonNegativeFiniteNumber(rawOffer.minSpend)) {
            pushError(
              errors,
              `cards[${i}].renewalReviews[${r}].retentionOffer.minSpend 若存在必须是大于等于 0 的数字。`,
            );
            reviewsValid = false;
            continue;
          }
          if (rawOffer.deadline !== undefined) {
            if (typeof rawOffer.deadline !== 'string') {
              pushError(
                errors,
                `cards[${i}].renewalReviews[${r}].retentionOffer.deadline 若存在必须是 YYYY-MM-DD 字符串。`,
              );
              reviewsValid = false;
              continue;
            }
            try {
              parseDateInput(rawOffer.deadline);
            } catch {
              pushError(
                errors,
                `cards[${i}].renewalReviews[${r}].retentionOffer.deadline ("${rawOffer.deadline}") 不是合法的 YYYY-MM-DD 日期。`,
              );
              reviewsValid = false;
              continue;
            }
          }
          normalizedOffer = {
            summary: rawOffer.summary,
            ...(rawOffer.bonusValue !== undefined ? { bonusValue: rawOffer.bonusValue } : {}),
            ...(rawOffer.minSpend !== undefined ? { minSpend: rawOffer.minSpend } : {}),
            ...(rawOffer.deadline !== undefined ? { deadline: rawOffer.deadline } : {}),
          };
        }

        reviewIds.add(rawReview.id);
        validReviews.push({
          id: rawReview.id,
          cycleYear: rawReview.cycleYear,
          anniversaryDate: rawReview.anniversaryDate,
          annualFee: rawReview.annualFee,
          decision: rawReview.decision as RenewalDecision,
          ...(rawReview.decidedAt !== undefined ? { decidedAt: rawReview.decidedAt } : {}),
          ...(normalizedOffer !== undefined ? { retentionOffer: normalizedOffer } : {}),
          ...(rawReview.note !== undefined ? { note: rawReview.note } : {}),
        });
      }
      if (!reviewsValid) {
        continue;
      }
      if (validReviews.length > 0) {
        normalizedRenewalReviews = validReviews;
      }
    }

    cardIds.add(item.id);
    cards.push({
      id: item.id,
      name: item.name,
      issuer: item.issuer,
      nickname: typeof item.nickname === 'string' ? item.nickname : '',
      annualFee: item.annualFee,
      anniversaryDate: normalizedAnniversaryDate,
      color: item.color,
      archived: typeof item.archived === 'boolean' ? item.archived : false,
      createdAt: item.createdAt,
      ...(item.presetId !== undefined ? { presetId: item.presetId } : {}),
      ...(item.dismissedPresetBenefitIds && item.dismissedPresetBenefitIds.length > 0
        ? { dismissedPresetBenefitIds: [...item.dismissedPresetBenefitIds] }
        : {}),
      ...(normalizedRenewalReviews !== undefined ? { renewalReviews: normalizedRenewalReviews } : {}),
    });
  }

  const benefits: Benefit[] = [];
  const benefitIds = new Set<string>();

  for (let i = 0; i < rawBenefits.length; i += 1) {
    const item = rawBenefits[i];
    if (!isPlainObject(item)) {
      pushError(errors, `benefits[${i}] 必须是对象。`);
      continue;
    }
    if (!isNonEmptyString(item.id)) {
      pushError(errors, `benefits[${i}].id 必须是非空字符串。`);
      continue;
    }
    if (benefitIds.has(item.id)) {
      pushError(errors, `benefits[${i}].id ("${item.id}") 存在重复。`);
      continue;
    }
    if (!isNonEmptyString(item.cardId)) {
      pushError(errors, `benefits[${i}].cardId 必须是非空字符串。`);
      continue;
    }
    if (!cardIds.has(item.cardId)) {
      pushError(errors, `benefits[${i}].cardId ("${item.cardId}") 未匹配到任何卡片。`);
      continue;
    }
    if (!isNonEmptyString(item.title)) {
      pushError(errors, `benefits[${i}].title 必须是非空字符串。`);
      continue;
    }
    if (typeof item.category !== 'string') {
      pushError(errors, `benefits[${i}].category 必须是字符串。`);
      continue;
    }
    if (!isNonNegativeFiniteNumber(item.amount)) {
      pushError(errors, `benefits[${i}].amount 必须是大于等于 0 的数字。`);
      continue;
    }
    if (!isOptionalNonNegativeFiniteNumber(item.personalValue)) {
      pushError(errors, `benefits[${i}].personalValue 若存在必须是大于等于 0 的数字。`);
      continue;
    }
    if (!isNonEmptyString(item.currency)) {
      pushError(errors, `benefits[${i}].currency 必须是非空字符串。`);
      continue;
    }
    if (typeof item.frequency !== 'string' || !VALID_FREQUENCIES.has(item.frequency)) {
      pushError(errors, `benefits[${i}].frequency ("${String(item.frequency)}") 不是合法的周期类型。`);
      continue;
    }
    if (!isOptionalString(item.notes)) {
      pushError(errors, `benefits[${i}].notes 若存在必须是字符串。`);
      continue;
    }
    if (!isOptionalString(item.presetBenefitId)) {
      pushError(errors, `benefits[${i}].presetBenefitId 若存在必须是字符串。`);
      continue;
    }
    if (!isOptionalString(item.presetNotes)) {
      pushError(errors, `benefits[${i}].presetNotes 若存在必须是字符串。`);
      continue;
    }
    if (item.isCustom !== undefined && typeof item.isCustom !== 'boolean') {
      pushError(errors, `benefits[${i}].isCustom 若存在必须是布尔值。`);
      continue;
    }

    let validatedUserEditedFields: BenefitEditableField[] | undefined;
    if (item.userEditedFields !== undefined) {
      if (
        !Array.isArray(item.userEditedFields) ||
        !item.userEditedFields.every(
          (field) => typeof field === 'string' && VALID_EDITABLE_FIELDS.has(field),
        )
      ) {
        pushError(
          errors,
          `benefits[${i}].userEditedFields 若存在必须是合法的字段名称数组。`,
        );
        continue;
      }
      const deduped = Array.from(new Set(item.userEditedFields as BenefitEditableField[]));
      if (deduped.length > 0) {
        validatedUserEditedFields = deduped;
      }
    }

    let validatedSnapshot: BenefitPresetSyncSnapshot | undefined;
    if (item.presetSyncedSnapshot !== undefined) {
      const snap = item.presetSyncedSnapshot;
      if (!isPlainObject(snap)) {
        pushError(errors, `benefits[${i}].presetSyncedSnapshot 若存在必须是对象。`);
        continue;
      }
      if (!isNonEmptyString(snap.title)) {
        pushError(errors, `benefits[${i}].presetSyncedSnapshot.title 必须是非空字符串。`);
        continue;
      }
      if (typeof snap.category !== 'string') {
        pushError(errors, `benefits[${i}].presetSyncedSnapshot.category 必须是字符串。`);
        continue;
      }
      if (!isNonNegativeFiniteNumber(snap.amount)) {
        pushError(errors, `benefits[${i}].presetSyncedSnapshot.amount 必须是大于等于 0 的数字。`);
        continue;
      }
      if (!isNonEmptyString(snap.currency)) {
        pushError(errors, `benefits[${i}].presetSyncedSnapshot.currency 必须是非空字符串。`);
        continue;
      }
      if (typeof snap.frequency !== 'string' || !VALID_FREQUENCIES.has(snap.frequency)) {
        pushError(
          errors,
          `benefits[${i}].presetSyncedSnapshot.frequency ("${String(snap.frequency)}") 不是合法的周期类型。`,
        );
        continue;
      }
      if (!isOptionalString(snap.notes)) {
        pushError(errors, `benefits[${i}].presetSyncedSnapshot.notes 若存在必须是字符串。`);
        continue;
      }
      validatedSnapshot = {
        title: snap.title,
        category: snap.category,
        amount: snap.amount,
        currency: snap.currency,
        frequency: snap.frequency as BenefitFrequency,
        ...(snap.notes !== undefined ? { notes: snap.notes } : {}),
      };
    }

    benefitIds.add(item.id);
    benefits.push({
      id: item.id,
      cardId: item.cardId,
      title: item.title,
      category: item.category,
      amount: item.amount,
      ...(item.personalValue !== undefined ? { personalValue: item.personalValue } : {}),
      currency: item.currency,
      frequency: item.frequency as BenefitFrequency,
      ...(item.notes !== undefined ? { notes: item.notes } : {}),
      ...(item.presetBenefitId !== undefined ? { presetBenefitId: item.presetBenefitId } : {}),
      ...(item.presetNotes !== undefined ? { presetNotes: item.presetNotes } : {}),
      ...(item.isCustom === true ? { isCustom: true } : {}),
      ...(validatedUserEditedFields !== undefined
        ? { userEditedFields: validatedUserEditedFields }
        : {}),
      ...(validatedSnapshot !== undefined ? { presetSyncedSnapshot: validatedSnapshot } : {}),
    });
  }

  const benefitRecords: Record<string, BenefitRecord> = {};
  for (const [entryKey, item] of Object.entries(rawRecords)) {
    if (!isPlainObject(item)) {
      pushError(errors, `benefitRecords["${entryKey}"] 必须是对象。`);
      continue;
    }
    if (!isNonEmptyString(item.benefitId)) {
      pushError(errors, `benefitRecords["${entryKey}"].benefitId 必须是非空字符串。`);
      continue;
    }
    if (!isNonEmptyString(item.cycleKey)) {
      pushError(errors, `benefitRecords["${entryKey}"].cycleKey 必须是非空字符串。`);
      continue;
    }
    if (!isNonNegativeFiniteNumber(item.usedAmount)) {
      pushError(errors, `benefitRecords["${entryKey}"].usedAmount 必须是大于等于 0 的数字。`);
      continue;
    }
    if (typeof item.skipped !== 'boolean') {
      pushError(errors, `benefitRecords["${entryKey}"].skipped 必须是布尔值。`);
      continue;
    }
    if (!isValidIsoTimestamp(item.updatedAt)) {
      pushError(errors, `benefitRecords["${entryKey}"].updatedAt 必须是合法的 ISO 时间字符串。`);
      continue;
    }
    if (!isOptionalString(item.note)) {
      pushError(errors, `benefitRecords["${entryKey}"].note 若存在必须是字符串。`);
      continue;
    }
    if (
      item.status !== undefined &&
      (typeof item.status !== 'string' || !VALID_REDEMPTION_STATUSES.has(item.status))
    ) {
      pushError(
        errors,
        `benefitRecords["${entryKey}"].status ("${String(item.status)}") 必须是 "posted" 或 "pending"。`,
      );
      continue;
    }
    if (item.spentDate !== undefined) {
      if (typeof item.spentDate !== 'string') {
        pushError(
          errors,
          `benefitRecords["${entryKey}"].spentDate 若存在必须是 YYYY-MM-DD 字符串。`,
        );
        continue;
      }
      try {
        parseDateInput(item.spentDate);
      } catch {
        pushError(
          errors,
          `benefitRecords["${entryKey}"].spentDate ("${item.spentDate}") 不是合法的 YYYY-MM-DD 日期。`,
        );
        continue;
      }
    }

    let validatedEntries: BenefitRedemptionEntry[] | undefined;
    if (item.entries !== undefined) {
      if (!Array.isArray(item.entries)) {
        pushError(errors, `benefitRecords["${entryKey}"].entries 若存在必须是数组。`);
        continue;
      }
      let entryInvalid = false;
      const parsedEntries: BenefitRedemptionEntry[] = [];
      for (let idx = 0; idx < item.entries.length; idx += 1) {
        const rawEntry = item.entries[idx];
        if (!isPlainObject(rawEntry)) {
          pushError(errors, `benefitRecords["${entryKey}"].entries[${idx}] 必须是对象。`);
          entryInvalid = true;
          break;
        }
        if (!isNonNegativeFiniteNumber(rawEntry.amount)) {
          pushError(
            errors,
            `benefitRecords["${entryKey}"].entries[${idx}].amount 必须是大于等于 0 的数字。`,
          );
          entryInvalid = true;
          break;
        }
        if (
          rawEntry.status !== undefined &&
          (typeof rawEntry.status !== 'string' || !VALID_REDEMPTION_STATUSES.has(rawEntry.status))
        ) {
          pushError(
            errors,
            `benefitRecords["${entryKey}"].entries[${idx}].status ("${String(rawEntry.status)}") 必须是 "posted" 或 "pending"。`,
          );
          entryInvalid = true;
          break;
        }
        if (rawEntry.spentDate !== undefined) {
          if (typeof rawEntry.spentDate !== 'string') {
            pushError(
              errors,
              `benefitRecords["${entryKey}"].entries[${idx}].spentDate 若存在必须是 YYYY-MM-DD 字符串。`,
            );
            entryInvalid = true;
            break;
          }
          try {
            parseDateInput(rawEntry.spentDate);
          } catch {
            pushError(
              errors,
              `benefitRecords["${entryKey}"].entries[${idx}].spentDate ("${rawEntry.spentDate}") 不是合法的 YYYY-MM-DD 日期。`,
            );
            entryInvalid = true;
            break;
          }
        }
        if (rawEntry.updatedAt !== undefined && !isValidIsoTimestamp(rawEntry.updatedAt)) {
          pushError(
            errors,
            `benefitRecords["${entryKey}"].entries[${idx}].updatedAt 若存在必须是合法的 ISO 时间字符串。`,
          );
          entryInvalid = true;
          break;
        }
        if (!isOptionalString(rawEntry.note)) {
          pushError(
            errors,
            `benefitRecords["${entryKey}"].entries[${idx}].note 若存在必须是字符串。`,
          );
          entryInvalid = true;
          break;
        }
        parsedEntries.push({
          amount: rawEntry.amount,
          ...(rawEntry.status !== undefined
            ? { status: rawEntry.status as BenefitRedemptionStatus }
            : {}),
          ...(rawEntry.spentDate !== undefined ? { spentDate: rawEntry.spentDate } : {}),
          ...(rawEntry.updatedAt !== undefined ? { updatedAt: rawEntry.updatedAt } : {}),
          ...(rawEntry.note !== undefined ? { note: rawEntry.note } : {}),
        });
      }
      if (entryInvalid) {
        continue;
      }
      if (parsedEntries.length > 0) {
        validatedEntries = parsedEntries;
      }
    }

    const normalizedKey = makeBenefitRecordKey(item.benefitId, item.cycleKey);
    benefitRecords[normalizedKey] = {
      benefitId: item.benefitId,
      cycleKey: item.cycleKey,
      usedAmount: item.usedAmount,
      ...(item.status !== undefined ? { status: item.status as BenefitRedemptionStatus } : {}),
      ...(item.spentDate !== undefined ? { spentDate: item.spentDate } : {}),
      ...(validatedEntries !== undefined ? { entries: validatedEntries } : {}),
      skipped: item.skipped,
      updatedAt: item.updatedAt,
      ...(item.note !== undefined ? { note: item.note } : {}),
    };
  }

  const vouchers: Voucher[] = [];
  const voucherIds = new Set<string>();

  for (let i = 0; i < rawVouchers.length; i += 1) {
    const item = rawVouchers[i];
    if (!isPlainObject(item)) {
      pushError(errors, `vouchers[${i}] 必须是对象。`);
      continue;
    }
    if (!isNonEmptyString(item.id)) {
      pushError(errors, `vouchers[${i}].id 必须是非空字符串。`);
      continue;
    }
    if (voucherIds.has(item.id)) {
      pushError(errors, `vouchers[${i}].id ("${item.id}") 存在重复。`);
      continue;
    }
    if (!isOptionalString(item.cardId)) {
      pushError(errors, `vouchers[${i}].cardId 若存在必须是字符串。`);
      continue;
    }
    if (!isNonEmptyString(item.title)) {
      pushError(errors, `vouchers[${i}].title 必须是非空字符串。`);
      continue;
    }
    if (typeof item.type !== 'string' || !VALID_VOUCHER_TYPES.has(item.type)) {
      pushError(errors, `vouchers[${i}].type ("${String(item.type)}") 不是合法的卡券类型。`);
      continue;
    }
    if (!isNonNegativeFiniteNumber(item.value)) {
      pushError(errors, `vouchers[${i}].value 必须是大于等于 0 的数字。`);
      continue;
    }
    if (!isOptionalNonNegativeFiniteNumber(item.personalValue)) {
      pushError(errors, `vouchers[${i}].personalValue 若存在必须是大于等于 0 的数字。`);
      continue;
    }
    if (!isNonEmptyString(item.currency)) {
      pushError(errors, `vouchers[${i}].currency 必须是非空字符串。`);
      continue;
    }
    if (typeof item.expirationDate !== 'string') {
      pushError(errors, `vouchers[${i}].expirationDate 必须是 YYYY-MM-DD 字符串。`);
      continue;
    }
    try {
      parseDateInput(item.expirationDate);
    } catch {
      pushError(
        errors,
        `vouchers[${i}].expirationDate ("${item.expirationDate}") 不是合法的 YYYY-MM-DD 日期。`,
      );
      continue;
    }
    if (!isOptionalString(item.code)) {
      pushError(errors, `vouchers[${i}].code 若存在必须是字符串。`);
      continue;
    }
    if (!isOptionalString(item.note)) {
      pushError(errors, `vouchers[${i}].note 若存在必须是字符串。`);
      continue;
    }
    if (typeof item.status !== 'string' || !VALID_VOUCHER_STATUSES.has(item.status)) {
      pushError(errors, `vouchers[${i}].status ("${String(item.status)}") 不是合法的状态值。`);
      continue;
    }

    voucherIds.add(item.id);
    vouchers.push({
      id: item.id,
      ...(item.cardId && item.cardId.trim().length > 0 ? { cardId: item.cardId } : {}),
      title: item.title,
      type: item.type as VoucherType,
      value: item.value,
      ...(item.personalValue !== undefined ? { personalValue: item.personalValue } : {}),
      currency: item.currency,
      expirationDate: item.expirationDate,
      ...(item.code !== undefined ? { code: item.code } : {}),
      ...(item.note !== undefined ? { note: item.note } : {}),
      status: item.status as VoucherStatus,
    });
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const canonicalData = toCanonicalAppData({
    schemaVersion: CURRENT_SCHEMA_VERSION,
    lastModified: payload.lastModified as string,
    cards,
    benefits,
    benefitRecords,
    vouchers,
  });

  return {
    ok: true,
    data: canonicalData,
    summary: summarizeAppData(canonicalData),
    migrated: migratedResult.migrated,
  };
}
