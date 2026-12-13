import { describe, expect, it } from 'vitest';
import { CARD_PRESETS } from './cardPresets';
import {
  getNextQuarterKey,
  getQuarterKey,
  resolveCardPresetsForDate,
  ROTATING_CATEGORY_CALENDARS,
} from './rotatingCategories';
import { syncAppDataWithPresets } from '../engine/presetSyncEngine';
import { CURRENT_SCHEMA_VERSION, makeBenefitRecordKey, type AppData } from '../types/models';

describe('rotatingCategories', () => {
  it('computes quarter keys and next quarter keys across year boundaries', () => {
    expect(getQuarterKey('2026-01-01')).toBe('2026-Q1');
    expect(getQuarterKey('2026-06-30')).toBe('2026-Q2');
    expect(getQuarterKey('2026-09-15')).toBe('2026-Q3');
    expect(getQuarterKey('2026-12-12')).toBe('2026-Q4');

    expect(getNextQuarterKey('2026-Q1')).toBe('2026-Q2');
    expect(getNextQuarterKey('2026-Q4')).toBe('2027-Q1');
  });

  it('injects 2026 Q4 categories and 2027 Q1 preview for Chase Freedom Flex and Discover it', () => {
    const resolved = resolveCardPresetsForDate(CARD_PRESETS, '2026-12-12');

    const cff = resolved.find((p) => p.id === 'preset-chase-freedom-flex');
    const cffBenefit = cff?.benefits.find((b) => b.id === 'cff-quarterly-5x');
    expect(cffBenefit?.title).toContain('2026 Q4');
    expect(cffBenefit?.title).toContain('超市');
    expect(cffBenefit?.title).toContain('餐饮');
    expect(cffBenefit?.notes).toContain('下季 2027 Q1');
    expect(cffBenefit?.legacyTitles).toContain('季度 5% 轮换类别返现上限');

    const discover = resolved.find((p) => p.id === 'preset-discover-it-cash-back');
    const discoverBenefit = discover?.benefits.find((b) => b.id === 'discover-it-quarterly-5x');
    expect(discoverBenefit?.title).toContain('2026 Q4');
    expect(discoverBenefit?.title).toContain('餐饮');
    expect(discoverBenefit?.title).toContain('Utilities');
    expect(discoverBenefit?.notes).toContain('下季 2027 Q1');
    expect(discoverBenefit?.legacyTitles).toContain('季度 5% 轮换类别返现上限');
  });

  it('automatically rolls over to 2027 Q1 categories on 2027-01-01', () => {
    const resolved = resolveCardPresetsForDate(CARD_PRESETS, '2027-01-01');

    const cff = resolved.find((p) => p.id === 'preset-chase-freedom-flex');
    const cffBenefit = cff?.benefits.find((b) => b.id === 'cff-quarterly-5x');
    expect(cffBenefit?.title).toContain('2027 Q1');
    expect(cffBenefit?.title).toContain('热门流媒体');

    const discover = resolved.find((p) => p.id === 'preset-discover-it-cash-back');
    const discoverBenefit = discover?.benefits.find((b) => b.id === 'discover-it-quarterly-5x');
    expect(discoverBenefit?.title).toContain('2027 Q1');
    expect(discoverBenefit?.title).toContain('家装建材');
  });

  it('falls back cleanly to generic title when a future quarter is not yet registered', () => {
    const resolved = resolveCardPresetsForDate(CARD_PRESETS, '2030-05-01');
    const cff = resolved.find((p) => p.id === 'preset-chase-freedom-flex');
    const cffBenefit = cff?.benefits.find((b) => b.id === 'cff-quarterly-5x');
    expect(cffBenefit?.title).toBe(ROTATING_CATEGORY_CALENDARS['cff-quarterly-5x']?.fallbackTitle);
  });

  it('syncs existing user cards in place without losing benefit IDs or redemption records', () => {
    const initial: AppData = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      lastModified: '2026-10-05T00:00:00.000Z',
      cards: [
        {
          id: 'card-discover-sample',
          name: 'Discover it Cash Back',
          issuer: 'Discover (Capital One)',
          nickname: '',
          annualFee: 0,
          anniversaryDate: '01-01',
          color: '#c2410c',
          archived: false,
          createdAt: '2026-01-01T00:00:00.000Z',
          presetId: 'preset-discover-it-cash-back',
        },
      ],
      benefits: [
        {
          id: 'ben-existing-discover-5x',
          cardId: 'card-discover-sample',
          title: '季度 5% 轮换类别返现上限',
          category: '购物',
          amount: 75,
          currency: 'USD',
          frequency: 'quarterly',
        },
      ],
      benefitRecords: {
        [makeBenefitRecordKey('ben-existing-discover-5x', '2026-Q4')]: {
          benefitId: 'ben-existing-discover-5x',
          cycleKey: '2026-Q4',
          usedAmount: 30,
          skipped: false,
          updatedAt: '2026-11-01T00:00:00.000Z',
        },
      },
      vouchers: [],
    };

    const resolvedQ4 = resolveCardPresetsForDate(CARD_PRESETS, '2026-12-12');
    const synced = syncAppDataWithPresets(initial, resolvedQ4, {
      now: '2026-12-12T12:00:00.000Z',
    });

    expect(synced.changed).toBe(true);
    expect(synced.totalUpdated).toBe(1);
    expect(synced.data.benefits[0]?.id).toBe('ben-existing-discover-5x');
    expect(synced.data.benefits[0]?.title).toContain('2026 Q4');
    expect(synced.data.benefits[0]?.presetBenefitId).toBe('discover-it-quarterly-5x');
    expect(
      synced.data.benefitRecords[makeBenefitRecordKey('ben-existing-discover-5x', '2026-Q4')]
        ?.usedAmount,
    ).toBe(30);
  });
});
