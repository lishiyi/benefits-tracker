import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, makeBenefitRecordKey, type AppData } from '../types/models';
import {
  STORAGE_KEY,
  clearAppData,
  createEmptyAppData,
  loadAppData,
  loadAppDataWithStatus,
  parseAppDataJson,
  saveAppData,
  type MigrationRegistry,
  type StorageLike,
} from './localStore';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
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
    expect(res3.status).toBe('recovered');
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
});
