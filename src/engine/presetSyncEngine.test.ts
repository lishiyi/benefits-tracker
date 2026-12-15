import { describe, expect, it } from 'vitest';
import type { CardPreset } from '../data/cardPresets';
import {
  CURRENT_SCHEMA_VERSION,
  makeBenefitRecordKey,
  type AppData,
} from '../types/models';
import { syncAppDataWithPresets } from './presetSyncEngine';

const SAMPLE_PRESETS: readonly CardPreset[] = [
  {
    id: 'preset-sample-travel',
    name: 'Sample Travel Card',
    issuer: 'Sample Bank',
    bankGroup: 'amex',
    category: 'travel',
    tagline: 'Synthetic travel card for testing',
    annualFee: 500,
    color: '#334155',
    legacyNames: ['Legacy Travel Card'],
    retiredBenefitIds: ['sample-old-perk'],
    retiredBenefitTitles: ['Retired Shopping Credit'],
    benefits: [
      {
        id: 'sample-hotel',
        title: 'Refreshed Hotel Credit',
        category: '酒店',
        amount: 300,
        currency: 'USD',
        frequency: 'semi-annual',
        notes: 'Updated semi-annual rule',
        legacyTitles: ['Old Hotel Credit'],
      },
      {
        id: 'sample-dining',
        title: 'New Dining Credit',
        category: '餐饮',
        amount: 25,
        currency: 'USD',
        frequency: 'monthly',
      },
    ],
  },
];

function makeBaseAppData(): AppData {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    lastModified: '2026-01-01T00:00:00.000Z',
    cards: [
      {
        id: 'card-1',
        name: 'Legacy Travel Card',
        issuer: 'Sample Bank',
        nickname: '0000',
        annualFee: 400,
        anniversaryDate: '03-15',
        color: '#334155',
        archived: false,
        createdAt: '2025-03-15T00:00:00.000Z',
      },
    ],
    benefits: [
      {
        id: 'ben-existing-hotel',
        cardId: 'card-1',
        title: 'Old Hotel Credit',
        category: '酒店',
        amount: 200,
        currency: 'USD',
        frequency: 'annual-calendar',
      },
      {
        id: 'ben-retired-shop',
        cardId: 'card-1',
        title: 'Retired Shopping Credit',
        category: '购物',
        amount: 50,
        currency: 'USD',
        frequency: 'semi-annual',
      },
      {
        id: 'ben-user-custom',
        cardId: 'card-1',
        title: 'User Custom Offer',
        category: '其他',
        amount: 30,
        currency: 'USD',
        frequency: 'monthly',
      },
    ],
    benefitRecords: {
      [makeBenefitRecordKey('ben-existing-hotel', '2026')]: {
        benefitId: 'ben-existing-hotel',
        cycleKey: '2026',
        usedAmount: 200,
        skipped: false,
        updatedAt: '2026-02-01T00:00:00.000Z',
      },
    },
    vouchers: [],
  };
}

describe('syncAppDataWithPresets', () => {
  it('updates matched benefits in place, adds new template benefits, removes retired ones, and preserves custom benefits & redemption history', () => {
    const initial = makeBaseAppData();
    const result = syncAppDataWithPresets(initial, SAMPLE_PRESETS, {
      now: '2026-12-12T00:00:00.000Z',
      createBenefitId: (_cardId, presetBenefitId) => `ben-new-${presetBenefitId}`,
    });

    expect(result.changed).toBe(true);
    expect(result.totalAdded).toBe(1);
    expect(result.totalUpdated).toBe(1);
    expect(result.totalRemoved).toBe(1);
    expect(result.data.lastModified).toBe('2026-12-12T00:00:00.000Z');

    // Card linked via legacyNames fallback and stamped with presetId; annualFee untouched
    expect(result.data.cards[0]?.presetId).toBe('preset-sample-travel');
    expect(result.data.cards[0]?.annualFee).toBe(400);

    // Existing hotel benefit upgraded in place with identical id so benefitRecords stay intact
    const upgradedHotel = result.data.benefits.find((b) => b.id === 'ben-existing-hotel');
    expect(upgradedHotel).toMatchObject({
      id: 'ben-existing-hotel',
      title: 'Refreshed Hotel Credit',
      amount: 300,
      frequency: 'semi-annual',
      presetBenefitId: 'sample-hotel',
    });
    expect(result.data.benefitRecords[makeBenefitRecordKey('ben-existing-hotel', '2026')]).toBeDefined();

    // New dining benefit added
    const addedDining = result.data.benefits.find((b) => b.presetBenefitId === 'sample-dining');
    expect(addedDining).toMatchObject({
      id: 'ben-new-sample-dining',
      title: 'New Dining Credit',
      amount: 25,
      frequency: 'monthly',
    });

    // Retired benefit removed, custom benefit preserved
    expect(result.data.benefits.find((b) => b.id === 'ben-retired-shop')).toBeUndefined();
    expect(result.data.benefits.find((b) => b.id === 'ben-user-custom')).toBeDefined();
  });

  it('respects dismissedPresetBenefitIds and never re-adds user-deleted template benefits', () => {
    const initial = makeBaseAppData();
    initial.cards[0]!.presetId = 'preset-sample-travel';
    initial.cards[0]!.dismissedPresetBenefitIds = ['sample-dining'];

    const result = syncAppDataWithPresets(initial, SAMPLE_PRESETS, {
      now: '2026-12-12T00:00:00.000Z',
    });

    expect(result.totalAdded).toBe(0);
    expect(result.data.benefits.find((b) => b.presetBenefitId === 'sample-dining')).toBeUndefined();
    expect(result.data.cards[0]?.dismissedPresetBenefitIds).toEqual(['sample-dining']);
  });

  it('is idempotent and returns original reference when already up to date', () => {
    const initial = makeBaseAppData();
    const first = syncAppDataWithPresets(initial, SAMPLE_PRESETS, {
      now: '2026-12-12T00:00:00.000Z',
      createBenefitId: (_cardId, presetBenefitId) => `ben-new-${presetBenefitId}`,
    });
    const second = syncAppDataWithPresets(first.data, SAMPLE_PRESETS, {
      now: '2026-12-13T00:00:00.000Z',
    });

    expect(second.changed).toBe(false);
    expect(second.data).toBe(first.data);
    expect(second.data.lastModified).toBe('2026-12-12T00:00:00.000Z');
  });

  it('skips archived cards and synthetic demo cards by default', () => {
    const initial = makeBaseAppData();
    initial.cards[0]!.archived = true;
    initial.cards.push({
      id: 'demo-card-1',
      name: 'Sample Travel Card',
      issuer: 'Sample Bank',
      nickname: 'DEMO',
      annualFee: 500,
      anniversaryDate: '01-01',
      color: '#334155',
      archived: false,
      createdAt: '2026-01-01T00:00:00.000Z',
    });

    const result = syncAppDataWithPresets(initial, SAMPLE_PRESETS, {
      now: '2026-12-12T00:00:00.000Z',
    });

    expect(result.changed).toBe(false);
    expect(result.data).toBe(initial);
  });

  it('updates benefit category in place (e.g. 旅行 -> 机票) while preserving Benefit.id and redemption records', () => {
    const airlinePresets: readonly CardPreset[] = [
      {
        id: 'preset-sample-air',
        name: 'Sample Airline Card',
        issuer: 'Sample Bank',
        bankGroup: 'amex',
        category: 'airline',
        tagline: 'Synthetic airline card',
        annualFee: 500,
        color: '#0369a1',
        benefits: [
          {
            id: 'sample-air-fee',
            title: '年度航司杂费报销',
            category: '机票',
            amount: 200,
            currency: 'USD',
            frequency: 'annual-calendar',
          },
        ],
      },
    ];

    const recordKey = makeBenefitRecordKey('ben-user-air-1', '2026');
    const initial: AppData = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      lastModified: '2026-01-01T00:00:00.000Z',
      cards: [
        {
          id: 'card-air-1',
          name: 'Sample Airline Card',
          issuer: 'Sample Bank',
          nickname: '0000',
          annualFee: 500,
          anniversaryDate: '01-15',
          color: '#0369a1',
          archived: false,
          createdAt: '2026-01-01T00:00:00.000Z',
          presetId: 'preset-sample-air',
        },
      ],
      benefits: [
        {
          id: 'ben-user-air-1',
          cardId: 'card-air-1',
          title: '年度航司杂费报销',
          category: '旅行',
          amount: 200,
          currency: 'USD',
          frequency: 'annual-calendar',
          presetBenefitId: 'sample-air-fee',
        },
      ],
      benefitRecords: {
        [recordKey]: {
          benefitId: 'ben-user-air-1',
          cycleKey: '2026',
          usedAmount: 120,
          skipped: false,
          updatedAt: '2026-05-01T00:00:00.000Z',
        },
      },
      vouchers: [],
    };

    const synced = syncAppDataWithPresets(initial, airlinePresets, {
      now: '2026-12-14T00:00:00.000Z',
    });

    expect(synced.changed).toBe(true);
    expect(synced.totalUpdated).toBe(1);
    expect(synced.totalAdded).toBe(0);
    expect(synced.totalRemoved).toBe(0);
    expect(synced.data.benefits[0]).toMatchObject({
      id: 'ben-user-air-1',
      category: '机票',
      presetBenefitId: 'sample-air-fee',
    });
    expect(synced.data.benefitRecords[recordKey]).toEqual(initial.benefitRecords[recordKey]);

    // Idempotent on second run
    const secondRun = syncAppDataWithPresets(synced.data, airlinePresets, {
      now: '2026-12-15T00:00:00.000Z',
    });
    expect(secondRun.changed).toBe(false);
    expect(secondRun.data).toBe(synced.data);
  });

  it('preserves user personalValue (including 0) when syncing updated preset benefit definitions', () => {
    const updatedPresets: readonly CardPreset[] = [
      {
        id: 'preset-sample-pv',
        name: 'Sample Valuation Card',
        issuer: 'Sample Bank',
        bankGroup: 'amex',
        category: 'travel',
        tagline: 'Synthetic card for personalValue preservation',
        annualFee: 600,
        color: '#334155',
        benefits: [
          {
            id: 'pv-ben-1',
            title: 'Sample Retail Credit (Updated)',
            category: '购物',
            amount: 60,
            currency: 'USD',
            frequency: 'semi-annual',
            notes: 'Updated terms',
          },
          {
            id: 'pv-ben-2',
            title: 'Sample Lounge Perk (Updated)',
            category: '娱乐',
            amount: 100,
            currency: 'USD',
            frequency: 'annual-calendar',
          },
        ],
      },
    ];

    const initial: AppData = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      lastModified: '2026-01-01T00:00:00.000Z',
      cards: [
        {
          id: 'card-pv-sync',
          name: 'Sample Valuation Card',
          issuer: 'Sample Bank',
          nickname: '0000',
          annualFee: 600,
          anniversaryDate: '01-15',
          color: '#334155',
          archived: false,
          createdAt: '2026-01-01T00:00:00.000Z',
          presetId: 'preset-sample-pv',
        },
      ],
      benefits: [
        {
          id: 'ben-pv-sync-1',
          cardId: 'card-pv-sync',
          title: 'Sample Retail Credit',
          category: '购物',
          amount: 50,
          personalValue: 30,
          currency: 'USD',
          frequency: 'semi-annual',
          presetBenefitId: 'pv-ben-1',
        },
        {
          id: 'ben-pv-sync-2',
          cardId: 'card-pv-sync',
          title: 'Sample Lounge Perk',
          category: '娱乐',
          amount: 80,
          personalValue: 0,
          currency: 'USD',
          frequency: 'annual-calendar',
          presetBenefitId: 'pv-ben-2',
        },
      ],
      benefitRecords: {},
      vouchers: [],
    };

    const synced = syncAppDataWithPresets(initial, updatedPresets, {
      now: '2026-12-14T00:00:00.000Z',
    });

    expect(synced.changed).toBe(true);
    expect(synced.totalUpdated).toBe(2);
    expect(synced.data.benefits[0]).toMatchObject({
      id: 'ben-pv-sync-1',
      title: 'Sample Retail Credit (Updated)',
      amount: 60,
      personalValue: 30,
    });
    expect(synced.data.benefits[1]).toMatchObject({
      id: 'ben-pv-sync-2',
      title: 'Sample Lounge Perk (Updated)',
      amount: 100,
      personalValue: 0,
    });
  });
});
