import { afterEach, describe, expect, it, vi } from 'vitest';
import { serializeAppDataForBackup } from '../storage/backupValidator';
import { STORAGE_KEY, type StorageLike } from '../storage/localStore';
import { CURRENT_SCHEMA_VERSION, type AppData } from '../types/models';
import {
  GIST_CONFIG_STORAGE_KEY,
  GIST_DATA_FILENAME,
  clearGistConfig,
  createPrivateGist,
  evaluateSyncConflict,
  loadGistConfig,
  pullFromGist,
  pushToGist,
  saveGistConfig,
} from './gistSync';
import {
  createEmptyGoogleDriveConfig,
  loadGoogleDriveConfig,
  pushToGoogleDrive,
  saveGoogleDriveConfig,
} from './googleDriveSync';
import { computeAppDataContentHash, resetSyncLockForTesting } from './syncCommon';
import { applyCrossProviderPullGuard } from './syncCoordinator';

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

function makeAppData(lastModified: string, cardName?: string): AppData {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    lastModified,
    cards: cardName
      ? [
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
        ]
      : [],
    benefits: [],
    benefitRecords: {},
    vouchers: [],
  };
}

function createJsonResponse(body: unknown, status: number = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  resetSyncLockForTesting();
  vi.restoreAllMocks();
});

describe('gistSync credential isolation & lastSyncedHash persistence', () => {
  it('stores token, gistId, and lastSyncedHash under an isolated key separate from AppData and supports legacy configs', () => {
    const storage = createMemoryStorage();
    saveGistConfig(
      {
        token: '  ghp_synthetic_token  ',
        gistId: '  abc123gist  ',
        lastSyncedAt: '2026-12-12T10:00:00.000Z',
        lastSyncedDirection: 'push',
        lastSyncedHash: '  0123456789abcdef  ',
      },
      storage,
    );

    expect(storage.getItem(STORAGE_KEY)).toBeNull();
    expect(storage.getItem(GIST_CONFIG_STORAGE_KEY)).not.toBeNull();

    const loaded = loadGistConfig(storage);
    expect(loaded).toEqual({
      token: 'ghp_synthetic_token',
      gistId: 'abc123gist',
      lastSyncedAt: '2026-12-12T10:00:00.000Z',
      lastSyncedDirection: 'push',
      lastSyncedHash: '0123456789abcdef',
    });

    // Backward compatibility: legacy stored JSON without lastSyncedHash loads cleanly
    const legacyStorage = createMemoryStorage({
      [GIST_CONFIG_STORAGE_KEY]: JSON.stringify({
        token: 'ghp_legacy',
        gistId: 'legacy-id',
        lastSyncedAt: '2026-12-01T00:00:00.000Z',
      }),
    });
    expect(loadGistConfig(legacyStorage)).toEqual({
      token: 'ghp_legacy',
      gistId: 'legacy-id',
      lastSyncedAt: '2026-12-01T00:00:00.000Z',
      lastSyncedDirection: undefined,
    });

    expect(clearGistConfig(storage)).toBe(true);
    expect(loadGistConfig(storage)).toEqual({ token: '', gistId: '' });
  });
});

describe('evaluateSyncConflict', () => {
  it('allows push when only local changed from baseline and flags conflict when remote is newer or baseline is absent', () => {
    const older = makeAppData('2026-12-10T10:00:00.000Z', 'Old Card');
    const newer = makeAppData('2026-12-12T10:00:00.000Z', 'New Card');

    // With matching baseline, only local changed -> safe push
    const safePush = evaluateSyncConflict('push', newer, older, {
      lastSyncedHash: computeAppDataContentHash(older),
    });
    expect(safePush.hasConflict).toBe(false);
    expect(safePush.inSync).toBe(false);

    // Without baseline and both non-empty -> uninitialized-divergence conflict
    const noBaselinePush = evaluateSyncConflict('push', newer, older);
    expect(noBaselinePush.hasConflict).toBe(true);
    expect(noBaselinePush.reason).toBe('uninitialized-divergence');

    const conflictPush = evaluateSyncConflict('push', older, newer);
    expect(conflictPush.hasConflict).toBe(true);
    expect(conflictPush.reason).toBe('remote-newer');
  });

  it('allows pull onto empty local device without baseline and flags local-newer when non-empty local is newer', () => {
    const older = makeAppData('2026-12-10T10:00:00.000Z', 'Remote Card');
    const newerEmpty = makeAppData('2026-12-12T10:00:00.000Z');
    const newerLocal = makeAppData('2026-12-12T10:00:00.000Z', 'Newer Local Card');

    const safePull = evaluateSyncConflict('pull', older, newerEmpty);
    expect(safePull.hasConflict).toBe(false);
    expect(safePull.inSync).toBe(false);

    // Fresh/empty local device pulling older cloud backup without baseline must succeed cleanly
    const freshDevicePull = evaluateSyncConflict('pull', newerEmpty, older);
    expect(freshDevicePull.hasConflict).toBe(false);
    expect(freshDevicePull.inSync).toBe(false);
    expect(freshDevicePull.isLocalEmpty).toBe(true);
    expect(freshDevicePull.isRemoteEmpty).toBe(false);

    // Non-empty local data that is newer than remote must still flag local-newer conflict
    const conflictPull = evaluateSyncConflict('pull', newerLocal, older);
    expect(conflictPull.hasConflict).toBe(true);
    expect(conflictPull.reason).toBe('local-newer');
    expect(conflictPull.isLocalEmpty).toBe(false);
    expect(conflictPull.isRemoteEmpty).toBe(false);
  });

  it('detects identical in-sync state vs diverged content with identical timestamps', () => {
    const ts = '2026-12-12T12:00:00.000Z';
    const sideA = makeAppData(ts, 'Sample Card A');
    const sideASame = makeAppData(ts, 'Sample Card A');
    const sideBDiff = makeAppData(ts, 'Sample Card B');

    const inSyncResult = evaluateSyncConflict('push', sideA, sideASame);
    expect(inSyncResult.hasConflict).toBe(false);
    expect(inSyncResult.inSync).toBe(true);

    const divergedResult = evaluateSyncConflict('pull', sideA, sideBDiff);
    expect(divergedResult.hasConflict).toBe(true);
    expect(divergedResult.reason).toBe('diverged-same-timestamp');
  });

  it('flags conflict when either timestamp is invalid', () => {
    const bad = makeAppData('not-a-timestamp', 'Card');
    const good = makeAppData('2026-12-12T12:00:00.000Z', 'Card');

    const result = evaluateSyncConflict('push', bad, good);
    expect(result.hasConflict).toBe(true);
    expect(result.reason).toBe('invalid-timestamp');
  });
});

describe('gistSync API operations (mocked fetch)', () => {
  it('creates a private Gist without leaking credentials inside the payload', async () => {
    const localData = makeAppData('2026-12-12T12:00:00.000Z', 'Sample Travel Card');
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      createJsonResponse({
        id: 'new-private-gist-id',
        html_url: 'https://gist.github.com/new-private-gist-id',
      }),
    );

    const result = await createPrivateGist('ghp_fake_secret_token', localData, {
      fetchImpl: mockFetch,
      now: '2026-12-12T12:05:00.000Z',
    });

    expect(result).toEqual({
      ok: true,
      gistId: 'new-private-gist-id',
      htmlUrl: 'https://gist.github.com/new-private-gist-id',
      syncedAt: '2026-12-12T12:05:00.000Z',
      contentHash: computeAppDataContentHash(localData),
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0]!;
    expect(url).toBe('https://api.github.com/gists');
    expect(init?.method).toBe('POST');

    const sentBody = JSON.parse(String(init?.body)) as {
      public: boolean;
      files: Record<string, { content: string }>;
    };
    expect(sentBody.public).toBe(false);
    expect(sentBody.files[GIST_DATA_FILENAME]?.content).toBeDefined();
    expect(sentBody.files[GIST_DATA_FILENAME]?.content).not.toContain('ghp_fake_secret_token');
  });

  it('blocks push when remote Gist has newer lastModified and never sends PATCH', async () => {
    const localOlder = makeAppData('2026-12-10T09:00:00.000Z', 'Local Older Card');
    const remoteNewer = makeAppData('2026-12-12T09:00:00.000Z', 'Remote Newer Card');

    const mockFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      createJsonResponse({
        id: 'gist-123',
        files: {
          [GIST_DATA_FILENAME]: {
            content: serializeAppDataForBackup(remoteNewer),
          },
        },
      }),
    );

    const result = await pushToGist({ token: 'ghp_demo', gistId: 'gist-123' }, localOlder, {
      fetchImpl: mockFetch,
    });

    expect(result.status).toBe('conflict');
    if (result.status === 'conflict') {
      expect(result.conflict.reason).toBe('remote-newer');
      expect(result.remoteData).toEqual(remoteNewer);
    }
    // Only the initial GET was called; PATCH was strictly prevented.
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch.mock.calls[0]?.[1]?.method).toBe('GET');
  });

  it('pushes safely when local is newer, and supports forced overwrite when explicitly chosen', async () => {
    const localNewer = makeAppData('2026-12-12T15:00:00.000Z', 'Local Newer Card');
    const remoteOlder = makeAppData('2026-12-10T09:00:00.000Z', 'Remote Older Card');

    const mockFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        createJsonResponse({
          id: 'gist-123',
          files: {
            [GIST_DATA_FILENAME]: {
              content: serializeAppDataForBackup(remoteOlder),
            },
          },
        }),
      )
      .mockResolvedValueOnce(
        createJsonResponse({
          id: 'gist-123',
          html_url: 'https://gist.github.com/gist-123',
        }),
      );

    const storage = createMemoryStorage();
    const result = await pushToGist(
      {
        token: 'ghp_demo',
        gistId: 'gist-123',
        lastSyncedHash: computeAppDataContentHash(remoteOlder),
      },
      localNewer,
      {
        fetchImpl: mockFetch,
        storage,
        now: '2026-12-12T15:01:00.000Z',
      },
    );

    expect(result.status).toBe('pushed');
    expect(loadGistConfig(storage).lastSyncedHash).toBe(computeAppDataContentHash(localNewer));
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch.mock.calls[0]?.[1]?.method).toBe('GET');
    expect(mockFetch.mock.calls[1]?.[1]?.method).toBe('PATCH');

    // Explicit force push skips GET conflict check and calls PATCH directly.
    const forceFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      createJsonResponse({ id: 'gist-123' }),
    );
    const forced = await pushToGist({ token: 'ghp_demo', gistId: 'gist-123' }, remoteOlder, {
      fetchImpl: forceFetch,
      force: true,
      now: '2026-12-12T15:05:00.000Z',
    });
    expect(forced.status).toBe('pushed');
    expect(forceFetch).toHaveBeenCalledTimes(1);
    expect(forceFetch.mock.calls[0]?.[1]?.method).toBe('PATCH');
  });

  it('pulls newer remote data, blocks when local is newer, and rejects corrupted remote JSON', async () => {
    const localOlder = makeAppData('2026-12-10T09:00:00.000Z', 'Old Local');
    const remoteNewer = makeAppData('2026-12-12T11:00:00.000Z', 'Fresh Remote');

    // 1. Safe pull
    const pullFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      createJsonResponse({
        id: 'gist-123',
        files: {
          [GIST_DATA_FILENAME]: {
            content: serializeAppDataForBackup(remoteNewer),
          },
        },
      }),
    );
    const pullStorage = createMemoryStorage();
    const pulled = await pullFromGist(
      {
        token: 'ghp_demo',
        gistId: 'gist-123',
        lastSyncedHash: computeAppDataContentHash(localOlder),
      },
      localOlder,
      {
        fetchImpl: pullFetch,
        storage: pullStorage,
        now: '2026-12-12T11:05:00.000Z',
      },
    );
    expect(pulled.status).toBe('pulled');
    if (pulled.status === 'pulled') {
      expect(pulled.data).toEqual(remoteNewer);
      expect(pulled.contentHash).toBe(computeAppDataContentHash(remoteNewer));
    }
    expect(loadGistConfig(pullStorage).lastSyncedHash).toBe(computeAppDataContentHash(remoteNewer));

    // 2. Conflict when local is newer than remote
    const conflictFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      createJsonResponse({
        id: 'gist-123',
        files: {
          [GIST_DATA_FILENAME]: {
            content: serializeAppDataForBackup(localOlder),
          },
        },
      }),
    );
    const conflictRes = await pullFromGist({ token: 'ghp_demo', gistId: 'gist-123' }, remoteNewer, {
      fetchImpl: conflictFetch,
    });
    expect(conflictRes.status).toBe('conflict');
    if (conflictRes.status === 'conflict') {
      expect(conflictRes.conflict.reason).toBe('local-newer');
    }

    // 3. Corrupted remote file fails strict validation safely
    const corruptFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      createJsonResponse({
        id: 'gist-123',
        files: {
          [GIST_DATA_FILENAME]: {
            content: '{"schemaVersion": 999, "cards": "broken"}',
          },
        },
      }),
    );
    const corruptRes = await pullFromGist({ token: 'ghp_demo', gistId: 'gist-123' }, localOlder, {
      fetchImpl: corruptFetch,
    });
    expect(corruptRes.status).toBe('error');
    if (corruptRes.status === 'error') {
      expect(corruptRes.error).toContain('校验失败');
    }
  });

  it('fetches raw_url when remote Gist file is truncated and maps 401 errors clearly', async () => {
    const localOlder = makeAppData('2026-12-10T09:00:00.000Z');
    const remoteLarge = makeAppData('2026-12-12T14:00:00.000Z', 'Large Remote Card');

    const truncatedFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        createJsonResponse({
          id: 'gist-big',
          files: {
            [GIST_DATA_FILENAME]: {
              truncated: true,
              raw_url: 'https://gist.githubusercontent.com/raw/cardperk-data.json',
              content: '{"partial',
            },
          },
        }),
      )
      .mockResolvedValueOnce(
        new Response(serializeAppDataForBackup(remoteLarge), { status: 200 }),
      );

    const res = await pullFromGist({ token: 'ghp_demo', gistId: 'gist-big' }, localOlder, {
      fetchImpl: truncatedFetch,
    });
    expect(res.status).toBe('pulled');
    expect(truncatedFetch).toHaveBeenCalledTimes(2);

    const unauthorizedFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      createJsonResponse({ message: 'Bad credentials' }, 401),
    );
    const errRes = await pullFromGist({ token: 'ghp_bad', gistId: 'gist-big' }, localOlder, {
      fetchImpl: unauthorizedFetch,
    });
    expect(errRes.status).toBe('error');
    if (errRes.status === 'error') {
      expect(errRes.statusCode).toBe(401);
      expect(errRes.error).toContain('Token');
    }
  });

  it('persists Gist lastSyncedHash, detects 3-way conflicts, and guards cross-provider pulls from autoSync clobbering', async () => {
    const storage = createMemoryStorage();
    const baseData = makeAppData('2026-12-10T09:00:00.000Z', 'Base Card');
    const gistRemoteData = makeAppData('2026-12-12T12:00:00.000Z', 'Gist Updated Card');
    const driveRemoteData = makeAppData('2026-12-11T12:00:00.000Z', 'Drive Separate Card');

    // Configure both providers as previously synced to baseData, with Drive autoSync enabled
    saveGistConfig(
      {
        token: 'ghp_demo',
        gistId: 'gist-dual',
        lastSyncedHash: computeAppDataContentHash(baseData),
      },
      storage,
    );
    saveGoogleDriveConfig(
      {
        ...createEmptyGoogleDriveConfig(),
        fileId: 'drive-dual',
        autoSync: true,
        lastSyncedHash: computeAppDataContentHash(driveRemoteData),
      },
      storage,
    );

    // 1. Pull from Gist succeeds and persists Gist lastSyncedHash
    const gistPullFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      createJsonResponse({
        id: 'gist-dual',
        files: {
          [GIST_DATA_FILENAME]: {
            content: serializeAppDataForBackup(gistRemoteData),
          },
        },
      }),
    );

    const gistPull = await pullFromGist(loadGistConfig(storage), baseData, {
      fetchImpl: gistPullFetch,
      storage,
      now: '2026-12-12T12:05:00.000Z',
    });
    expect(gistPull.status).toBe('pulled');
    expect(loadGistConfig(storage).lastSyncedHash).toBe(computeAppDataContentHash(gistRemoteData));

    // 2. Cross-provider guard disables Drive autoSync and clears Drive baseline
    const guardRes = applyCrossProviderPullGuard('gist', storage);
    expect(guardRes.disabledDriveAutoSync).toBe(true);
    expect(loadGoogleDriveConfig(storage).autoSync).toBe(false);
    expect(loadGoogleDriveConfig(storage).lastSyncedHash).toBeUndefined();

    // 3. Subsequent manual push of Gist data to Google Drive MUST conflict (uninitialized-divergence) instead of silently clobbering Drive
    const driveCheckFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(serializeAppDataForBackup(driveRemoteData), { status: 200 }));
    const drivePush = await pushToGoogleDrive(
      'ya29.demo_token',
      loadGoogleDriveConfig(storage),
      gistRemoteData,
      { fetchImpl: driveCheckFetch, storage },
    );
    expect(drivePush.status).toBe('conflict');
    if (drivePush.status === 'conflict') {
      expect(drivePush.conflict.reason).toBe('uninitialized-divergence');
    }
    expect(driveCheckFetch).toHaveBeenCalledTimes(1);

    // 4. Conversely, pulling from Drive clears Gist lastSyncedHash so Gist push won't silently overwrite Gist
    applyCrossProviderPullGuard('gdrive', storage);
    expect(loadGistConfig(storage).lastSyncedHash).toBeUndefined();

    // 5. Mid-flight local change during Gist pull triggers local-changed-during-pull conflict without updating baseline
    saveGistConfig(
      {
        token: 'ghp_demo',
        gistId: 'gist-dual',
        lastSyncedHash: computeAppDataContentHash(baseData),
      },
      storage,
    );
    let liveLocal = baseData;
    const midFlightFetch = vi.fn<typeof fetch>().mockImplementation(async () => {
      liveLocal = driveRemoteData;
      return createJsonResponse({
        id: 'gist-dual',
        files: {
          [GIST_DATA_FILENAME]: {
            content: serializeAppDataForBackup(gistRemoteData),
          },
        },
      });
    });

    const midFlightPull = await pullFromGist(loadGistConfig(storage), baseData, {
      fetchImpl: midFlightFetch,
      storage,
      getLatestLocalData: () => liveLocal,
    });
    expect(midFlightPull.status).toBe('conflict');
    if (midFlightPull.status === 'conflict') {
      expect(midFlightPull.conflict.reason).toBe('local-changed-during-pull');
    }
    expect(loadGistConfig(storage).lastSyncedHash).toBe(computeAppDataContentHash(baseData));
  });
});
