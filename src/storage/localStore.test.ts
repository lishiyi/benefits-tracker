import { describe, expect, it } from 'vitest';
import { buildCardsPortfolio } from '../engine/cardRoiEngine';
import { buildDashboardSnapshot } from '../engine/dashboardEngine';
import { evaluateCardRenewal } from '../engine/renewalEngine';
import { buildVoucherWalletSnapshot } from '../engine/voucherEngine';
import { CURRENT_SCHEMA_VERSION, makeBenefitRecordKey, type AppData } from '../types/models';
import {
  CORRUPT_BACKUP_PREFIX,
  STORAGE_KEY,
  backupCorruptRawData,
  clearAppData,
  createEmptyAppData,
  isValidIsoTimestamp,
  loadAppData,
  loadAppDataWithStatus,
  parseAppDataJson,
  saveAppData,
  type MigrationRegistry,
  type StorageLike,
} from './localStore';
import { serializeAppDataForBackup, validateAppDataBackup } from './backupValidator';

function createMemoryStorage(
  initial: Record<string, string> = {},
): StorageLike & { snapshot(): Record<string, string> } {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return store.size;
    },
    key: (index) => Array.from(store.keys())[index] ?? null,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
    snapshot: () => Object.fromEntries(store.entries()),
  };
}

describe('localStore', () => {
  it('initializes an empty AppData when storage has no entry', () => {
    const storage = createMemoryStorage();
    const result = loadAppDataWithStatus(storage, '2026-12-12T00:00:00.000Z');

    expect(result.status).toBe('empty');
    expect(result.data).toEqual({
      schemaVersion: CURRENT_SCHEMA_VERSION,
      lastModified: '2026-12-12T00:00:00.000Z',
      cards: [],
      benefits: [],
      benefitRecords: {},
      vouchers: [],
    });
  });

  it('persists and reloads valid AppData cleanly', () => {
    const storage = createMemoryStorage();
    const recordKey = makeBenefitRecordKey('benefit-1', '2026-12');
    const sample: AppData = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      lastModified: '2026-12-01T00:00:00.000Z',
      cards: [
        {
          id: 'card-1',
          name: 'Sample Travel Card',
          issuer: 'Example Bank',
          nickname: '0000',
          annualFee: 395,
          anniversaryDate: '03-15',
          color: '#1e293b',
          archived: false,
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      benefits: [
        {
          id: 'benefit-1',
          cardId: 'card-1',
          title: 'Monthly Dining Credit',
          category: 'dining',
          amount: 10,
          currency: 'USD',
          frequency: 'monthly',
        },
      ],
      benefitRecords: {
        [recordKey]: {
          benefitId: 'benefit-1',
          cycleKey: '2026-12',
          usedAmount: 4.5,
          skipped: false,
          updatedAt: '2026-12-10T00:00:00.000Z',
          note: 'Partial redemption test',
        },
      },
      vouchers: [
        {
          id: 'voucher-1',
          cardId: 'card-1',
          title: 'Annual Free Night Certificate',
          type: 'fnc',
          value: 350,
          currency: 'USD',
          expirationDate: '2027-03-14',
          code: 'DEMO-FNC-001',
          status: 'active',
        },
      ],
    };

    const saved = saveAppData(sample, storage, '2026-12-12T12:00:00.000Z');
    expect(saved.ok).toBe(true);
    expect(saved.data.lastModified).toBe('2026-12-12T12:00:00.000Z');

    const loaded = loadAppDataWithStatus(storage);
    expect(loaded.status).toBe('loaded');
    expect(loaded.data).toEqual(saved.data);

    expect(clearAppData(storage)).toBe(true);
    expect(loadAppData(storage).cards).toEqual([]);
  });

  it('recovers safely without throwing on corrupted JSON or invalid shapes', () => {
    const brokenJsonStorage = createMemoryStorage({ [STORAGE_KEY]: '{not valid json' });
    const res1 = loadAppDataWithStatus(brokenJsonStorage, '2026-12-12T00:00:00.000Z');
    expect(res1.status).toBe('recovered');
    expect(res1.data).toEqual(createEmptyAppData('2026-12-12T00:00:00.000Z'));

    const badRootStorage = createMemoryStorage({ [STORAGE_KEY]: JSON.stringify([1, 2, 3]) });
    const res2 = loadAppDataWithStatus(badRootStorage, '2026-12-12T00:00:00.000Z');
    expect(res2.status).toBe('recovered');
    expect(res2.data.cards).toEqual([]);

    const futureSchemaStorage = createMemoryStorage({
      [STORAGE_KEY]: JSON.stringify({
        ...createEmptyAppData('2026-12-12T00:00:00.000Z'),
        schemaVersion: 99,
      }),
    });
    const res3 = loadAppDataWithStatus(futureSchemaStorage, '2026-12-12T00:00:00.000Z');
    expect(res3.status).toBe('future-version');
    expect(res3.detectedSchemaVersion).toBe(99);
  });

  it('backs up corrupt JSON once to cardperk:app-data:corrupt-* before first overwrite and survives quota errors', () => {
    const rawCorrupt = '{broken-json-payload-with-user-data';
    const storage = createMemoryStorage({ [STORAGE_KEY]: rawCorrupt });

    const loaded = loadAppDataWithStatus(storage, '2026-12-12T00:00:00.000Z');
    expect(loaded.status).toBe('recovered');
    expect(loaded.rawPayload).toBe(rawCorrupt);

    // First write must back up the raw corrupt payload before overwriting STORAGE_KEY
    const firstSave = saveAppData(
      createEmptyAppData('2026-12-12T01:00:00.000Z'),
      storage,
      '2026-12-12T01:00:00.000Z',
    );
    expect(firstSave.ok).toBe(true);
    expect(firstSave.backupKey).toBeDefined();
    expect(firstSave.backupKey?.startsWith(CORRUPT_BACKUP_PREFIX)).toBe(true);
    expect(storage.getItem(firstSave.backupKey!)).toBe(rawCorrupt);

    // Repeating backupCorruptRawData with the same raw string deduplicates and never creates a second key
    const dupKey = backupCorruptRawData(rawCorrupt, storage, 9999999999);
    expect(dupKey).toBe(firstSave.backupKey);
    const corruptKeys = Object.keys(storage.snapshot()).filter((k) =>
      k.startsWith(CORRUPT_BACKUP_PREFIX),
    );
    expect(corruptKeys).toHaveLength(1);

    // QuotaExceededError during corrupt backup must never throw
    const quotaStorage: StorageLike = {
      getItem: () => rawCorrupt,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {},
    };
    expect(backupCorruptRawData(rawCorrupt, quotaStorage, 123456)).toBeNull();
  });

  it('strictly refuses to overwrite future-version storage payloads in saveAppData', () => {
    const futureRaw = JSON.stringify({
      ...createEmptyAppData('2026-12-12T00:00:00.000Z'),
      schemaVersion: CURRENT_SCHEMA_VERSION + 1,
      cards: [{ id: 'future-card', name: 'Future Card' }],
    });
    const storage = createMemoryStorage({ [STORAGE_KEY]: futureRaw });

    const loaded = loadAppDataWithStatus(storage, '2026-12-12T00:00:00.000Z');
    expect(loaded.status).toBe('future-version');
    expect(loaded.detectedSchemaVersion).toBe(CURRENT_SCHEMA_VERSION + 1);

    const saveAttempt = saveAppData(
      createEmptyAppData('2026-12-12T02:00:00.000Z'),
      storage,
      '2026-12-12T02:00:00.000Z',
    );
    expect(saveAttempt.ok).toBe(false);
    expect(saveAttempt.blockedReason).toBe('future-version');
    expect(storage.getItem(STORAGE_KEY)).toBe(futureRaw);
  });

  it('preserves legacy cards missing optional fields (nickname/archived) with safe defaults instead of dropping them', () => {
    const legacyPayload = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      lastModified: '2026-01-01T00:00:00.000Z',
      cards: [
        {
          id: 'legacy-card-1',
          name: 'Sample Legacy Card',
          annualFee: 95,
          anniversaryDate: '04-20',
          // missing issuer, nickname, color, archived, createdAt
        },
      ],
      benefits: [
        {
          id: 'legacy-ben-1',
          cardId: 'legacy-card-1',
          title: 'Annual Credit',
          amount: 100,
          frequency: 'annual-calendar',
          personalValue: -50, // malformed optional field should be stripped, not drop benefit
          // missing category, currency
        },
      ],
      benefitRecords: {
        'legacy-ben-1::2026': {
          benefitId: 'legacy-ben-1',
          cycleKey: '2026',
          usedAmount: 50,
          spentDate: '2026-02-30', // invalid optional date stripped cleanly
          // missing skipped, updatedAt
        },
      },
      vouchers: [],
    };

    const result = parseAppDataJson(JSON.stringify(legacyPayload), {
      now: '2026-12-12T00:00:00.000Z',
    });

    expect(result.status).toBe('loaded');
    expect(result.data.cards).toHaveLength(1);
    expect(result.data.cards[0]).toMatchObject({
      id: 'legacy-card-1',
      name: 'Sample Legacy Card',
      issuer: '',
      nickname: '',
      annualFee: 95,
      anniversaryDate: '04-20',
      archived: false,
      createdAt: '2026-12-12T00:00:00.000Z',
    });
    expect(result.data.benefits).toHaveLength(1);
    expect(result.data.benefits[0]).toMatchObject({
      id: 'legacy-ben-1',
      category: '其他',
      currency: 'USD',
    });
    expect(result.data.benefits[0]?.personalValue).toBeUndefined();
    const rec = result.data.benefitRecords['legacy-ben-1::2026'];
    expect(rec).toBeDefined();
    expect(rec?.skipped).toBe(false);
    expect(rec?.spentDate).toBeUndefined();
  });

  it('clears malformed anniversaryDate without dropping the card, quarantines bad voucher expirationDate as recovered, and prevents engine crashes', () => {
    const rawMixed = JSON.stringify({
      schemaVersion: CURRENT_SCHEMA_VERSION,
      lastModified: '2026-12-01T00:00:00.000Z',
      cards: [
        {
          id: 'card-bad-anniv',
          name: 'Sample Card Bad Anniv',
          issuer: 'Demo Bank',
          nickname: '0000',
          annualFee: 395,
          anniversaryDate: '02-30',
          color: '#1e293b',
          archived: false,
          createdAt: '2026-01-01T00:00:00.000Z',
          renewalReviews: [
            {
              id: 'rev-good',
              cycleYear: 2026,
              anniversaryDate: '2026-03-15',
              annualFee: 395,
              decision: 'keep',
            },
            {
              id: 'rev-bad-date',
              cycleYear: 2025,
              anniversaryDate: '2025-02-30',
              annualFee: 395,
              decision: 'keep',
            },
          ],
        },
      ],
      benefits: [
        {
          id: 'ben-cardmember',
          cardId: 'card-bad-anniv',
          title: 'Cardmember Year Credit',
          category: '旅行',
          amount: 300,
          currency: 'USD',
          frequency: 'annual-cardmember',
        },
      ],
      benefitRecords: {},
      vouchers: [
        {
          id: 'vch-bad-date',
          cardId: 'card-bad-anniv',
          title: 'Corrupted FNC',
          type: 'fnc',
          value: 350,
          currency: 'USD',
          expirationDate: '2026-02-30',
          status: 'active',
        },
        {
          id: 'vch-good-date',
          cardId: 'card-bad-anniv',
          title: 'Valid Coupon',
          type: 'coupon',
          value: 50,
          currency: 'USD',
          expirationDate: '2027-01-15',
          status: 'active',
        },
      ],
    });

    const storage = createMemoryStorage({ [STORAGE_KEY]: rawMixed });
    const loaded = loadAppDataWithStatus(storage, '2026-12-12T00:00:00.000Z');

    // Dropping invalid voucher + invalid renewal review triggers recovered status
    expect(loaded.status).toBe('recovered');
    expect(loaded.droppedCount).toBe(2);

    // Card is preserved with cleared anniversaryDate and only the valid renewal review
    expect(loaded.data.cards).toHaveLength(1);
    expect(loaded.data.cards[0]?.anniversaryDate).toBe('');
    expect(loaded.data.cards[0]?.renewalReviews).toHaveLength(1);
    expect(loaded.data.cards[0]?.renewalReviews?.[0]?.id).toBe('rev-good');

    // Only the valid voucher survives
    expect(loaded.data.vouchers.map((v) => v.id)).toEqual(['vch-good-date']);

    // Downstream engines MUST NOT throw (zero white-screen crash)
    expect(() => buildDashboardSnapshot(loaded.data, '2026-12-12')).not.toThrow();
    expect(() => buildCardsPortfolio(loaded.data, '2026-12-12')).not.toThrow();
    expect(() => buildVoucherWalletSnapshot(loaded.data, '2026-12-12')).not.toThrow();
    expect(evaluateCardRenewal(loaded.data.cards[0]!, loaded.data, '2026-12-12')).toBeNull();

    // First write backs up the pre-sanitized raw payload before persisting cleaned state
    const saved = saveAppData(loaded.data, storage, '2026-12-12T01:00:00.000Z');
    expect(saved.ok).toBe(true);
    expect(saved.backupKey?.startsWith(CORRUPT_BACKUP_PREFIX)).toBe(true);
    expect(storage.getItem(saved.backupKey!)).toBe(rawMixed);
  });

  it('runs sequential schema migrations when a newer targetVersion is configured', () => {
    const v1Payload = JSON.stringify(createEmptyAppData('2026-01-01T00:00:00.000Z'));
    const migrations: MigrationRegistry = {
      1: (data) => ({
        ...data,
        schemaVersion: 2,
        lastModified: '2026-06-01T00:00:00.000Z',
      }),
    };

    const result = parseAppDataJson(v1Payload, {
      migrations,
      targetVersion: 2,
    });

    expect(result.status).toBe('migrated');
    expect(result.data.lastModified).toBe('2026-06-01T00:00:00.000Z');
  });

  it('handles storage read/write exceptions gracefully', () => {
    const throwingStorage: StorageLike = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };

    const loaded = loadAppDataWithStatus(throwingStorage);
    expect(loaded.status).toBe('recovered');
    expect(loaded.error).toContain('SecurityError');

    const saved = saveAppData(createEmptyAppData(), throwingStorage);
    expect(saved.ok).toBe(false);
    expect(saved.error).toContain('QuotaExceededError');
  });

  it('sanitizes non-ISO lastModified values to fallbackNow so exported backups always pass validation', () => {
    expect(isValidIsoTimestamp('2026-12-12T08:00:00.000Z')).toBe(true);
    expect(isValidIsoTimestamp('2026-12-12T08:00:00+08:00')).toBe(true);
    expect(isValidIsoTimestamp('invalid-date')).toBe(false);
    expect(isValidIsoTimestamp('2026/12/01')).toBe(false);
    expect(isValidIsoTimestamp('2026-02-30T00:00:00.000Z')).toBe(false);

    const fallbackNow = '2026-12-16T10:00:00.000Z';
    for (const dirtyTimestamp of ['invalid-date', '2026/12/01', '2026-02-30T00:00:00.000Z']) {
      const raw = JSON.stringify({
        ...createEmptyAppData(fallbackNow),
        lastModified: dirtyTimestamp,
      });

      const parsed = parseAppDataJson(raw, { now: fallbackNow });
      expect(parsed.status).toBe('loaded');
      expect(parsed.data.lastModified).toBe(fallbackNow);

      const exported = serializeAppDataForBackup(parsed.data);
      const validated = validateAppDataBackup(exported);
      expect(validated.ok).toBe(true);
      if (validated.ok) {
        expect(validated.data.lastModified).toBe(fallbackNow);
      }
    }
  });
});
