import { parseDateInput, type DateInput } from '../engine/cycleEngine';
import type { BenefitPreset, CardPreset } from './cardPresets';

export interface QuarterlyCategoryEntry {
  /** Concise category summary rendered inside the benefit title for at-a-glance viewing. */
  shortLabel: string;
  /** Optional activation or stacking reminder specific to this quarter. */
  detail?: string;
}

export interface RotatingCategoryCalendar {
  /** Preset benefit ID this quarterly 5% calendar applies to. */
  presetBenefitId: string;
  /** Title prefix used when the current quarter's categories are known. */
  titlePrefix: string;
  /** Fallback title used when the current quarter has not been added yet. */
  fallbackTitle: string;
  /** Static footer note describing activation and spending cap rules. */
  baseNote: string;
  /** Announced 5% categories keyed by quarter identifier (`YYYY-Q1` .. `YYYY-Q4`). */
  quarters: Readonly<Record<string, QuarterlyCategoryEntry>>;
}

/**
 * Official 5% quarterly rotating cash-back calendars for supported cards.
 * Updated at the start of each quarter (and pre-populated once next-quarter
 * categories are officially announced).
 */
export const ROTATING_CATEGORY_CALENDARS: Readonly<Record<string, RotatingCategoryCalendar>> = {
  'cff-quarterly-5x': {
    presetBenefitId: 'cff-quarterly-5x',
    titlePrefix: '季度 5% 返现',
    fallbackTitle: '季度 5% 轮换类别返现上限',
    baseNote: '每季度需手动激活，前 $1,500 消费享 5% 返现（上限 $75/季）',
    quarters: {
      '2026-Q4': {
        shortLabel: '超市(不含Walmart/Target)、餐饮(Flex 7%)、红十字会',
        detail: '12/14 前激活可追溯全季',
      },
      '2027-Q1': {
        shortLabel: '超市(不含Walmart/Target)、热门流媒体',
        detail: '12/15 起开放激活',
      },
    },
  },
  'discover-it-quarterly-5x': {
    presetBenefitId: 'discover-it-quarterly-5x',
    titlePrefix: '季度 5% 返现',
    fallbackTitle: '季度 5% 轮换类别返现上限',
    baseNote: '每季度需在 Discover App 手动激活，前 $1,500 消费享 5% 返现（上限 $75/季）',
    quarters: {
      '2026-Q4': {
        shortLabel: '餐饮、娱乐、水电网账单(Utilities)',
      },
      '2027-Q1': {
        shortLabel: '超市(不含Walmart/Target)、家装建材、百货商店',
        detail: '已开放激活，不可追溯',
      },
    },
  },
} as const;

/**
 * Returns the deterministic quarter key (`YYYY-Q#`) for a given date.
 */
export function getQuarterKey(referenceDate: DateInput): string {
  const { year, month } = parseDateInput(referenceDate);
  const quarter = Math.floor((month - 1) / 3) + 1;
  return `${String(year).padStart(4, '0')}-Q${quarter}`;
}

/**
 * Returns the next calendar quarter key (`YYYY-Q#`) after `quarterKey`.
 */
export function getNextQuarterKey(quarterKey: string): string {
  const match = /^(\d{4})-Q([1-4])$/.exec(quarterKey);
  if (!match) {
    throw new Error(`Invalid quarter key "${quarterKey}". Expected format YYYY-Q#.`);
  }
  const year = Number(match[1]);
  const quarter = Number(match[2]);
  if (quarter === 4) {
    return `${String(year + 1).padStart(4, '0')}-Q1`;
  }
  return `${String(year).padStart(4, '0')}-Q${quarter + 1}`;
}

function formatQuarterDisplay(quarterKey: string): string {
  return quarterKey.replace('-', ' ');
}

/**
 * Resolves a single `BenefitPreset` against `ROTATING_CATEGORY_CALENDARS` for `referenceDate`.
 * Non-rotating benefits are returned unchanged.
 */
export function resolveRotatingBenefitPreset(
  benefit: BenefitPreset,
  referenceDate: DateInput,
  calendars: Readonly<Record<string, RotatingCategoryCalendar>> = ROTATING_CATEGORY_CALENDARS,
): BenefitPreset {
  const calendar = calendars[benefit.id];
  if (!calendar) {
    return benefit;
  }

  const currentKey = getQuarterKey(referenceDate);
  const nextKey = getNextQuarterKey(currentKey);
  const currentEntry = calendar.quarters[currentKey];
  const nextEntry = calendar.quarters[nextKey];

  const legacyTitles = new Set<string>(benefit.legacyTitles ?? []);
  legacyTitles.add(calendar.fallbackTitle);

  const noteParts: string[] = [];

  let title = calendar.fallbackTitle;
  if (currentEntry) {
    const qLabel = formatQuarterDisplay(currentKey);
    title = `${calendar.titlePrefix}（${qLabel}：${currentEntry.shortLabel}）`;
    if (currentEntry.detail) {
      noteParts.push(`${qLabel}：${currentEntry.detail}`);
    }
  }

  if (nextEntry) {
    const nextLabel = formatQuarterDisplay(nextKey);
    const nextDetail = nextEntry.detail ? `（${nextEntry.detail}）` : '';
    noteParts.push(`下季 ${nextLabel}：${nextEntry.shortLabel}${nextDetail}`);
  }

  noteParts.push(calendar.baseNote);

  return {
    ...benefit,
    title,
    notes: noteParts.join(' ｜ '),
    legacyTitles: Array.from(legacyTitles),
  };
}

/**
 * Resolves all built-in card presets for a specific `referenceDate`, injecting the
 * current (and announced upcoming) quarterly 5% rotating categories into matching benefits.
 */
export function resolveCardPresetsForDate(
  presets: readonly CardPreset[],
  referenceDate: DateInput,
  calendars: Readonly<Record<string, RotatingCategoryCalendar>> = ROTATING_CATEGORY_CALENDARS,
): CardPreset[] {
  return presets.map((preset) => {
    const hasRotating = preset.benefits.some((benefit) => Boolean(calendars[benefit.id]));
    if (!hasRotating) {
      return preset;
    }
    return {
      ...preset,
      benefits: preset.benefits.map((benefit) =>
        resolveRotatingBenefitPreset(benefit, referenceDate, calendars),
      ),
    };
  });
}
