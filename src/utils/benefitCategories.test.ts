import { describe, expect, it } from 'vitest';
import {
  BENEFIT_CATEGORIES,
  BENEFIT_CATEGORY_MAP,
  getBenefitCategoryMeta,
  getVoucherCategoryKey,
  normalizeBenefitCategory,
} from './benefitCategories';

describe('benefitCategories registry', () => {
  it('defines the 9 canonical categories in the expected display order', () => {
    expect(BENEFIT_CATEGORIES.map((c) => c.key)).toEqual([
      '餐饮',
      '酒店',
      '机票',
      '出行',
      '旅行',
      '购物',
      '娱乐',
      '生活',
      '其他',
    ]);
    for (const meta of BENEFIT_CATEGORIES) {
      expect(BENEFIT_CATEGORY_MAP[meta.key]).toBe(meta);
      expect(meta.icon).toBeDefined();
      expect(meta.iconContainerClass).toContain('dark:');
      expect(meta.badgeClass).toContain('dark:');
    }
  });

  it('normalizes canonical labels, whitespace, and English/legacy aliases', () => {
    expect(normalizeBenefitCategory('餐饮')).toBe('餐饮');
    expect(normalizeBenefitCategory('  机票  ')).toBe('机票');
    expect(normalizeBenefitCategory('dining')).toBe('餐饮');
    expect(normalizeBenefitCategory('Dining')).toBe('餐饮');
    expect(normalizeBenefitCategory('hotel')).toBe('酒店');
    expect(normalizeBenefitCategory('flight')).toBe('机票');
    expect(normalizeBenefitCategory('airline')).toBe('机票');
    expect(normalizeBenefitCategory('rideshare')).toBe('出行');
    expect(normalizeBenefitCategory('transit')).toBe('出行');
    expect(normalizeBenefitCategory('travel')).toBe('旅行');
    expect(normalizeBenefitCategory('shopping')).toBe('购物');
    expect(normalizeBenefitCategory('entertainment')).toBe('娱乐');
    expect(normalizeBenefitCategory('lifestyle')).toBe('生活');
    expect(normalizeBenefitCategory('wellness')).toBe('生活');
    expect(normalizeBenefitCategory('')).toBe('其他');
    expect(normalizeBenefitCategory(undefined)).toBe('其他');
    expect(normalizeBenefitCategory('unknown-custom-tag')).toBe('其他');
  });

  it('returns matching category metadata via getBenefitCategoryMeta', () => {
    expect(getBenefitCategoryMeta('airline').key).toBe('机票');
    expect(getBenefitCategoryMeta('酒店').key).toBe('酒店');
    expect(getBenefitCategoryMeta(undefined).key).toBe('其他');
  });

  it('maps voucher types onto the shared category taxonomy', () => {
    expect(getVoucherCategoryKey('fnc')).toBe('酒店');
    expect(getVoucherCategoryKey('airline-credit')).toBe('机票');
    expect(getVoucherCategoryKey('gift-card')).toBe('购物');
    expect(getVoucherCategoryKey('coupon')).toBe('购物');
    expect(getVoucherCategoryKey('other')).toBe('其他');
  });
});
