import { ROTATING_CATEGORY_CALENDARS } from '../data/rotatingCategories';
import {
  addCalendarDays,
  diffCalendarDays,
  formatCalendarDate,
  getDaysInMonth,
  parseAnniversaryDate,
  parseDateInput,
  resolveAnniversaryInYear,
  type CalendarDate,
  type DateInput,
} from '../engine/cycleEngine';
import type { AppData, Benefit, Card, Voucher } from '../types/models';
import { formatMoney, formatVoucherTypeLabel } from './formatters';

const CRLF = '\r\n';
const MAX_LINE_OCTETS = 75;
const ROTATING_KEYWORD_RE = /5%|轮换|rotating/i;

export type IcsEventCategory = 'voucher' | 'annual-fee' | 'monthly-wrapup' | 'quarterly';

export interface IcsExportOptions {
  includeVouchers: boolean;
  includeAnnualFees: boolean;
  includeMonthlyWrapUp: boolean;
  includeQuarterly: boolean;
  ignoreZeroPersonalValue: boolean;
  /** Number of future months for monthly wrap-up reminders (6 or 12; default 12). */
  monthlyHorizonMonths: 6 | 12;
}

export const DEFAULT_ICS_EXPORT_OPTIONS: IcsExportOptions = {
  includeVouchers: true,
  includeAnnualFees: true,
  includeMonthlyWrapUp: true,
  includeQuarterly: true,
  ignoreZeroPersonalValue: true,
  monthlyHorizonMonths: 12,
};

export interface IcsCalendarEvent {
  uid: string;
  category: IcsEventCategory;
  /** Inclusive all-day start date (`YYYY-MM-DD`). */
  startDate: string;
  /** Exclusive all-day end date (`YYYY-MM-DD`, always `startDate + 1 day`). */
  endDate: string;
  summary: string;
  description: string;
}

export interface IcsExportCategoryCounts {
  vouchers: number;
  annualFees: number;
  monthlyWrapUp: number;
  quarterly: number;
}

export interface IcsExportPreview {
  totalCount: number;
  counts: IcsExportCategoryCounts;
  events: IcsCalendarEvent[];
}

export type IcsExportState = Pick<AppData, 'cards' | 'benefits' | 'vouchers'>;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function toCompactDate(isoDate: string): string {
  return isoDate.replace(/-/g, '');
}

function sanitizeUidSegment(raw: string): string {
  const cleaned = raw.trim().replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return cleaned.length > 0 ? cleaned : 'item';
}

function makeUid(type: string, entityId: string, startDateIso: string): string {
  return `cardperk-${type}-${sanitizeUidSegment(entityId)}-${toCompactDate(startDateIso)}@cardperk.app`;
}

function formatCardLabel(card: Card): string {
  const trimmedNickname = card.nickname.trim();
  return trimmedNickname ? `${card.name}（${trimmedNickname}）` : card.name;
}

function utf8CharByteLength(char: string): number {
  const codePoint = char.codePointAt(0) ?? 0;
  if (codePoint <= 0x7f) return 1;
  if (codePoint <= 0x7ff) return 2;
  if (codePoint <= 0xffff) return 3;
  return 4;
}

/**
 * Escapes RFC 5545 TEXT property values (`\`, `;`, `,`, and line breaks).
 */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n');
}

/**
 * Folds a single RFC 5545 content line so that no physical line exceeds 75 UTF-8 octets.
 * Continuation lines begin with a single space (`' '`), preserving UTF-8 code-point boundaries.
 */
export function foldIcsLine(line: string, maxOctets: number = MAX_LINE_OCTETS): string {
  const chunks: string[] = [];
  let current = '';
  let currentBytes = 0;

  for (const char of line) {
    const charBytes = utf8CharByteLength(char);
    if (currentBytes > 0 && currentBytes + charBytes > maxOctets) {
      chunks.push(current);
      current = ` ${char}`;
      currentBytes = 1 + charBytes;
    } else {
      current += char;
      currentBytes += charBytes;
    }
  }

  if (current.length > 0 || chunks.length === 0) {
    chunks.push(current);
  }

  return chunks.join(CRLF);
}

function resolveOptions(options?: Partial<IcsExportOptions>): IcsExportOptions {
  return {
    ...DEFAULT_ICS_EXPORT_OPTIONS,
    ...options,
    monthlyHorizonMonths: options?.monthlyHorizonMonths === 6 ? 6 : 12,
  };
}

function isZeroPersonalValued(personalValue: number | undefined): boolean {
  return personalValue !== undefined && personalValue === 0;
}

function isRotatingQuarterlyBenefit(benefit: Benefit): boolean {
  if (benefit.presetBenefitId && Boolean(ROTATING_CATEGORY_CALENDARS[benefit.presetBenefitId])) {
    return true;
  }
  return (
    ROTATING_KEYWORD_RE.test(benefit.title) ||
    ROTATING_KEYWORD_RE.test(benefit.notes ?? benefit.presetNotes ?? '')
  );
}

function formatTotalByCurrency(items: readonly { amount: number; currency: string }[]): string {
  const totals = new Map<string, number>();
  for (const item of items) {
    const currency = (item.currency || 'USD').toUpperCase();
    totals.set(currency, (totals.get(currency) ?? 0) + item.amount);
  }
  if (totals.size === 0) {
    return formatMoney(0, 'USD');
  }
  return Array.from(totals.entries())
    .map(([currency, sum]) => formatMoney(Math.round(sum * 100) / 100, currency))
    .join(' + ');
}

function buildVoucherEvents(
  vouchers: readonly Voucher[],
  cardMap: ReadonlyMap<string, Card>,
  todayDate: CalendarDate,
  ignoreZeroPersonalValue: boolean,
): IcsCalendarEvent[] {
  const events: IcsCalendarEvent[] = [];

  for (const voucher of vouchers) {
    if (voucher.status !== 'active') {
      continue;
    }
    if (ignoreZeroPersonalValue && isZeroPersonalValued(voucher.personalValue)) {
      continue;
    }

    let expDate: CalendarDate;
    try {
      expDate = parseDateInput(voucher.expirationDate);
    } catch {
      continue;
    }

    // Skip already-expired vouchers.
    if (diffCalendarDays(todayDate, expDate) < 0) {
      continue;
    }

    const linkedCard = voucher.cardId ? cardMap.get(voucher.cardId) : undefined;
    const descLines: string[] = [
      `卡券名称：${voucher.title}`,
      `卡券类型：${formatVoucherTypeLabel(voucher.type)}`,
      `卡券面值：${formatMoney(voucher.value, voucher.currency)}`,
    ];
    if (voucher.personalValue !== undefined && voucher.personalValue !== voucher.value) {
      descLines.push(`个人估值：${formatMoney(voucher.personalValue, voucher.currency)}`);
    }
    descLines.push(`到期日期：${voucher.expirationDate}`);
    if (linkedCard) {
      descLines.push(`关联卡片：${formatCardLabel(linkedCard)}`);
    }
    if (voucher.code && voucher.code.trim().length > 0) {
      descLines.push(`券码/确认号：${voucher.code.trim()}`);
    }
    if (voucher.note && voucher.note.trim().length > 0) {
      descLines.push(`备注：${voucher.note.trim()}`);
    }
    const description = descLines.join('\n');

    const reminderNodes: ReadonlyArray<{
      offsetDays: number;
      uidType: string;
      summaryPrefix: string;
    }> = [
      { offsetDays: -14, uidType: 'voucher-14d', summaryPrefix: '卡券到期提醒（剩14天）' },
      { offsetDays: -3, uidType: 'voucher-3d', summaryPrefix: '卡券最后提醒（剩3天）' },
    ];

    for (const node of reminderNodes) {
      const reminderDate = addCalendarDays(expDate, node.offsetDays);
      if (diffCalendarDays(todayDate, reminderDate) < 0) {
        continue;
      }
      const startIso = formatCalendarDate(reminderDate);
      const endIso = formatCalendarDate(addCalendarDays(reminderDate, 1));
      events.push({
        uid: makeUid(node.uidType, voucher.id, startIso),
        category: 'voucher',
        startDate: startIso,
        endDate: endIso,
        summary: `[CardPerk] ${node.summaryPrefix}：${voucher.title}`,
        description,
      });
    }
  }

  return events;
}

function buildAnnualFeeEvents(
  cards: readonly Card[],
  todayDate: CalendarDate,
): IcsCalendarEvent[] {
  const events: IcsCalendarEvent[] = [];
  // Half-open 12-month horizon: [today, same calendar date next year)
  const horizonExclusiveEnd = resolveAnniversaryInYear(
    todayDate.year + 1,
    todayDate.month,
    todayDate.day,
  );
  const candidateYears = [todayDate.year - 1, todayDate.year, todayDate.year + 1, todayDate.year + 2];

  for (const card of cards) {
    if (card.archived || card.annualFee <= 0 || card.anniversaryDate.trim().length === 0) {
      continue;
    }

    let parsedAnniv: { month: number; day: number };
    try {
      parsedAnniv = parseAnniversaryDate(card.anniversaryDate);
    } catch {
      continue;
    }

    const cardLabel = formatCardLabel(card);
    const feeText = formatMoney(card.annualFee, 'USD');

    for (const year of candidateYears) {
      const annivDate = resolveAnniversaryInYear(year, parsedAnniv.month, parsedAnniv.day);
      const annivIso = formatCalendarDate(annivDate);
      const refundCutoffIso = formatCalendarDate(addCalendarDays(annivDate, 30));

      const nodes: ReadonlyArray<{
        date: CalendarDate;
        uidType: string;
        summary: string;
        description: string;
      }> = [
        {
          date: addCalendarDays(annivDate, -30),
          uidType: 'annual-fee-30d',
          summary: `[CardPerk] 年费即将出账（前30天）：${card.name}`,
          description: [
            `卡片：${cardLabel}`,
            `年费金额：${feeText}`,
            `周年日：${annivIso}`,
            '建议：提前评估过去一年福利回本情况，决定续卡、降级或申请 Retention Offer。',
          ].join('\n'),
        },
        {
          date: annivDate,
          uidType: 'annual-fee-due',
          summary: `[CardPerk] 年费周年日：${card.name}`,
          description: [
            `卡片：${cardLabel}`,
            `年费金额：${feeText}`,
            `周年日：${annivIso}`,
            `提示：年费出账后通常有约 30 天全额退费窗口（参考截止日 ${refundCutoffIso}），请及时在 CardPerk 完成续费体检。`,
          ].join('\n'),
        },
        {
          date: addCalendarDays(annivDate, 28),
          uidType: 'annual-fee-refund',
          summary: `[CardPerk] 退年费最后窗口提醒：${card.name}`,
          description: [
            `卡片：${cardLabel}`,
            `年费金额：${feeText}`,
            `周年日：${annivIso}`,
            '紧急提示：距离年费周年日已满 28 天，如需关卡或降级退还全额年费，请务必在 30 天窗口截止前联系银行客服。',
          ].join('\n'),
        },
      ];

      for (const node of nodes) {
        if (
          diffCalendarDays(todayDate, node.date) < 0 ||
          diffCalendarDays(node.date, horizonExclusiveEnd) <= 0
        ) {
          continue;
        }
        const startIso = formatCalendarDate(node.date);
        const endIso = formatCalendarDate(addCalendarDays(node.date, 1));
        events.push({
          uid: makeUid(node.uidType, card.id, startIso),
          category: 'annual-fee',
          startDate: startIso,
          endDate: endIso,
          summary: node.summary,
          description: node.description,
        });
      }
    }
  }

  return events;
}

function buildMonthlyWrapUpEvents(
  benefits: readonly Benefit[],
  cardMap: ReadonlyMap<string, Card>,
  todayDate: CalendarDate,
  ignoreZeroPersonalValue: boolean,
  horizonMonths: 6 | 12,
): IcsCalendarEvent[] {
  const activeMonthly: Array<{ benefit: Benefit; card: Card }> = [];

  for (const benefit of benefits) {
    if (benefit.frequency !== 'monthly') {
      continue;
    }
    const card = cardMap.get(benefit.cardId);
    if (!card || card.archived) {
      continue;
    }
    if (ignoreZeroPersonalValue && isZeroPersonalValued(benefit.personalValue)) {
      continue;
    }
    activeMonthly.push({ benefit, card });
  }

  if (activeMonthly.length === 0) {
    return [];
  }

  const totalText = formatTotalByCurrency(
    activeMonthly.map(({ benefit }) => ({ amount: benefit.amount, currency: benefit.currency })),
  );
  const checklistLines = activeMonthly.map(
    ({ benefit, card }) =>
      `- ${card.name}：${benefit.title}（${formatMoney(benefit.amount, benefit.currency)}）`,
  );

  const events: IcsCalendarEvent[] = [];
  let year = todayDate.year;
  let month = todayDate.month;
  if (todayDate.day > 25) {
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }

  for (let i = 0; i < horizonMonths; i += 1) {
    const eventDate: CalendarDate = { year, month, day: 25 };
    const startIso = formatCalendarDate(eventDate);
    const endIso = formatCalendarDate(addCalendarDays(eventDate, 1));
    const monthLabel = `${year}年${pad2(month)}月`;

    events.push({
      uid: makeUid('monthly-wrapup', 'all', startIso),
      category: 'monthly-wrapup',
      startDate: startIso,
      endDate: endIso,
      summary: `[CardPerk] ${monthLabel} 月度福利扫尾提醒（${activeMonthly.length} 项 / ${totalText}）`,
      description: [
        `${monthLabel}待核销月度福利清单（共 ${activeMonthly.length} 项，面值合计 ${totalText}）：`,
        ...checklistLines,
        '请打开 CardPerk 核对并尽快在月底前完成消费与报销。',
      ].join('\n'),
    });

    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }

  return events;
}

function buildQuarterlyEvents(
  benefits: readonly Benefit[],
  cardMap: ReadonlyMap<string, Card>,
  todayDate: CalendarDate,
  ignoreZeroPersonalValue: boolean,
): IcsCalendarEvent[] {
  const activeQuarterly: Array<{ benefit: Benefit; card: Card }> = [];

  for (const benefit of benefits) {
    if (benefit.frequency !== 'quarterly') {
      continue;
    }
    const card = cardMap.get(benefit.cardId);
    if (!card || card.archived) {
      continue;
    }
    if (ignoreZeroPersonalValue && isZeroPersonalValued(benefit.personalValue)) {
      continue;
    }
    activeQuarterly.push({ benefit, card });
  }

  if (activeQuarterly.length === 0) {
    return [];
  }

  const events: IcsCalendarEvent[] = [];
  const totalText = formatTotalByCurrency(
    activeQuarterly.map(({ benefit }) => ({ amount: benefit.amount, currency: benefit.currency })),
  );
  const checklistLines = activeQuarterly.map(
    ({ benefit, card }) =>
      `- ${card.name}：${benefit.title}（${formatMoney(benefit.amount, benefit.currency)}）`,
  );

  // 1. Next 4 quarterly wrap-up reminders (10 days before quarter end: 3/21, 6/20, 9/20, 12/21)
  let wrapYear = todayDate.year;
  let wrapQuarter = Math.floor((todayDate.month - 1) / 3) + 1;
  let wrapAdded = 0;

  while (wrapAdded < 4) {
    const endMonth = wrapQuarter * 3;
    const quarterEnd: CalendarDate = {
      year: wrapYear,
      month: endMonth,
      day: getDaysInMonth(wrapYear, endMonth),
    };
    const reminderDate = addCalendarDays(quarterEnd, -10);

    if (diffCalendarDays(todayDate, reminderDate) >= 0) {
      const startIso = formatCalendarDate(reminderDate);
      const endIso = formatCalendarDate(addCalendarDays(reminderDate, 1));
      const quarterLabel = `${wrapYear} Q${wrapQuarter}`;

      events.push({
        uid: makeUid('quarterly-wrapup', 'all', startIso),
        category: 'quarterly',
        startDate: startIso,
        endDate: endIso,
        summary: `[CardPerk] ${quarterLabel} 季度福利扫尾提醒（${activeQuarterly.length} 项 / ${totalText}）`,
        description: [
          `${quarterLabel} 季度截止日期：${formatCalendarDate(quarterEnd)}（剩余 10 天）`,
          `待核销季度福利清单（共 ${activeQuarterly.length} 项，面值合计 ${totalText}）：`,
          ...checklistLines,
        ].join('\n'),
      });
      wrapAdded += 1;
    }

    wrapQuarter += 1;
    if (wrapQuarter > 4) {
      wrapQuarter = 1;
      wrapYear += 1;
    }
  }

  // 2. Next 4 quarterly 5% rotating category activation reminders (1st day of upcoming quarters)
  const rotatingBenefits = activeQuarterly.filter(({ benefit }) =>
    isRotatingQuarterlyBenefit(benefit),
  );

  if (rotatingBenefits.length > 0) {
    let actYear = todayDate.year;
    let actQuarter = Math.floor((todayDate.month - 1) / 3) + 1;
    let actAdded = 0;

    while (actAdded < 4) {
      const startMonth = (actQuarter - 1) * 3 + 1;
      const quarterStart: CalendarDate = { year: actYear, month: startMonth, day: 1 };

      if (diffCalendarDays(todayDate, quarterStart) >= 0) {
        const startIso = formatCalendarDate(quarterStart);
        const endIso = formatCalendarDate(addCalendarDays(quarterStart, 1));
        const quarterKey = `${String(actYear).padStart(4, '0')}-Q${actQuarter}`;
        const quarterLabel = `${actYear} Q${actQuarter}`;

        const detailLines = rotatingBenefits.map(({ benefit, card }) => {
          const calendar = benefit.presetBenefitId
            ? ROTATING_CATEGORY_CALENDARS[benefit.presetBenefitId]
            : undefined;
          const announced = calendar?.quarters[quarterKey];
          if (announced) {
            return `- ${card.name}：${announced.shortLabel}${announced.detail ? `（${announced.detail}）` : ''}`;
          }
          return `- ${card.name}：${benefit.title}`;
        });

        events.push({
          uid: makeUid('quarterly-rotate', 'all', startIso),
          category: 'quarterly',
          startDate: startIso,
          endDate: endIso,
          summary: `[CardPerk] ${quarterLabel} 季度 5% 轮换类别激活提醒`,
          description: [
            `${quarterLabel} 新季度已开启，请及时前往发卡行 App / 官网激活 5% 返现类别：`,
            ...detailLines,
          ].join('\n'),
        });
        actAdded += 1;
      }

      actQuarter += 1;
      if (actQuarter > 4) {
        actQuarter = 1;
        actYear += 1;
      }
    }
  }

  return events;
}

/**
 * Pure preview function computing all scheduled `.ics` events and per-category counts.
 */
export function previewIcsEvents(
  state: IcsExportState,
  options?: Partial<IcsExportOptions>,
  today: DateInput = new Date(),
): IcsExportPreview {
  const resolved = resolveOptions(options);
  const todayDate = parseDateInput(today);
  const cardMap = new Map<string, Card>(state.cards.map((card) => [card.id, card]));

  const voucherEvents = resolved.includeVouchers
    ? buildVoucherEvents(state.vouchers, cardMap, todayDate, resolved.ignoreZeroPersonalValue)
    : [];

  const annualFeeEvents = resolved.includeAnnualFees
    ? buildAnnualFeeEvents(state.cards, todayDate)
    : [];

  const monthlyEvents = resolved.includeMonthlyWrapUp
    ? buildMonthlyWrapUpEvents(
        state.benefits,
        cardMap,
        todayDate,
        resolved.ignoreZeroPersonalValue,
        resolved.monthlyHorizonMonths,
      )
    : [];

  const quarterlyEvents = resolved.includeQuarterly
    ? buildQuarterlyEvents(state.benefits, cardMap, todayDate, resolved.ignoreZeroPersonalValue)
    : [];

  const events = [
    ...voucherEvents,
    ...annualFeeEvents,
    ...monthlyEvents,
    ...quarterlyEvents,
  ].sort((a, b) => {
    const dateDiff = a.startDate.localeCompare(b.startDate);
    if (dateDiff !== 0) {
      return dateDiff;
    }
    return a.uid.localeCompare(b.uid);
  });

  return {
    totalCount: events.length,
    counts: {
      vouchers: voucherEvents.length,
      annualFees: annualFeeEvents.length,
      monthlyWrapUp: monthlyEvents.length,
      quarterly: quarterlyEvents.length,
    },
    events,
  };
}

/**
 * Generates an RFC 5545 compliant iCalendar (`.ics`) string with CRLF line endings,
 * all-day events, deterministic UIDs, 75-octet UTF-8 line folding, and 09:00 AM VALARMs.
 */
export function generateIcsContent(
  state: IcsExportState,
  options?: Partial<IcsExportOptions>,
  today: DateInput = new Date(),
): string {
  const todayDate = parseDateInput(today);
  const todayIso = formatCalendarDate(todayDate);
  const dtstamp = `${toCompactDate(todayIso)}T000000Z`;
  const preview = previewIcsEvents(state, options, todayIso);

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//CardPerk//Benefits Radar//ZH',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:CardPerk 福利与年费提醒',
  ];

  for (const event of preview.events) {
    const escapedSummary = escapeIcsText(event.summary);
    const escapedDescription = escapeIcsText(event.description);

    lines.push('BEGIN:VEVENT');
    lines.push(foldIcsLine(`UID:${event.uid}`));
    lines.push(`DTSTAMP:${dtstamp}`);
    lines.push(`DTSTART;VALUE=DATE:${toCompactDate(event.startDate)}`);
    lines.push(`DTEND;VALUE=DATE:${toCompactDate(event.endDate)}`);
    lines.push(foldIcsLine(`SUMMARY:${escapedSummary}`));
    lines.push(foldIcsLine(`DESCRIPTION:${escapedDescription}`));
    lines.push('BEGIN:VALARM');
    lines.push('ACTION:DISPLAY');
    lines.push(foldIcsLine(`DESCRIPTION:${escapedSummary}`));
    lines.push('TRIGGER:PT9H');
    lines.push('END:VALARM');
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');

  return `${lines.join(CRLF)}${CRLF}`;
}

/**
 * Builds the default dated `.ics` filename (`cardperk-reminders-YYYY-MM-DD.ics`).
 */
export function buildIcsFilename(today: DateInput = new Date()): string {
  const parsed = parseDateInput(today);
  return `cardperk-reminders-${formatCalendarDate(parsed)}.ics`;
}

/**
 * Triggers a browser download for a generated `.ics` calendar file (UTF-8 `text/calendar`).
 */
export function downloadIcsFile(content: string, filename: string = buildIcsFilename()): void {
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
