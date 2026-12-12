import { describe, expect, it } from 'vitest';
import type { Benefit, BenefitFrequency } from '../types/models';
import {
  calculateBenefitCycle,
  calculateDaysRemaining,
  getDaysInMonth,
  getUrgencyLevel,
  isLeapYear,
} from './cycleEngine';

function makeBenefit(frequency: BenefitFrequency): Benefit {
  return {
    id: `benefit-${frequency}`,
    cardId: 'card-demo',
    title: `Demo ${frequency} Benefit`,
    category: 'travel',
    amount: 100,
    currency: 'USD',
    frequency,
  };
}

describe('cycleEngine', () => {
  describe('calendar helpers', () => {
    it('identifies leap years accurately including century rules', () => {
      expect(isLeapYear(2024)).toBe(true);
      expect(isLeapYear(2025)).toBe(false);
      expect(isLeapYear(2026)).toBe(false);
      expect(isLeapYear(2000)).toBe(true);
      expect(isLeapYear(1900)).toBe(false);
    });

    it('computes month lengths for 28, 29, 30, and 31 day months', () => {
      expect(getDaysInMonth(2024, 2)).toBe(29);
      expect(getDaysInMonth(2025, 2)).toBe(28);
      expect(getDaysInMonth(2026, 4)).toBe(30);
      expect(getDaysInMonth(2026, 12)).toBe(31);
    });

    it('grades urgency thresholds cleanly at boundaries (7 and 30 days)', () => {
      expect(getUrgencyLevel(0)).toBe('urgent');
      expect(getUrgencyLevel(7)).toBe('urgent');
      expect(getUrgencyLevel(8)).toBe('warning');
      expect(getUrgencyLevel(30)).toBe('warning');
      expect(getUrgencyLevel(31)).toBe('normal');
    });
  });

  describe('monthly frequency', () => {
    const benefit = makeBenefit('monthly');

    it('calculates regular month and urgency correctly', () => {
      expect(calculateBenefitCycle(benefit, undefined, '2026-12-12')).toEqual({
        cycleKey: '2026-12',
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        daysRemaining: 19,
        urgency: 'warning',
      });
    });

    it('handles February in leap year (29 days) and non-leap year (28 days)', () => {
      expect(calculateBenefitCycle(benefit, undefined, '2024-02-28')).toEqual({
        cycleKey: '2024-02',
        startDate: '2024-02-01',
        endDate: '2024-02-29',
        daysRemaining: 1,
        urgency: 'urgent',
      });

      expect(calculateBenefitCycle(benefit, undefined, '2024-02-29')).toEqual({
        cycleKey: '2024-02',
        startDate: '2024-02-01',
        endDate: '2024-02-29',
        daysRemaining: 0,
        urgency: 'urgent',
      });

      expect(calculateBenefitCycle(benefit, undefined, '2025-02-28')).toEqual({
        cycleKey: '2025-02',
        startDate: '2025-02-01',
        endDate: '2025-02-28',
        daysRemaining: 0,
        urgency: 'urgent',
      });
    });

    it('handles 30-day month end and year-end rollover cleanly', () => {
      expect(calculateBenefitCycle(benefit, undefined, '2026-04-01')).toEqual({
        cycleKey: '2026-04',
        startDate: '2026-04-01',
        endDate: '2026-04-30',
        daysRemaining: 29,
        urgency: 'warning',
      });

      expect(calculateBenefitCycle(benefit, undefined, '2026-12-31')).toEqual({
        cycleKey: '2026-12',
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        daysRemaining: 0,
        urgency: 'urgent',
      });

      expect(calculateBenefitCycle(benefit, undefined, '2027-01-01')).toEqual({
        cycleKey: '2027-01',
        startDate: '2027-01-01',
        endDate: '2027-01-31',
        daysRemaining: 30,
        urgency: 'warning',
      });
    });
  });

  describe('quarterly frequency', () => {
    const benefit = makeBenefit('quarterly');

    it('calculates all four quarters accurately', () => {
      expect(calculateBenefitCycle(benefit, undefined, '2026-01-15')).toEqual({
        cycleKey: '2026-Q1',
        startDate: '2026-01-01',
        endDate: '2026-03-31',
        daysRemaining: 75,
        urgency: 'normal',
      });

      expect(calculateBenefitCycle(benefit, undefined, '2026-06-23')).toEqual({
        cycleKey: '2026-Q2',
        startDate: '2026-04-01',
        endDate: '2026-06-30',
        daysRemaining: 7,
        urgency: 'urgent',
      });

      expect(calculateBenefitCycle(benefit, undefined, '2026-09-01')).toEqual({
        cycleKey: '2026-Q3',
        startDate: '2026-07-01',
        endDate: '2026-09-30',
        daysRemaining: 29,
        urgency: 'warning',
      });

      expect(calculateBenefitCycle(benefit, undefined, '2026-12-12')).toEqual({
        cycleKey: '2026-Q4',
        startDate: '2026-10-01',
        endDate: '2026-12-31',
        daysRemaining: 19,
        urgency: 'warning',
      });
    });

    it('accounts for leap day inside Q1', () => {
      expect(calculateBenefitCycle(benefit, undefined, '2024-01-01').daysRemaining).toBe(90);
      expect(calculateBenefitCycle(benefit, undefined, '2025-01-01').daysRemaining).toBe(89);
    });
  });

  describe('semi-annual frequency', () => {
    const benefit = makeBenefit('semi-annual');

    it('calculates H1 and H2 boundaries cleanly', () => {
      expect(calculateBenefitCycle(benefit, undefined, '2026-06-30')).toEqual({
        cycleKey: '2026-H1',
        startDate: '2026-01-01',
        endDate: '2026-06-30',
        daysRemaining: 0,
        urgency: 'urgent',
      });

      expect(calculateBenefitCycle(benefit, undefined, '2026-07-01')).toEqual({
        cycleKey: '2026-H2',
        startDate: '2026-07-01',
        endDate: '2026-12-31',
        daysRemaining: 183,
        urgency: 'normal',
      });
    });
  });

  describe('annual-calendar frequency', () => {
    const benefit = makeBenefit('annual-calendar');

    it('calculates calendar year including leap year and Dec 31 boundary', () => {
      expect(calculateBenefitCycle(benefit, undefined, '2024-01-01')).toEqual({
        cycleKey: '2024',
        startDate: '2024-01-01',
        endDate: '2024-12-31',
        daysRemaining: 365,
        urgency: 'normal',
      });

      expect(calculateBenefitCycle(benefit, undefined, '2026-12-31')).toEqual({
        cycleKey: '2026',
        startDate: '2026-01-01',
        endDate: '2026-12-31',
        daysRemaining: 0,
        urgency: 'urgent',
      });

      expect(calculateBenefitCycle(benefit, undefined, '2027-01-01')).toEqual({
        cycleKey: '2027',
        startDate: '2027-01-01',
        endDate: '2027-12-31',
        daysRemaining: 364,
        urgency: 'normal',
      });
    });
  });

  describe('annual-cardmember frequency', () => {
    const benefit = makeBenefit('annual-cardmember');

    it('rolls over cleanly one day before, on, and one day after anniversaryDate', () => {
      // One day before anniversary: last day of previous cardmember year
      expect(calculateBenefitCycle(benefit, '03-15', '2026-03-14')).toEqual({
        cycleKey: 'CM-2025-03-15',
        startDate: '2025-03-15',
        endDate: '2026-03-14',
        daysRemaining: 0,
        urgency: 'urgent',
      });

      // Exact anniversary day: first day of new cardmember year
      expect(calculateBenefitCycle(benefit, '03-15', '2026-03-15')).toEqual({
        cycleKey: 'CM-2026-03-15',
        startDate: '2026-03-15',
        endDate: '2027-03-14',
        daysRemaining: 364,
        urgency: 'normal',
      });

      // One day after anniversary
      expect(calculateBenefitCycle(benefit, '03-15', '2026-03-16')).toEqual({
        cycleKey: 'CM-2026-03-15',
        startDate: '2026-03-15',
        endDate: '2027-03-14',
        daysRemaining: 363,
        urgency: 'normal',
      });
    });

    it('handles cross-year rolling dates before and after New Year', () => {
      expect(calculateBenefitCycle(benefit, '09-20', '2026-12-31')).toEqual({
        cycleKey: 'CM-2026-09-20',
        startDate: '2026-09-20',
        endDate: '2027-09-19',
        daysRemaining: 262,
        urgency: 'normal',
      });

      expect(calculateBenefitCycle(benefit, '09-20', '2027-01-01')).toEqual({
        cycleKey: 'CM-2026-09-20',
        startDate: '2026-09-20',
        endDate: '2027-09-19',
        daysRemaining: 261,
        urgency: 'normal',
      });
    });

    it('handles edge anniversaries on 01-01 and 12-31', () => {
      expect(calculateBenefitCycle(benefit, '01-01', '2026-12-31')).toEqual({
        cycleKey: 'CM-2026-01-01',
        startDate: '2026-01-01',
        endDate: '2026-12-31',
        daysRemaining: 0,
        urgency: 'urgent',
      });

      expect(calculateBenefitCycle(benefit, '01-01', '2027-01-01')).toEqual({
        cycleKey: 'CM-2027-01-01',
        startDate: '2027-01-01',
        endDate: '2027-12-31',
        daysRemaining: 364,
        urgency: 'normal',
      });

      expect(calculateBenefitCycle(benefit, '12-31', '2026-12-30')).toEqual({
        cycleKey: 'CM-2025-12-31',
        startDate: '2025-12-31',
        endDate: '2026-12-30',
        daysRemaining: 0,
        urgency: 'urgent',
      });

      expect(calculateBenefitCycle(benefit, '12-31', '2026-12-31')).toEqual({
        cycleKey: 'CM-2026-12-31',
        startDate: '2026-12-31',
        endDate: '2027-12-30',
        daysRemaining: 364,
        urgency: 'normal',
      });
    });

    it('handles leap-day anniversary (02-29) seamlessly across leap and non-leap years', () => {
      // Day before 2024-02-29 ends the 2023-02-28 cycle
      expect(calculateBenefitCycle(benefit, '02-29', '2024-02-28')).toEqual({
        cycleKey: 'CM-2023-02-28',
        startDate: '2023-02-28',
        endDate: '2024-02-28',
        daysRemaining: 0,
        urgency: 'urgent',
      });

      // On leap day 2024-02-29 starts CM-2024-02-29, ending 2025-02-27 (day before clamped 2025-02-28)
      expect(calculateBenefitCycle(benefit, '02-29', '2024-02-29')).toEqual({
        cycleKey: 'CM-2024-02-29',
        startDate: '2024-02-29',
        endDate: '2025-02-27',
        daysRemaining: 364,
        urgency: 'normal',
      });

      // Day before clamped anniversary in non-leap year 2025
      expect(calculateBenefitCycle(benefit, '02-29', '2025-02-27')).toEqual({
        cycleKey: 'CM-2024-02-29',
        startDate: '2024-02-29',
        endDate: '2025-02-27',
        daysRemaining: 0,
        urgency: 'urgent',
      });

      // Clamped anniversary day in non-leap year 2025
      expect(calculateBenefitCycle(benefit, '02-29', '2025-02-28')).toEqual({
        cycleKey: 'CM-2025-02-28',
        startDate: '2025-02-28',
        endDate: '2026-02-27',
        daysRemaining: 364,
        urgency: 'normal',
      });

      // Returning to leap year 2028
      expect(calculateBenefitCycle(benefit, '02-29', '2028-02-28')).toEqual({
        cycleKey: 'CM-2027-02-28',
        startDate: '2027-02-28',
        endDate: '2028-02-28',
        daysRemaining: 0,
        urgency: 'urgent',
      });
    });

    it('handles March 1 anniversary ending on Feb 29 in leap years and Feb 28 in non-leap years', () => {
      expect(calculateBenefitCycle(benefit, '03-01', '2024-02-29')).toEqual({
        cycleKey: 'CM-2023-03-01',
        startDate: '2023-03-01',
        endDate: '2024-02-29',
        daysRemaining: 0,
        urgency: 'urgent',
      });

      expect(calculateBenefitCycle(benefit, '03-01', '2025-02-28')).toEqual({
        cycleKey: 'CM-2024-03-01',
        startDate: '2024-03-01',
        endDate: '2025-02-28',
        daysRemaining: 0,
        urgency: 'urgent',
      });
    });

    it('throws clear errors when anniversaryDate is missing or malformed', () => {
      expect(() => calculateBenefitCycle(benefit, undefined, '2026-05-01')).toThrow(
        /anniversaryDate/,
      );
      expect(() => calculateBenefitCycle(benefit, '02-30', '2026-05-01')).toThrow(/Invalid day/);
      expect(() => calculateBenefitCycle(benefit, '13-01', '2026-05-01')).toThrow(/Invalid month/);
    });
  });

  describe('Date object injection and helper checks', () => {
    it('accepts Date instances directly for reference date injection', () => {
      const injectedDate = new Date(2026, 11, 25); // 2026-12-25 local calendar date
      const result = calculateBenefitCycle(makeBenefit('monthly'), undefined, injectedDate);

      expect(result).toEqual({
        cycleKey: '2026-12',
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        daysRemaining: 6,
        urgency: 'urgent',
      });
    });

    it('computes days remaining accurately for standalone target dates (e.g. vouchers)', () => {
      expect(calculateDaysRemaining('2026-12-19', '2026-12-12')).toBe(7);
      expect(calculateDaysRemaining('2026-12-12', '2026-12-12')).toBe(0);
      expect(calculateDaysRemaining('2026-12-10', '2026-12-12')).toBe(-2);
    });
  });
});
