import type { BenefitFrequency, VoucherType } from '../types/models';

const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: '$',
  CNY: '¥',
  EUR: '€',
  GBP: '£',
  CAD: 'CA$',
  JPY: '¥',
  HKD: 'HK$',
};

export function formatMoney(amount: number, currency: string = 'USD'): string {
  const symbol = CURRENCY_SYMBOLS[currency.toUpperCase()] ?? `${currency} `;
  const abs = Math.abs(amount);
  const formatted = Number.isInteger(abs)
    ? abs.toLocaleString('en-US')
    : abs.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  return amount < 0 ? `-${symbol}${formatted}` : `${symbol}${formatted}`;
}

export function formatFrequencyLabel(frequency: BenefitFrequency): string {
  switch (frequency) {
    case 'monthly':
      return '月度';
    case 'quarterly':
      return '季度';
    case 'semi-annual':
      return '半年度';
    case 'annual-calendar':
      return '自然年';
    case 'annual-cardmember':
      return '持卡年';
  }
}

export function formatVoucherTypeLabel(type: VoucherType): string {
  switch (type) {
    case 'fnc':
      return '免费房券';
    case 'airline-credit':
      return '航司代金券';
    case 'gift-card':
      return '礼品卡';
    case 'coupon':
      return '优惠券';
    case 'other':
      return '卡券';
  }
}

export function formatCountdownLabel(daysRemaining: number): string {
  if (daysRemaining < 0) {
    return `已过期 ${Math.abs(daysRemaining)} 天`;
  }
  if (daysRemaining === 0) {
    return '今天到期';
  }
  return `剩 ${daysRemaining} 天`;
}

export function formatShortDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) {
    return isoDate;
  }
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  return `${month}/${day}`;
}

export function formatTimestamp(isoTimestamp: string): string {
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) {
    return isoTimestamp;
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())} ${pad(parsed.getHours())}:${pad(parsed.getMinutes())}:${pad(parsed.getSeconds())}`;
}
