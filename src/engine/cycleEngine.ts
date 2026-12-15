import type { Benefit, UrgencyLevel } from '../types/models';

const MS_PER_DAY = 86_400_000;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_DAY_RE = /^(\d{2})-(\d{2})$/;

export type DateInput = Date | string;

export interface CalendarDate {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
}

export interface BenefitCycleInfo {
  /** Deterministic cycle identifier (e.g., `2026-12`, `2026-Q4`, `2026-H2`, `2026`, `CM-2026-03-15`). */
  cycleKey: string;
  /** Inclusive cycle start date in `YYYY-MM-DD` format. */
  startDate: string;
  /** Inclusive cycle end date in `YYYY-MM-DD` format. */
  endDate: string;
  /** Whole calendar days remaining until `endDate` (`0` when `today === endDate`). */
  daysRemaining: number;
  /** Urgency grade derived from `daysRemaining`: `urgent` (<=7), `warning` (<=30), `normal` (>30). */
  urgency: UrgencyLevel;
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function getDaysInMonth(year: number, month: number): number {
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new RangeError(`Invalid month: ${month}. Expected an integer between 1 and 12.`);
  }
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatCalendarDate(date: CalendarDate): string {
  return `${String(date.year).padStart(4, '0')}-${pad2(date.month)}-${pad2(date.day)}`;
}

/**
 * Returns the current local calendar date in `YYYY-MM-DD` format.
 * Never truncates a UTC ISO timestamp.
 */
export function getLocalTodayIso(now: Date = new Date()): string {
  return formatCalendarDate(parseDateInput(now));
}

/**
 * Normalizes a business calendar date (`YYYY-MM-DD`) or ISO timestamp string into a local `YYYY-MM-DD` date.
 * - Pure `YYYY-MM-DD` strings are validated as calendar dates and returned verbatim (no timezone shift).
 * - Full timestamps (e.g. `2027-01-01T05:00:00.000Z`) are parsed via `new Date(...)` and formatted
 *   using local calendar components (`getFullYear` / `getMonth` / `getDate`) so negative timezones
 *   never shift late-evening activity into the next day or year.
 */
export function toLocalCalendarDateIso(value?: string): string | undefined {
  if (!value) {
    return undefined;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  if (ISO_DATE_RE.test(trimmed)) {
    try {
      return formatCalendarDate(parseDateInput(trimmed));
    } catch {
      return undefined;
    }
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return undefined;
  }
  return formatCalendarDate(parseDateInput(parsed));
}

/**
 * Parses either a `YYYY-MM-DD` string or a `Date` instance into a timezone-independent `CalendarDate`.
 * For `Date` objects, local calendar components (`getFullYear`, `getMonth`, `getDate`) are extracted.
 */
export function parseDateInput(input: DateInput): CalendarDate {
  if (typeof input === 'string') {
    const match = ISO_DATE_RE.exec(input.trim());
    if (!match) {
      throw new Error(`Invalid date string "${input}". Expected format YYYY-MM-DD.`);
    }
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month < 1 || month > 12) {
      throw new Error(`Invalid month in date string "${input}".`);
    }
    const maxDay = getDaysInMonth(year, month);
    if (day < 1 || day > maxDay) {
      throw new Error(`Invalid day in date string "${input}".`);
    }
    return { year, month, day };
  }

  if (Number.isNaN(input.getTime())) {
    throw new Error('Invalid Date instance passed to cycleEngine.');
  }

  return {
    year: input.getFullYear(),
    month: input.getMonth() + 1,
    day: input.getDate(),
  };
}

/** Parses and validates a card anniversary string in `MM-DD` format (allowing `02-29`). */
export function parseAnniversaryDate(anniversaryDate: string): { month: number; day: number } {
  const match = MONTH_DAY_RE.exec(anniversaryDate.trim());
  if (!match) {
    throw new Error(`Invalid anniversaryDate "${anniversaryDate}". Expected format MM-DD.`);
  }
  const month = Number(match[1]);
  const day = Number(match[2]);
  if (month < 1 || month > 12) {
    throw new Error(`Invalid month in anniversaryDate "${anniversaryDate}".`);
  }
  // Validate against a leap year so 02-29 is accepted while 02-30 / 04-31 are rejected.
  const maxDay = getDaysInMonth(2024, month);
  if (day < 1 || day > maxDay) {
    throw new Error(`Invalid day in anniversaryDate "${anniversaryDate}".`);
  }
  return { month, day };
}

function toUtcDayNumber(date: CalendarDate): number {
  return Math.floor(Date.UTC(date.year, date.month - 1, date.day) / MS_PER_DAY);
}

export function addCalendarDays(date: CalendarDate, deltaDays: number): CalendarDate {
  const shifted = new Date(Date.UTC(date.year, date.month - 1, date.day + deltaDays));
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

export function diffCalendarDays(from: CalendarDate, to: CalendarDate): number {
  return toUtcDayNumber(to) - toUtcDayNumber(from);
}

/** Classifies urgency based on remaining days: <=7 urgent, <=30 warning, >30 normal. */
export function getUrgencyLevel(daysRemaining: number): UrgencyLevel {
  if (daysRemaining <= 7) {
    return 'urgent';
  }
  if (daysRemaining <= 30) {
    return 'warning';
  }
  return 'normal';
}

/** Calculates whole calendar days remaining from `today` until `targetDate` (`YYYY-MM-DD`). */
export function calculateDaysRemaining(targetDate: string, today: DateInput = new Date()): number {
  const target = parseDateInput(targetDate);
  const current = parseDateInput(today);
  return diffCalendarDays(current, target);
}

/**
 * Resolves a `MM-DD` anniversary within a specific calendar year, clamping `02-29`
 * to `02-28` in non-leap years so consecutive cardmember years tile without gaps.
 */
export function resolveAnniversaryInYear(year: number, month: number, day: number): CalendarDate {
  return {
    year,
    month,
    day: Math.min(day, getDaysInMonth(year, month)),
  };
}

/**
 * Pure cycle calculation engine.
 * Given a `Benefit`, its card's `anniversaryDate` (`MM-DD`, required for `annual-cardmember`),
 * and an injectable reference date `today`, returns the active cycle metadata.
 */
export function calculateBenefitCycle(
  benefit: Pick<Benefit, 'frequency'>,
  anniversaryDate?: string,
  today: DateInput = new Date(),
): BenefitCycleInfo {
  const current = parseDateInput(today);
  let cycleKey: string;
  let start: CalendarDate;
  let end: CalendarDate;

  switch (benefit.frequency) {
    case 'monthly': {
      start = { year: current.year, month: current.month, day: 1 };
      end = {
        year: current.year,
        month: current.month,
        day: getDaysInMonth(current.year, current.month),
      };
      cycleKey = `${String(current.year).padStart(4, '0')}-${pad2(current.month)}`;
      break;
    }

    case 'quarterly': {
      const quarter = Math.floor((current.month - 1) / 3) + 1;
      const startMonth = (quarter - 1) * 3 + 1;
      const endMonth = startMonth + 2;
      start = { year: current.year, month: startMonth, day: 1 };
      end = {
        year: current.year,
        month: endMonth,
        day: getDaysInMonth(current.year, endMonth),
      };
      cycleKey = `${String(current.year).padStart(4, '0')}-Q${quarter}`;
      break;
    }

    case 'semi-annual': {
      const half = current.month <= 6 ? 1 : 2;
      const startMonth = half === 1 ? 1 : 7;
      const endMonth = half === 1 ? 6 : 12;
      start = { year: current.year, month: startMonth, day: 1 };
      end = {
        year: current.year,
        month: endMonth,
        day: getDaysInMonth(current.year, endMonth),
      };
      cycleKey = `${String(current.year).padStart(4, '0')}-H${half}`;
      break;
    }

    case 'annual-calendar': {
      start = { year: current.year, month: 1, day: 1 };
      end = { year: current.year, month: 12, day: 31 };
      cycleKey = String(current.year).padStart(4, '0');
      break;
    }

    case 'annual-cardmember': {
      if (!anniversaryDate) {
        throw new Error('anniversaryDate (MM-DD) is required for annual-cardmember benefits.');
      }
      const { month, day } = parseAnniversaryDate(anniversaryDate);
      const anniversaryThisYear = resolveAnniversaryInYear(current.year, month, day);

      if (diffCalendarDays(anniversaryThisYear, current) >= 0) {
        start = anniversaryThisYear;
        const nextAnniversary = resolveAnniversaryInYear(current.year + 1, month, day);
        end = addCalendarDays(nextAnniversary, -1);
      } else {
        start = resolveAnniversaryInYear(current.year - 1, month, day);
        end = addCalendarDays(anniversaryThisYear, -1);
      }

      cycleKey = `CM-${formatCalendarDate(start)}`;
      break;
    }
  }

  const daysRemaining = diffCalendarDays(current, end);

  return {
    cycleKey,
    startDate: formatCalendarDate(start),
    endDate: formatCalendarDate(end),
    daysRemaining,
    urgency: getUrgencyLevel(daysRemaining),
  };
}
