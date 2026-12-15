import { describe, expect, it } from 'vitest';
import type { Benefit, Card, Voucher } from '../types/models';
import {
  buildIcsFilename,
  escapeIcsText,
  foldIcsLine,
  generateIcsContent,
  previewIcsEvents,
  type IcsExportState,
} from './icsExporter';

function makeCard(overrides: Partial<Card> = {}): Card {
  return {
    id: 'card-sample-1',
    name: 'Sample Travel Card',
    issuer: 'Sample Bank',
    nickname: '0000',
    annualFee: 250,
    anniversaryDate: '06-15',
    color: '#0f172a',
    archived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeBenefit(overrides: Partial<Benefit> = {}): Benefit {
  return {
    id: 'benefit-sample-1',
    cardId: 'card-sample-1',
    title: 'Sample Dining Credit',
    category: 'dining',
    amount: 15,
    currency: 'USD',
    frequency: 'monthly',
    ...overrides,
  };
}

function makeVoucher(overrides: Partial<Voucher> = {}): Voucher {
  return {
    id: 'voucher-sample-1',
    cardId: 'card-sample-1',
    title: 'Sample Hotel Free Night',
    type: 'fnc',
    value: 300,
    currency: 'USD',
    expirationDate: '2026-07-20',
    code: 'DEMO-CODE-123',
    note: 'Book via portal; valid for standard room, tier A\\B\nCheck blackout dates',
    status: 'active',
    ...overrides,
  };
}

function unfoldIcs(ics: string): string[] {
  return ics.replace(/\r\n /g, '').split('\r\n').filter(Boolean);
}

describe('icsExporter', () => {
  describe('RFC 5545 formatting, escaping, and 75-octet folding', () => {
    it('escapes backslash, semicolon, comma, and newlines per RFC 5545', () => {
      const raw = 'Line 1, with; semi\\slash\r\nLine 2\nLine 3';
      expect(escapeIcsText(raw)).toBe('Line 1\\, with\\; semi\\\\slash\\nLine 2\\nLine 3');
    });

    it('folds long UTF-8 Chinese lines within 75 octets without splitting characters', () => {
      const longLine = `DESCRIPTION:${'这是一段很长的中文福利描述用于测试七十五字节行折叠规则，确保苹果日历和谷歌日历导入不报错。'.repeat(3)}`;
      const folded = foldIcsLine(longLine);
      const physicalLines = folded.split('\r\n');

      expect(physicalLines.length).toBeGreaterThan(2);
      const encoder = new TextEncoder();
      for (let i = 0; i < physicalLines.length; i += 1) {
        const line = physicalLines[i]!;
        expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
        if (i > 0) {
          expect(line.startsWith(' ')).toBe(true);
        }
      }
      // Unfolding must restore the exact original line intact.
      expect(folded.replace(/\r\n /g, '')).toBe(longLine);
    });

    it('generates valid VCALENDAR structure with strict CRLF, all-day DTEND = DTSTART + 1, and VALARM', () => {
      const state: IcsExportState = {
        cards: [makeCard({ id: 'c1', anniversaryDate: '12-31' })],
        benefits: [],
        vouchers: [makeVoucher({ id: 'v1', cardId: 'c1', expirationDate: '2026-07-20' })],
      };

      const ics = generateIcsContent(
        state,
        {
          includeVouchers: true,
          includeAnnualFees: true,
          includeMonthlyWrapUp: false,
          includeQuarterly: false,
        },
        '2026-06-01',
      );

      // Strict CRLF: removing all \r\n should leave zero bare \r or \n.
      expect(ics.endsWith('\r\n')).toBe(true);
      expect(ics.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);

      // Every physical line must respect the 75-octet limit.
      const encoder = new TextEncoder();
      for (const physicalLine of ics.split('\r\n')) {
        expect(encoder.encode(physicalLine).length).toBeLessThanOrEqual(75);
      }

      const lines = unfoldIcs(ics);
      expect(lines[0]).toBe('BEGIN:VCALENDAR');
      expect(lines).toContain('VERSION:2.0');
      expect(lines).toContain('PRODID:-//CardPerk//Benefits Radar//ZH');
      expect(lines).toContain('CALSCALE:GREGORIAN');
      expect(lines).toContain('X-WR-CALNAME:CardPerk 福利与年费提醒');
      expect(lines[lines.length - 1]).toBe('END:VCALENDAR');

      // Year-end rollover check: anniversary on 2026-12-31 -> DTEND must be 2027-01-01.
      expect(lines).toContain('DTSTART;VALUE=DATE:20261231');
      expect(lines).toContain('DTEND;VALUE=DATE:20270101');

      // Voucher escaped special chars in DESCRIPTION.
      const descLine = lines.find((l) => l.startsWith('DESCRIPTION:') && l.includes('DEMO-CODE-123'));
      expect(descLine).toBeDefined();
      expect(descLine).toContain('Book via portal\\; valid for standard room\\, tier A\\\\B\\nCheck blackout dates');

      // VALARM attached with 09:00 trigger.
      expect(lines).toContain('BEGIN:VALARM');
      expect(lines).toContain('ACTION:DISPLAY');
      expect(lines).toContain('TRIGGER:PT9H');
      expect(lines).toContain('END:VALARM');
    });

    it('builds dated .ics filename', () => {
      expect(buildIcsFilename('2026-12-14')).toBe('cardperk-reminders-2026-12-14.ics');
    });
  });

  describe('Deterministic UID idempotency', () => {
    it('produces identical UIDs across repeated exports and across different reference dates', () => {
      const state: IcsExportState = {
        cards: [makeCard({ id: 'card-alpha', anniversaryDate: '09-10' })],
        benefits: [makeBenefit({ id: 'ben-m1', cardId: 'card-alpha', frequency: 'monthly' })],
        vouchers: [makeVoucher({ id: 'v-alpha', cardId: 'card-alpha', expirationDate: '2026-08-30' })],
      };

      const run1 = previewIcsEvents(state, {}, '2026-06-01');
      const run2 = previewIcsEvents(state, {}, '2026-06-01');
      expect(run1.events.map((e) => e.uid)).toEqual(run2.events.map((e) => e.uid));

      // Export again 10 days later: shared future events must keep the exact same UID.
      const laterRun = previewIcsEvents(state, {}, '2026-06-11');
      const run1VoucherUids = run1.events.filter((e) => e.category === 'voucher').map((e) => e.uid);
      const laterVoucherUids = laterRun.events
        .filter((e) => e.category === 'voucher')
        .map((e) => e.uid);
      expect(laterVoucherUids).toEqual(run1VoucherUids);
      expect(run1VoucherUids).toEqual([
        'cardperk-voucher-14d-v-alpha-20260816@cardperk.app',
        'cardperk-voucher-3d-v-alpha-20260827@cardperk.app',
      ]);
    });
  });

  describe('Category generation and filtering', () => {
    it('handles empty state cleanly with 0 events and valid empty VCALENDAR', () => {
      const emptyState: IcsExportState = { cards: [], benefits: [], vouchers: [] };
      const preview = previewIcsEvents(emptyState, {}, '2026-06-01');
      expect(preview.totalCount).toBe(0);
      expect(preview.counts).toEqual({
        vouchers: 0,
        annualFees: 0,
        monthlyWrapUp: 0,
        quarterly: 0,
      });

      const ics = generateIcsContent(emptyState, {}, '2026-06-01');
      expect(ics).toContain('BEGIN:VCALENDAR\r\n');
      expect(ics).toContain('END:VCALENDAR\r\n');
      expect(ics).not.toContain('BEGIN:VEVENT');
    });

    it('generates voucher reminders only for future nodes and filters used/expired/$0 vouchers', () => {
      const state: IcsExportState = {
        cards: [makeCard({ id: 'c1' })],
        benefits: [],
        vouchers: [
          // >14 days remaining -> 2 reminders (2026-06-16 & 2026-06-27)
          makeVoucher({ id: 'v-far', expirationDate: '2026-06-30' }),
          // 10 days remaining -> only 1 reminder (2026-06-08)
          makeVoucher({ id: 'v-near', expirationDate: '2026-06-11' }),
          // Already used -> 0
          makeVoucher({ id: 'v-used', expirationDate: '2026-07-01', status: 'used' }),
          // Already expired -> 0
          makeVoucher({ id: 'v-past', expirationDate: '2026-05-31', status: 'active' }),
          // $0 personalValue -> filtered when ignoreZeroPersonalValue=true
          makeVoucher({ id: 'v-zero', expirationDate: '2026-07-15', personalValue: 0 }),
        ],
      };

      const filtered = previewIcsEvents(
        state,
        {
          includeVouchers: true,
          includeAnnualFees: false,
          includeMonthlyWrapUp: false,
          includeQuarterly: false,
          ignoreZeroPersonalValue: true,
        },
        '2026-06-01',
      );
      expect(filtered.counts.vouchers).toBe(3);
      expect(filtered.events.map((e) => e.startDate)).toEqual([
        '2026-06-08',
        '2026-06-16',
        '2026-06-27',
      ]);

      const unfiltered = previewIcsEvents(
        state,
        {
          includeVouchers: true,
          includeAnnualFees: false,
          includeMonthlyWrapUp: false,
          includeQuarterly: false,
          ignoreZeroPersonalValue: false,
        },
        '2026-06-01',
      );
      expect(unfiltered.counts.vouchers).toBe(5);
    });

    it('generates 3 annual fee reminders per active fee-bearing card and skips archived/$0 cards', () => {
      const state: IcsExportState = {
        cards: [
          makeCard({ id: 'c-fee', annualFee: 395, anniversaryDate: '08-20' }),
          makeCard({ id: 'c-free', annualFee: 0, anniversaryDate: '08-20' }),
          makeCard({ id: 'c-arch', annualFee: 550, anniversaryDate: '08-20', archived: true }),
        ],
        benefits: [],
        vouchers: [],
      };

      const preview = previewIcsEvents(
        state,
        {
          includeVouchers: false,
          includeAnnualFees: true,
          includeMonthlyWrapUp: false,
          includeQuarterly: false,
        },
        '2026-06-01',
      );

      expect(preview.counts.annualFees).toBe(3);
      expect(preview.events.map((e) => e.startDate)).toEqual([
        '2026-07-21', // -30 days
        '2026-08-20', // anniversary
        '2026-09-17', // +28 days refund window
      ]);
    });

    it('generates monthly wrap-up reminders on the 25th, skips archived cards and $0 benefits, and supports 6/12-month horizon', () => {
      const state: IcsExportState = {
        cards: [
          makeCard({ id: 'c-active', name: 'Active Card', archived: false }),
          makeCard({ id: 'c-archived', name: 'Archived Card', archived: true }),
        ],
        benefits: [
          makeBenefit({ id: 'b-m1', cardId: 'c-active', title: 'Rideshare Credit', amount: 15 }),
          makeBenefit({
            id: 'b-m-zero',
            cardId: 'c-active',
            title: 'Unused Perk',
            amount: 20,
            personalValue: 0,
          }),
          makeBenefit({ id: 'b-m-arch', cardId: 'c-archived', title: 'Old Credit', amount: 10 }),
        ],
        vouchers: [],
      };

      // On 2026-06-26 (past the 25th), starts from 2026-07-25.
      const preview6 = previewIcsEvents(
        state,
        {
          includeVouchers: false,
          includeAnnualFees: false,
          includeMonthlyWrapUp: true,
          includeQuarterly: false,
          ignoreZeroPersonalValue: true,
          monthlyHorizonMonths: 6,
        },
        '2026-06-26',
      );

      expect(preview6.counts.monthlyWrapUp).toBe(6);
      expect(preview6.events[0]!.startDate).toBe('2026-07-25');
      expect(preview6.events[5]!.startDate).toBe('2026-12-25');
      expect(preview6.events[0]!.description).toContain('Rideshare Credit');
      expect(preview6.events[0]!.description).not.toContain('Unused Perk');
      expect(preview6.events[0]!.description).not.toContain('Old Credit');

      // When only archived/$0 monthly benefits exist, generates 0 monthly events.
      const onlyFiltered: IcsExportState = {
        cards: state.cards,
        benefits: [state.benefits[1]!, state.benefits[2]!],
        vouchers: [],
      };
      const emptyMonthly = previewIcsEvents(
        onlyFiltered,
        {
          includeVouchers: false,
          includeAnnualFees: false,
          includeMonthlyWrapUp: true,
          includeQuarterly: false,
          ignoreZeroPersonalValue: true,
        },
        '2026-06-01',
      );
      expect(emptyMonthly.counts.monthlyWrapUp).toBe(0);
    });

    it('generates quarterly wrap-up (3/21, 6/20, 9/20, 12/21) and 5% rotating activation reminders', () => {
      const state: IcsExportState = {
        cards: [makeCard({ id: 'c-rot', name: 'Sample Rotating Card', annualFee: 0 })],
        benefits: [
          makeBenefit({
            id: 'b-q1',
            cardId: 'c-rot',
            title: '季度 5% 返现',
            amount: 75,
            frequency: 'quarterly',
            presetBenefitId: 'cff-quarterly-5x',
          }),
        ],
        vouchers: [],
      };

      const preview = previewIcsEvents(
        state,
        {
          includeVouchers: false,
          includeAnnualFees: false,
          includeMonthlyWrapUp: false,
          includeQuarterly: true,
        },
        '2026-02-01',
      );

      // 4 quarterly wrap-up events + 4 quarterly 5% rotating activation events = 8
      expect(preview.counts.quarterly).toBe(8);

      const wrapUpDates = preview.events
        .filter((e) => e.uid.includes('quarterly-wrapup'))
        .map((e) => e.startDate);
      expect(wrapUpDates).toEqual(['2026-03-21', '2026-06-20', '2026-09-20', '2026-12-21']);

      const rotateDates = preview.events
        .filter((e) => e.uid.includes('quarterly-rotate'))
        .map((e) => e.startDate);
      expect(rotateDates).toEqual(['2026-04-01', '2026-07-01', '2026-10-01', '2027-01-01']);

      // Verify announced rotating category is embedded for 2027-Q1.
      const q1Rotate = preview.events.find((e) => e.startDate === '2027-01-01');
      expect(q1Rotate?.description).toContain('热门流媒体');
    });
  });

  describe('Leap-year 02-29 anniversary handling', () => {
    it('clamps 02-29 to 02-28 in non-leap years and preserves 02-29 in leap years', () => {
      const state: IcsExportState = {
        cards: [makeCard({ id: 'c-leap', annualFee: 95, anniversaryDate: '02-29' })],
        benefits: [],
        vouchers: [],
      };

      // Non-leap year 2026: anniversary resolves to 2026-02-28.
      const nonLeap = previewIcsEvents(
        state,
        {
          includeVouchers: false,
          includeAnnualFees: true,
          includeMonthlyWrapUp: false,
          includeQuarterly: false,
        },
        '2026-01-01',
      );
      expect(nonLeap.events.map((e) => e.startDate)).toEqual([
        '2026-01-29', // 2026-02-28 - 30d
        '2026-02-28', // clamped anniversary
        '2026-03-28', // 2026-02-28 + 28d
      ]);

      // Leap year 2028: anniversary resolves to 2028-02-29 with DTEND 2028-03-01.
      const leap = previewIcsEvents(
        state,
        {
          includeVouchers: false,
          includeAnnualFees: true,
          includeMonthlyWrapUp: false,
          includeQuarterly: false,
        },
        '2028-01-01',
      );
      expect(leap.events.map((e) => e.startDate)).toEqual([
        '2028-01-30', // 2028-02-29 - 30d
        '2028-02-29', // true leap-day anniversary
        '2028-03-28', // 2028-02-29 + 28d
      ]);
      const leapDueEvent = leap.events.find((e) => e.startDate === '2028-02-29');
      expect(leapDueEvent?.endDate).toBe('2028-03-01');
    });
  });
});
