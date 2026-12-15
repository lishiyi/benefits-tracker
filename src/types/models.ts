/**
 * Core domain models for CardPerk.
 * All persisted data conforms to `AppData` at `CURRENT_SCHEMA_VERSION`.
 */

export const CURRENT_SCHEMA_VERSION = 1 as const;

export type BenefitFrequency =
  | 'monthly'
  | 'quarterly'
  | 'semi-annual'
  | 'annual-calendar'
  | 'annual-cardmember';

export type VoucherType =
  | 'fnc'
  | 'airline-credit'
  | 'gift-card'
  | 'coupon'
  | 'other';

export type VoucherStatus = 'active' | 'used' | 'expired';

export type UrgencyLevel = 'urgent' | 'warning' | 'normal';

export type ValuationMode = 'face' | 'personal';

export type BenefitRedemptionStatus = 'posted' | 'pending';

export type RenewalDecision = 'keep' | 'downgrade' | 'cancel' | 'undecided';

export interface RetentionOffer {
  /** Human-readable offer summary (e.g., "Spend $3,000 in 3 months for 30k pts"). */
  summary: string;
  /** Estimated cash value of the retention bonus (>= 0). */
  bonusValue?: number;
  /** Minimum spend requirement (>= 0). */
  minSpend?: number;
  /** Optional spend deadline in `YYYY-MM-DD` format. */
  deadline?: string;
}

export interface RenewalReview {
  id: string;
  /** Anniversary year corresponding to this annual fee cycle (e.g., 2026). */
  cycleYear: number;
  /** Resolved anniversary date (`YYYY-MM-DD`) for this review cycle. */
  anniversaryDate: string;
  /** Snapshot of the card's annual fee when evaluated. */
  annualFee: number;
  decision: RenewalDecision;
  /** ISO 8601 timestamp when the decision was recorded. */
  decidedAt?: string;
  /** Optional retention offer details offered by the issuer. */
  retentionOffer?: RetentionOffer;
  note?: string;
}

/** Composite index key for BenefitRecord entries: `${benefitId}::${cycleKey}`. */
export type BenefitRecordKey = `${string}::${string}`;

export interface Card {
  id: string;
  name: string;
  issuer: string;
  /** Used to distinguish multiple copies of the same card or note last 4 digits. */
  nickname: string;
  annualFee: number;
  /** Cardmember anniversary date in `MM-DD` format (e.g., "03-15"). */
  anniversaryDate: string;
  color: string;
  archived: boolean;
  /** ISO 8601 timestamp of card creation. */
  createdAt: string;
  /** Optional built-in preset template ID linked to this card for automatic benefit sync. */
  presetId?: string;
  /** Optional list of preset benefit IDs explicitly unchecked or deleted by the user. */
  dismissedPresetBenefitIds?: string[];
  /** Optional annual fee renewal decisions and retention offer history. */
  renewalReviews?: RenewalReview[];
}

export type BenefitEditableField =
  | 'title'
  | 'category'
  | 'amount'
  | 'currency'
  | 'frequency'
  | 'notes';

export interface BenefitPresetSyncSnapshot {
  title: string;
  category: string;
  amount: number;
  currency: string;
  frequency: BenefitFrequency;
  notes?: string;
}

export interface Benefit {
  id: string;
  cardId: string;
  title: string;
  category: string;
  amount: number;
  /** Optional user-defined personal valuation per cycle (>= 0). `undefined` defaults to face `amount`; `0` means valued at $0. */
  personalValue?: number;
  currency: string;
  frequency: BenefitFrequency;
  notes?: string;
  /** Optional preset benefit ID linking this benefit to its template definition. */
  presetBenefitId?: string;
  /** Optional template-provided usage notes stored separately so sync never overwrites user `notes`. */
  presetNotes?: string;
  /** Marks a user-created benefit so title-based preset fallback will not take it over. */
  isCustom?: boolean;
  /** Fields explicitly modified by the user; preset sync will never overwrite these fields. */
  userEditedFields?: BenefitEditableField[];
  /** Last synced template values used to detect whether the template itself changed since last sync. */
  presetSyncedSnapshot?: BenefitPresetSyncSnapshot;
}

export interface BenefitRedemptionEntry {
  /** Face amount of this redemption/spend action (>= 0). */
  amount: number;
  /** Optional status; omitted defaults to `'posted'` for backward compatibility. */
  status?: BenefitRedemptionStatus;
  /** Spend date in `YYYY-MM-DD` format (defaults to local current date when recorded). */
  spentDate?: string;
  /** ISO 8601 timestamp when this entry was recorded or confirmed. */
  updatedAt?: string;
  /** Optional note for this specific action. */
  note?: string;
}

export interface BenefitRecord {
  benefitId: string;
  cycleKey: string;
  /** Total redeemed/spent amount within this cycle (supports partial redemption). */
  usedAmount: number;
  /**
   * Optional status for legacy/single-action records; omitted defaults to `'posted'`.
   * When `entries` is present, per-entry statuses take precedence.
   */
  status?: BenefitRedemptionStatus;
  /** Optional spend date (`YYYY-MM-DD`) for single-action pending records. */
  spentDate?: string;
  /**
   * Optional per-action redemption ledger supporting mixed `posted` and `pending` partial amounts
   * (e.g., $20 posted + $30 pending) and oldest pending spend date tracking.
   */
  entries?: BenefitRedemptionEntry[];
  /** Indicates the user intentionally skipped this benefit for the current cycle. */
  skipped: boolean;
  /** ISO 8601 timestamp of the latest update. */
  updatedAt: string;
  note?: string;
}

export interface Voucher {
  id: string;
  cardId?: string;
  title: string;
  type: VoucherType;
  value: number;
  /** Optional user-defined personal valuation (>= 0). `undefined` defaults to face `value`; `0` means valued at $0. */
  personalValue?: number;
  currency: string;
  /** Expiration date in `YYYY-MM-DD` format. */
  expirationDate: string;
  code?: string;
  note?: string;
  status: VoucherStatus;
}

export interface AppData {
  schemaVersion: number;
  /** ISO 8601 timestamp of the latest modification. */
  lastModified: string;
  cards: Card[];
  benefits: Benefit[];
  /** Indexed by `${benefitId}::${cycleKey}` using `makeBenefitRecordKey`. */
  benefitRecords: Record<string, BenefitRecord>;
  vouchers: Voucher[];
}

export function makeBenefitRecordKey(benefitId: string, cycleKey: string): BenefitRecordKey {
  return `${benefitId}::${cycleKey}`;
}
