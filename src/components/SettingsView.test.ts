import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StorageLike } from '../storage/localStore';
import {
  GIST_CONFIG_STORAGE_KEY,
  loadGistConfig,
  saveGistConfig,
} from '../sync/gistSync';
import {
  clearInMemoryGoogleToken,
  createGoogleAutoSyncController,
  loadGoogleDriveConfig,
  resetGoogleAutoSyncState,
  saveGoogleDriveConfig,
  setInMemoryGoogleToken,
} from '../sync/googleDriveSync';
import { computeAppDataContentHash, resetSyncLockForTesting } from '../sync/syncCommon';
import { CURRENT_SCHEMA_VERSION, type AppData } from '../types/models';
import { applyBackupImportWithSyncGuard } from './SettingsView';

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

function makeAppData(lastModified: string, cardName: string): AppData {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    lastModified,
    cards: [
      {
        id: 'card-demo-1',
        name: cardName,
        issuer: 'Demo Bank',
        nickname: '0000',
        annualFee: 250,
        anniversaryDate: '05-01',
        color: '#1e293b',
        archived: false,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    benefits: [],
    benefitRecords: {},
    vouchers: [],
  };
}

afterEach(() => {
  clearInMemoryGoogleToken();
  resetGoogleAutoSyncState();
  resetSyncLockForTesting();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('SettingsView JSON backup import sync guard', () => {
  it('resets Drive + Gist sync baselines and disables autoSync BEFORE replaceAppData so imported backups never auto-upload', async () => {
    vi.useFakeTimers();
    const storage = createMemoryStorage();
    const currentCloudData = makeAppData('2026-12-16T10:00:00.000Z', 'Latest Cloud Card');
    const olderBackupData = makeAppData('2026-11-01T08:00:00.000Z', 'Older Backup Card');
    const currentHash = computeAppDataContentHash(currentCloudData);

    saveGoogleDriveConfig(
      {
        fileId: 'file-import-1',
        autoSync: true,
        customClientId: '',
        lastSyncedHash: currentHash,
      },
      storage,
    );
    saveGistConfig(
      {
        token: 'ghp_demo_token',
        gistId: 'gist-import-1',
        lastSyncedHash: currentHash,
      },
      storage,
    );

    const nowMs = 1_700_000_000_000;
    setInMemoryGoogleToken('ya29.demo_import_token', nowMs + 3_600_000);

    let liveData = currentCloudData;
    const fetchSpy = vi.fn<typeof fetch>();
    const controller = createGoogleAutoSyncController({
      debounceMs: 2500,
      getLatestData: () => liveData,
      getLoadStatus: () => 'loaded',
      storage,
      fetchImpl: fetchSpy,
      nowMs: () => nowMs,
    });

    const callOrder: string[] = [];
    const replaceSpy = vi.fn((payload: AppData) => {
      // Confirm sync baselines & autoSync are ALREADY reset before state replacement happens
      expect(loadGoogleDriveConfig(storage).autoSync).toBe(false);
      expect(loadGoogleDriveConfig(storage).lastSyncedHash).toBeUndefined();
      expect(loadGistConfig(storage).lastSyncedHash).toBeUndefined();
      callOrder.push('replaceAppData');
      liveData = payload;
    });

    const guardRes = applyBackupImportWithSyncGuard(olderBackupData, replaceSpy, storage);
    expect(guardRes.disabledDriveAutoSync).toBe(true);
    expect(replaceSpy).toHaveBeenCalledTimes(1);
    expect(callOrder).toEqual(['replaceAppData']);
    expect(storage.getItem(GIST_CONFIG_STORAGE_KEY)).not.toContain('lastSyncedHash');

    // Subsequent auto-sync check after state update MUST NOT schedule or upload the older backup
    expect(controller.scheduleIfDirty()).toBe(false);
    expect(controller.hasPending()).toBe(false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetchSpy).not.toHaveBeenCalled();

    controller.dispose();
  });
});
