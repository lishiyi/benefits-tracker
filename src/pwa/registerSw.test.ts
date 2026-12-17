import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StorageLike } from '../storage/localStore';
import {
  clearInMemoryGoogleToken,
  createGoogleAutoSyncController,
  resetGoogleAutoSyncState,
  saveGoogleDriveConfig,
  setInMemoryGoogleToken,
} from '../sync/googleDriveSync';
import {
  acquireSyncLock,
  computeAppDataContentHash,
  resetSyncLockForTesting,
} from '../sync/syncCommon';
import { CURRENT_SCHEMA_VERSION, type AppData } from '../types/models';
import {
  checkForAppUpdate,
  getAppUpdateState,
  registerAutoReloadBlocker,
  resetAppUpdateStateForTesting,
} from './registerSw';

function createMemoryStorage(): StorageLike {
  const store = new Map<string, string>();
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

function createManifestFetch(buildId: string): typeof fetch {
  return vi.fn<typeof fetch>().mockResolvedValue(
    new Response(
      JSON.stringify({
        buildId,
        builtAt: '2026-12-16T22:00:00.000Z',
        assetHashes: {},
      }),
      {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      },
    ),
  );
}

afterEach(() => {
  resetAppUpdateStateForTesting();
  resetSyncLockForTesting();
  clearInMemoryGoogleToken();
  resetGoogleAutoSyncState();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('registerSw auto-reload sync safety guards', () => {
  it('auto-reloads when idle with no active sync operation or pending auto-push', async () => {
    const reloadSpy = vi.fn();
    const fetchSpy = createManifestFetch('next-build-idle');

    await checkForAppUpdate({
      manual: false,
      allowAutoReload: true,
      isProd: true,
      fetchImpl: fetchSpy,
      reload: reloadSpy,
      nowMs: 1_700_000_000_000,
    });

    expect(reloadSpy).toHaveBeenCalledTimes(1);
    expect(getAppUpdateState().status).not.toBe('ready');
  });

  it('defers auto-reload and degrades to ready when a cloud sync operation is in flight', async () => {
    const releaseLock = acquireSyncLock('gdrive-push');
    expect(releaseLock).not.toBeNull();

    const reloadSpy = vi.fn();
    const fetchSpy = createManifestFetch('next-build-syncing');

    const result = await checkForAppUpdate({
      manual: false,
      allowAutoReload: true,
      isProd: true,
      fetchImpl: fetchSpy,
      reload: reloadSpy,
      nowMs: 1_700_000_000_000,
    });

    expect(reloadSpy).not.toHaveBeenCalled();
    expect(result.status).toBe('ready');
    expect(result.remoteManifest?.buildId).toBe('next-build-syncing');

    releaseLock?.();
  });

  it('defers auto-reload and degrades to ready when a debounced auto-sync push is pending, then allows reload once idle', async () => {
    vi.useFakeTimers();
    const storage = createMemoryStorage();
    const baseData = makeAppData('2026-12-10T09:00:00.000Z', 'Base Card');
    const editedData = makeAppData('2026-12-16T22:05:00.000Z', 'Pending Edit Card');

    saveGoogleDriveConfig(
      {
        fileId: 'file-sw-1',
        autoSync: true,
        customClientId: '',
        lastSyncedHash: computeAppDataContentHash(baseData),
      },
      storage,
    );

    const nowMs = 1_700_000_000_000;
    setInMemoryGoogleToken('ya29.demo_sw_token', nowMs + 3_600_000);

    const driveFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify(baseData), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ id: 'file-sw-1', modifiedTime: '2026-12-16T22:06:00.000Z' }),
          { status: 200 },
        ),
      );

    const controller = createGoogleAutoSyncController({
      debounceMs: 2500,
      getLatestData: () => editedData,
      getLoadStatus: () => 'loaded',
      storage,
      fetchImpl: driveFetch,
      now: () => '2026-12-16T22:06:00.000Z',
      nowMs: () => nowMs,
    });

    const unregister = registerAutoReloadBlocker(() => controller.hasPending());

    // Arm the 2.5s debounced auto-push
    expect(controller.scheduleIfDirty()).toBe(true);
    expect(controller.hasPending()).toBe(true);

    const reloadSpy = vi.fn();
    const blockedResult = await checkForAppUpdate({
      manual: false,
      allowAutoReload: true,
      isProd: true,
      fetchImpl: createManifestFetch('next-build-pending'),
      reload: reloadSpy,
      nowMs,
    });

    expect(reloadSpy).not.toHaveBeenCalled();
    expect(blockedResult.status).toBe('ready');
    expect(blockedResult.remoteManifest?.buildId).toBe('next-build-pending');

    // Let debounced auto-push complete so no pending edits remain
    await vi.advanceTimersByTimeAsync(2500);
    expect(controller.hasPending()).toBe(false);

    // After cooldown expires, foreground resume can safely auto-reload
    await checkForAppUpdate({
      manual: false,
      allowAutoReload: true,
      isProd: true,
      fetchImpl: createManifestFetch('next-build-pending'),
      reload: reloadSpy,
      nowMs: nowMs + 20_000,
    });
    expect(reloadSpy).toHaveBeenCalledTimes(1);

    unregister();
    controller.dispose();
  });
});
