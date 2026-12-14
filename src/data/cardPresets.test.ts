import { describe, expect, it } from 'vitest';
import { BENEFIT_CATEGORIES } from '../utils/benefitCategories';
import { CARD_COLOR_SWATCHES, CARD_PRESETS } from './cardPresets';

describe('cardPresets catalog', () => {
  it('covers Amex, Chase, Citi, and Capital One (including Discover)', () => {
    const bankGroups = new Set(CARD_PRESETS.map((preset) => preset.bankGroup));
    expect(bankGroups).toEqual(new Set(['amex', 'chase', 'citi', 'capital-one']));

    const hasDiscover = CARD_PRESETS.some((preset) =>
      preset.name.toLowerCase().includes('discover'),
    );
    expect(hasDiscover).toBe(true);
  });

  it('has unique preset IDs and unique benefit IDs across the catalog', () => {
    const presetIds = CARD_PRESETS.map((p) => p.id);
    expect(new Set(presetIds).size).toBe(presetIds.length);

    const benefitIds = CARD_PRESETS.flatMap((p) => p.benefits.map((b) => b.id));
    expect(new Set(benefitIds).size).toBe(benefitIds.length);
  });

  it('uses colors from CARD_COLOR_SWATCHES for every preset card', () => {
    const swatchHexSet = new Set(CARD_COLOR_SWATCHES.map((s) => s.hex.toLowerCase()));
    for (const preset of CARD_PRESETS) {
      expect(swatchHexSet.has(preset.color.toLowerCase())).toBe(true);
    }
  });

  it('assigns every preset benefit a valid canonical category from BENEFIT_CATEGORIES', () => {
    const validCategories = new Set<string>(BENEFIT_CATEGORIES.map((c) => c.key));
    for (const preset of CARD_PRESETS) {
      for (const benefit of preset.benefits) {
        expect(validCategories.has(benefit.category)).toBe(true);
      }
    }
  });
});
