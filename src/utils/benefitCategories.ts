import {
  BedDouble,
  Car,
  Clapperboard,
  Compass,
  HeartPulse,
  Plane,
  ShoppingBag,
  Tag,
  Utensils,
  type LucideIcon,
} from 'lucide-react';
import type { VoucherType } from '../types/models';

export type BenefitCategoryKey =
  | '餐饮'
  | '酒店'
  | '机票'
  | '出行'
  | '旅行'
  | '购物'
  | '娱乐'
  | '生活'
  | '其他';

export interface BenefitCategoryMeta {
  key: BenefitCategoryKey;
  label: string;
  icon: LucideIcon;
  /** Soft background & foreground classes for compact square/rounded icon containers. */
  iconContainerClass: string;
  /** Soft pill/badge classes for inline category labels. */
  badgeClass: string;
}

/**
 * Canonical ordered list of benefit & voucher categories across CardPerk.
 */
export const BENEFIT_CATEGORIES: readonly BenefitCategoryMeta[] = [
  {
    key: '餐饮',
    label: '餐饮',
    icon: Utensils,
    iconContainerClass:
      'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-300',
    badgeClass:
      'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
  },
  {
    key: '酒店',
    label: '酒店',
    icon: BedDouble,
    iconContainerClass:
      'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300',
    badgeClass:
      'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300',
  },
  {
    key: '机票',
    label: '机票',
    icon: Plane,
    iconContainerClass:
      'bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-300',
    badgeClass:
      'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300',
  },
  {
    key: '出行',
    label: '出行',
    icon: Car,
    iconContainerClass:
      'bg-teal-50 text-teal-600 dark:bg-teal-950/60 dark:text-teal-300',
    badgeClass:
      'bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300',
  },
  {
    key: '旅行',
    label: '旅行',
    icon: Compass,
    iconContainerClass:
      'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-300',
    badgeClass:
      'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300',
  },
  {
    key: '购物',
    label: '购物',
    icon: ShoppingBag,
    iconContainerClass:
      'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-300',
    badgeClass:
      'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
  },
  {
    key: '娱乐',
    label: '娱乐',
    icon: Clapperboard,
    iconContainerClass:
      'bg-purple-50 text-purple-600 dark:bg-purple-950/60 dark:text-purple-300',
    badgeClass:
      'bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300',
  },
  {
    key: '生活',
    label: '生活',
    icon: HeartPulse,
    iconContainerClass:
      'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300',
    badgeClass:
      'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
  },
  {
    key: '其他',
    label: '其他',
    icon: Tag,
    iconContainerClass:
      'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400',
    badgeClass:
      'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  },
] as const;

export const BENEFIT_CATEGORY_MAP: Readonly<Record<BenefitCategoryKey, BenefitCategoryMeta>> =
  Object.fromEntries(
    BENEFIT_CATEGORIES.map((meta) => [meta.key, meta]),
  ) as Record<BenefitCategoryKey, BenefitCategoryMeta>;

const CATEGORY_KEY_SET: ReadonlySet<string> = new Set(
  BENEFIT_CATEGORIES.map((meta) => meta.key),
);

const CATEGORY_ALIASES: Readonly<Record<string, BenefitCategoryKey>> = {
  // Dining
  dining: '餐饮',
  food: '餐饮',
  restaurant: '餐饮',
  restaurants: '餐饮',
  // Hotel
  hotel: '酒店',
  hotels: '酒店',
  lodging: '酒店',
  resort: '酒店',
  // Flight / Airline
  flight: '机票',
  flights: '机票',
  airline: '机票',
  airlines: '机票',
  airfare: '机票',
  aviation: '机票',
  // Rideshare / Transit
  rideshare: '出行',
  transit: '出行',
  transport: '出行',
  transportation: '出行',
  car: '出行',
  'car-rental': '出行',
  // Travel
  travel: '旅行',
  // Shopping
  shopping: '购物',
  retail: '购物',
  grocery: '购物',
  groceries: '购物',
  // Entertainment
  entertainment: '娱乐',
  streaming: '娱乐',
  media: '娱乐',
  tickets: '娱乐',
  // Lifestyle / Wellness
  lifestyle: '生活',
  wellness: '生活',
  fitness: '生活',
  health: '生活',
  // Other
  other: '其他',
};

export function isBenefitCategoryKey(value: string): value is BenefitCategoryKey {
  return CATEGORY_KEY_SET.has(value);
}

/**
 * Normalizes any raw/legacy/English category label into a canonical `BenefitCategoryKey`.
 * Falls back to `'其他'` when unrecognized or empty.
 */
export function normalizeBenefitCategory(raw?: string): BenefitCategoryKey {
  if (!raw) {
    return '其他';
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return '其他';
  }
  if (isBenefitCategoryKey(trimmed)) {
    return trimmed;
  }
  const lower = trimmed.toLowerCase();
  const mapped = CATEGORY_ALIASES[lower];
  if (mapped) {
    return mapped;
  }
  return '其他';
}

/**
 * Returns the canonical icon & styling metadata for any raw category string.
 */
export function getBenefitCategoryMeta(raw?: string): BenefitCategoryMeta {
  const key = normalizeBenefitCategory(raw);
  return BENEFIT_CATEGORY_MAP[key];
}

/**
 * Maps a `VoucherType` onto the shared `BenefitCategoryKey` taxonomy
 * so benefits and vouchers can be filtered and grouped together on the Radar.
 */
export function getVoucherCategoryKey(type: VoucherType): BenefitCategoryKey {
  switch (type) {
    case 'fnc':
      return '酒店';
    case 'airline-credit':
      return '机票';
    case 'gift-card':
    case 'coupon':
      return '购物';
    case 'other':
    default:
      return '其他';
  }
}
