import { describe, expect, it } from 'vitest';
import type { CardPreset } from '../data/cardPresets';
import {
  CURRENT_SCHEMA_VERSION,
  makeBenefitRecordKey,
  type AppData,
} from '../types/models';
import { computeAppDataContentHash } from '../sync/syncCommon';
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
          presetSyncedSnapshot: {
            title: '年度航司杂费报销',
            category: '旅行',
            amount: 200,
            currency: 'USD',
            frequency: 'annual-calendar',
          },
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
          presetSyncedSnapshot: {
            title: 'Sample Retail Credit',
            category: '购物',
            amount: 50,
            currency: 'USD',
            frequency: 'semi-annual',
          },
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
          presetSyncedSnapshot: {
            title: 'Sample Lounge Perk',
            category: '娱乐',
            amount: 80,
            currency: 'USD',
            frequency: 'annual-calendar',
          },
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

  it('never overwrites user-edited notes, amount, or frequency on synced preset benefits while syncing non-edited fields', () => {
    const presetsV2: readonly CardPreset[] = [
      {
        id: 'preset-sample-protect',
        name: 'Sample Protect Card',
        issuer: 'Sample Bank',
        bankGroup: 'amex',
        category: 'travel',
        tagline: 'Synthetic card for user-edit protection',
        annualFee: 500,
        color: '#334155',
        benefits: [
          {
            id: 'protect-ben-1',
            title: 'Airline Fee Credit',
            category: '机票', // template upgraded 旅行 -> 机票
            amount: 250, // template changed 200 -> 250
            currency: 'USD',
            frequency: 'semi-annual', // template changed annual-calendar -> semi-annual
            notes: 'Template v2 note',
          },
        ],
      },
    ];

    const initial: AppData = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      lastModified: '2026-01-01T00:00:00.000Z',
      cards: [
        {
          id: 'card-protect',
          name: 'Sample Protect Card',
          issuer: 'Sample Bank',
          nickname: '0000',
          annualFee: 500,
          anniversaryDate: '03-15',
          color: '#334155',
          archived: false,
          createdAt: '2026-01-01T00:00:00.000Z',
          presetId: 'preset-sample-protect',
        },
      ],
      benefits: [
        {
          id: 'ben-protect-1',
          cardId: 'card-protect',
          title: 'Airline Fee Credit',
          category: '旅行',
          amount: 180, // user edited amount
          currency: 'USD',
          frequency: 'annual-cardmember', // user edited frequency
          notes: 'My personal reminder for flight credit',
          presetBenefitId: 'protect-ben-1',
          presetNotes: 'Template v1 note',
          userEditedFields: ['amount', 'frequency', 'notes'],
          presetSyncedSnapshot: {
            title: 'Airline Fee Credit',
            category: '旅行',
            amount: 200,
            currency: 'USD',
            frequency: 'annual-calendar',
            notes: 'Template v1 note',
          },
        },
      ],
      benefitRecords: {},
      vouchers: [],
    };

    const synced = syncAppDataWithPresets(initial, presetsV2, {
      now: '2026-12-14T00:00:00.000Z',
    });

    const merged = synced.data.benefits[0];
    expect(synced.changed).toBe(true);
    expect(merged?.notes).toBe('My personal reminder for flight credit');
    expect(merged?.presetNotes).toBe('Template v2 note');
    expect(merged?.amount).toBe(180);
    expect(merged?.frequency).toBe('annual-cardmember');
    // Unedited field whose template value changed still updates cleanly
    expect(merged?.category).toBe('机票');
    expect(merged?.presetSyncedSnapshot?.amount).toBe(250);
  });

  it('protects diverged frequency on legacy pre-snapshot benefits so cycleKey and redemption records are preserved', () => {
    const presets: readonly CardPreset[] = [
      {
        id: 'preset-legacy-freq',
        name: 'Sample Legacy Freq Card',
        issuer: 'Sample Bank',
        bankGroup: 'chase',
        category: 'travel',
        tagline: 'Synthetic legacy card',
        annualFee: 300,
        color: '#0f172a',
        benefits: [
          {
            id: 'legacy-travel-credit',
            title: 'Annual Travel Credit',
            category: '旅行',
            amount: 300,
            currency: 'USD',
            frequency: 'annual-calendar',
            notes: 'Template travel rule',
          },
        ],
      },
    ];

    const recordKey = makeBenefitRecordKey('ben-legacy-1', 'CM-2026-03-15');
    const initial: AppData = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      lastModified: '2026-01-01T00:00:00.000Z',
      cards: [
        {
          id: 'card-legacy-freq',
          name: 'Sample Legacy Freq Card',
          issuer: 'Sample Bank',
          nickname: '0000',
          annualFee: 300,
          anniversaryDate: '03-15',
          color: '#0f172a',
          archived: false,
          createdAt: '2026-01-01T00:00:00.000Z',
          presetId: 'preset-legacy-freq',
        },
      ],
      benefits: [
        {
          id: 'ben-legacy-1',
          cardId: 'card-legacy-freq',
          title: 'Annual Travel Credit',
          category: '旅行',
          amount: 300,
          currency: 'USD',
          frequency: 'annual-cardmember', // user customized frequency before snapshot metadata existed
          notes: 'User handwritten note',
          presetBenefitId: 'legacy-travel-credit',
        },
      ],
      benefitRecords: {
        [recordKey]: {
          benefitId: 'ben-legacy-1',
          cycleKey: 'CM-2026-03-15',
          usedAmount: 150,
          skipped: false,
          updatedAt: '2026-05-01T00:00:00.000Z',
        },
      },
      vouchers: [],
    };

    const synced = syncAppDataWithPresets(initial, presets, {
      now: '2026-12-14T00:00:00.000Z',
    });

    const merged = synced.data.benefits[0];
    expect(merged?.frequency).toBe('annual-cardmember');
    expect(merged?.notes).toBe('User handwritten note');
    expect(merged?.presetNotes).toBe('Template travel rule');
    expect(synced.data.benefitRecords[recordKey]?.usedAmount).toBe(150);
  });

  it('does not hijack custom same-title benefits via title fallback or retire them by title', () => {
    const initial: AppData = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      lastModified: '2026-01-01T00:00:00.000Z',
      cards: [
        {
          id: 'card-custom-collision',
          name: 'Sample Travel Card',
          issuer: 'Sample Bank',
          nickname: '0000',
          annualFee: 500,
          anniversaryDate: '03-15',
          color: '#334155',
          archived: false,
          createdAt: '2026-01-01T00:00:00.000Z',
          presetId: 'preset-sample-travel',
          dismissedPresetBenefitIds: ['sample-hotel'],
        },
      ],
      benefits: [
        {
          id: 'ben-custom-same-title',
          cardId: 'card-custom-collision',
          title: 'New Dining Credit', // exact same title as preset sample-dining
          category: '餐饮',
          amount: 99,
          currency: 'USD',
          frequency: 'quarterly',
          notes: 'My custom dining tracker',
          isCustom: true,
        },
        {
          id: 'ben-custom-retired-title',
          cardId: 'card-custom-collision',
          title: 'Retired Shopping Credit', // exact same title as retiredBenefitTitles
          category: '购物',
          amount: 40,
          currency: 'USD',
          frequency: 'monthly',
          isCustom: true,
        },
      ],
      benefitRecords: {},
      vouchers: [],
    };

    const synced = syncAppDataWithPresets(initial, SAMPLE_PRESETS, {
      now: '2026-12-14T00:00:00.000Z',
      createBenefitId: (_cardId, presetBenefitId) => `ben-added-${presetBenefitId}`,
    });

    // User's custom same-title benefit remains untouched and unlinked
    const customDining = synced.data.benefits.find((b) => b.id === 'ben-custom-same-title');
    expect(customDining).toMatchObject({
      id: 'ben-custom-same-title',
      amount: 99,
      frequency: 'quarterly',
      notes: 'My custom dining tracker',
      isCustom: true,
    });
    expect(customDining?.presetBenefitId).toBeUndefined();

    // User's custom benefit matching a retired title is NOT deleted
    expect(synced.data.benefits.find((b) => b.id === 'ben-custom-retired-title')).toBeDefined();

    // Template's own dining credit is added cleanly as a separate preset-linked benefit
    const presetDining = synced.data.benefits.find((b) => b.presetBenefitId === 'sample-dining');
    expect(presetDining?.id).toBe('ben-added-sample-dining');
  });

  it('generates identical deterministic benefit IDs and canonical content hashes across independent devices, with deterministic collision fallback', () => {
    const deviceAInput = makeBaseAppData();
    const deviceBInput = structuredClone(deviceAInput);

    const syncA = syncAppDataWithPresets(deviceAInput, SAMPLE_PRESETS, {
      now: '2026-12-16T00:00:00.000Z',
    });
    const syncB = syncAppDataWithPresets(deviceBInput, SAMPLE_PRESETS, {
      now: '2026-12-16T00:00:00.000Z',
    });

    const addedA = syncA.data.benefits.find((b) => b.presetBenefitId === 'sample-dining');
    const addedB = syncB.data.benefits.find((b) => b.presetBenefitId === 'sample-dining');
    expect(addedA?.id).toBe('ben-card-1-sample-dining');
    expect(addedB?.id).toBe('ben-card-1-sample-dining');
    expect(computeAppDataContentHash(syncA.data)).toBe(computeAppDataContentHash(syncB.data));

    // Existing benefit IDs must remain untouched
    expect(syncA.data.benefits.find((b) => b.id === 'ben-existing-hotel')).toBeDefined();

    // Deterministic collision fallback when target ID is already occupied
    const collisionInput = makeBaseAppData();
    collisionInput.benefits.push({
      id: 'ben-card-1-sample-dining',
      cardId: 'card-1',
      title: 'Pre-existing Custom Benefit With Colliding ID',
      category: '其他',
      amount: 10,
      currency: 'USD',
      frequency: 'monthly',
      isCustom: true,
    });
    const collisionSyncA = syncAppDataWithPresets(collisionInput, SAMPLE_PRESETS, {
      now: '2026-12-16T00:00:00.000Z',
    });
    const collisionSyncB = syncAppDataWithPresets(structuredClone(collisionInput), SAMPLE_PRESETS, {
      now: '2026-12-16T00:00:00.000Z',
    });
    const addedAfterCollisionA = collisionSyncA.data.benefits.find(
      (b) => b.presetBenefitId === 'sample-dining',
    );
    const addedAfterCollisionB = collisionSyncB.data.benefits.find(
      (b) => b.presetBenefitId === 'sample-dining',
    );
    expect(addedAfterCollisionA?.id).toBe('ben-card-1-sample-dining-2');
    expect(addedAfterCollisionB?.id).toBe('ben-card-1-sample-dining-2');
    expect(
      collisionSyncA.data.benefits.find((b) => b.id === 'ben-card-1-sample-dining')?.isCustom,
    ).toBe(true);
    expect(computeAppDataContentHash(collisionSyncA.data)).toBe(
      computeAppDataContentHash(collisionSyncB.data),
    );
  });

  it('preserves user-customized core fields on legacy snapshotless benefits during initial backfill and subsequent template upgrades', () => {
    const presetsV1: readonly CardPreset[] = [
      {
        id: 'preset-legacy-snapshotless',
        name: 'Sample Legacy Card',
        issuer: 'Sample Bank',
        bankGroup: 'amex',
        category: 'travel',
        tagline: 'Synthetic card for legacy snapshot backfill',
        annualFee: 500,
        color: '#334155',
        benefits: [
          {
            id: 'legacy-hotel-credit',
            title: 'Annual Hotel Credit',
            category: '酒店',
            amount: 200,
            currency: 'USD',
            frequency: 'annual-calendar',
            notes: 'Template v1 note',
          },
          {
            id: 'legacy-dining-credit',
            title: 'Monthly Dining Credit',
            category: '餐饮',
            amount: 20,
            currency: 'USD',
            frequency: 'monthly',
          },
        ],
      },
    ];

    const initial: AppData = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      lastModified: '2026-01-01T00:00:00.000Z',
      cards: [
        {
          id: 'card-legacy-1',
          name: 'Sample Legacy Card',
          issuer: 'Sample Bank',
          nickname: '0000',
          annualFee: 500,
          anniversaryDate: '03-15',
          color: '#334155',
          archived: false,
          createdAt: '2025-01-01T00:00:00.000Z',
          presetId: 'preset-legacy-snapshotless',
        },
      ],
      benefits: [
        {
          id: 'ben-legacy-hotel',
          cardId: 'card-legacy-1',
          title: 'My Custom Hotel Title', // user customized title before snapshot existed
          category: '酒店', // untouched (matches v1)
          amount: 150, // user customized amount before snapshot existed
          currency: 'USD',
          frequency: 'annual-calendar',
          presetBenefitId: 'legacy-hotel-credit',
        },
        {
          id: 'ben-legacy-dining',
          cardId: 'card-legacy-1',
          title: 'Monthly Dining Credit', // untouched (matches v1)
          category: '娱乐', // user customized category before snapshot existed
          amount: 20, // untouched (matches v1)
          currency: 'USD',
          frequency: 'monthly',
          presetBenefitId: 'legacy-dining-credit',
        },
      ],
      benefitRecords: {},
      vouchers: [],
    };

    // First sync against v1: must NOT overwrite user's customized title/amount/category,
    // only backfill presetSyncedSnapshot, presetNotes, and inferred userEditedFields.
    const firstSync = syncAppDataWithPresets(initial, presetsV1, {
      now: '2026-12-16T00:00:00.000Z',
    });
    expect(firstSync.changed).toBe(false);
    expect(firstSync.data.lastModified).toBe('2026-01-01T00:00:00.000Z');

    const hotelAfterV1 = firstSync.data.benefits.find((b) => b.id === 'ben-legacy-hotel');
    expect(hotelAfterV1).toMatchObject({
      title: 'My Custom Hotel Title',
      category: '酒店',
      amount: 150,
      presetNotes: 'Template v1 note',
      presetSyncedSnapshot: {
        title: 'Annual Hotel Credit',
        category: '酒店',
        amount: 200,
        currency: 'USD',
        frequency: 'annual-calendar',
        notes: 'Template v1 note',
      },
    });
    expect(hotelAfterV1?.userEditedFields).toEqual(expect.arrayContaining(['title', 'amount']));
    expect(hotelAfterV1?.userEditedFields).not.toContain('category');

    const diningAfterV1 = firstSync.data.benefits.find((b) => b.id === 'ben-legacy-dining');
    expect(diningAfterV1?.category).toBe('娱乐');
    expect(diningAfterV1?.userEditedFields).toEqual(['category']);

    // Second sync against upgraded template v2:
    // Customized fields (hotel title/amount, dining category) must STAY untouched,
    // while untouched fields (hotel category, dining amount) update cleanly.
    const presetsV2: readonly CardPreset[] = [
      {
        ...presetsV1[0]!,
        benefits: [
          {
            id: 'legacy-hotel-credit',
            title: 'Upgraded Hotel Credit v2',
            category: '旅行', // changed from 酒店 -> 旅行 (untouched by user -> should update)
            amount: 300, // changed from 200 -> 300 (customized by user -> must NOT overwrite)
            currency: 'USD',
            frequency: 'annual-calendar',
            notes: 'Template v2 note',
          },
          {
            id: 'legacy-dining-credit',
            title: 'Monthly Dining Credit',
            category: '其他', // changed from 餐饮 -> 其他 (customized by user -> must NOT overwrite)
            amount: 35, // changed from 20 -> 35 (untouched by user -> should update)
            currency: 'USD',
            frequency: 'monthly',
          },
        ],
      },
    ];

    const secondSync = syncAppDataWithPresets(firstSync.data, presetsV2, {
      now: '2026-12-17T00:00:00.000Z',
    });
    expect(secondSync.changed).toBe(true);
    expect(secondSync.totalUpdated).toBe(2);

    const hotelAfterV2 = secondSync.data.benefits.find((b) => b.id === 'ben-legacy-hotel');
    expect(hotelAfterV2).toMatchObject({
      title: 'My Custom Hotel Title',
      amount: 150,
      category: '旅行',
      presetNotes: 'Template v2 note',
    });

    const diningAfterV2 = secondSync.data.benefits.find((b) => b.id === 'ben-legacy-dining');
    expect(diningAfterV2).toMatchObject({
      title: 'Monthly Dining Credit',
      category: '娱乐',
      amount: 35,
    });
  });
});
