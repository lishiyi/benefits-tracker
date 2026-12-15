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
}

export interface BenefitRecord {
  benefitId: string;
  cycleKey: string;
  /** Amount redeemed within this cycle (supports partial redemption). */
  usedAmount: number;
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
