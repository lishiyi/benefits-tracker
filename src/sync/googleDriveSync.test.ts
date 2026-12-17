import { afterEach, describe, expect, it, vi } from 'vitest';
import { serializeAppDataForBackup } from '../storage/backupValidator';
import { STORAGE_KEY, type StorageLike } from '../storage/localStore';
import { CURRENT_SCHEMA_VERSION, type AppData } from '../types/models';
import {
  GOOGLE_DRIVE_APPDATA_SCOPE,
  GOOGLE_DRIVE_CONFIG_STORAGE_KEY,
  GOOGLE_DRIVE_DATA_FILENAME,
  clearGoogleDriveConfig,
  clearInMemoryGoogleToken,
  createEmptyGoogleDriveConfig,
  createGoogleAutoSyncController,
  getGoogleAccessToken,
  getGoogleDriveRuntimeSnapshot,
  isGoogleTokenValid,
  loadGoogleDriveConfig,
  patchGoogleDriveConfig,
  pullFromGoogleDrive,
  pushToGoogleDrive,
  requestGoogleAccessToken,
  resetGoogleAutoSyncState,
  resolveGoogleClientId,
  revokeGoogleAccessToken,
  saveGoogleDriveConfig,
  setInMemoryGoogleToken,
  type GisOAuth2Namespace,
  type GoogleDriveSyncConfig,
} from './googleDriveSync';
import { GIST_CONFIG_STORAGE_KEY, loadGistConfig, saveGistConfig } from './gistSync';
import { computeAppDataContentHash, resetSyncLockForTesting } from './syncCommon';
import { resetSyncBaselinesForLocalReset } from './syncCoordinator';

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
  clearInMemoryGoogleToken();
  resetGoogleAutoSyncState();
  resetSyncLockForTesting();
  delete (globalThis as { google?: unknown }).google;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('googleDriveSync security isolation & config', () => {
  it('never persists access_token into cardperk:gdrive-sync-config and isolates from AppData', () => {
    const storage = createMemoryStorage();
    const sneakyConfig = {
      fileId: '  drive-file-001  ',
      autoSync: true,
      lastSyncedAt: '2026-12-13T10:00:00.000Z',
      lastSyncedDirection: 'push' as const,
      lastSyncedHash: '0123456789abcdef',
      customClientId: '  12345-demo.apps.googleusercontent.com  ',
      access_token: 'ya29.synthetic_secret_token',
      accessToken: 'ya29.synthetic_secret_token_2',
      token: 'ya29.synthetic_secret_token_3',
    };

    saveGoogleDriveConfig(sneakyConfig as unknown as GoogleDriveSyncConfig, storage);

    expect(storage.getItem(STORAGE_KEY)).toBeNull();
    const rawSaved = storage.getItem(GOOGLE_DRIVE_CONFIG_STORAGE_KEY);
    expect(rawSaved).not.toBeNull();
    expect(rawSaved).not.toContain('ya29.synthetic_secret_token');
    expect(rawSaved).not.toContain('access_token');
    expect(rawSaved).not.toContain('accessToken');

    expect(loadGoogleDriveConfig(storage)).toEqual({
      fileId: 'drive-file-001',
      autoSync: true,
      lastSyncedAt: '2026-12-13T10:00:00.000Z',
      lastSyncedDirection: 'push',
      lastSyncedHash: '0123456789abcdef',
      customClientId: '12345-demo.apps.googleusercontent.com',
    });

    expect(clearGoogleDriveConfig(storage)).toBe(true);
    expect(loadGoogleDriveConfig(storage)).toEqual(createEmptyGoogleDriveConfig());
  });

  it('recovers safely when localStorage contains malformed JSON or throws', () => {
    const brokenStorage = createMemoryStorage({
      [GOOGLE_DRIVE_CONFIG_STORAGE_KEY]: '{invalid-json',
    });
    expect(loadGoogleDriveConfig(brokenStorage)).toEqual(createEmptyGoogleDriveConfig());

    const throwingStorage: StorageLike = {
      getItem: () => {
        throw new Error('QuotaExceeded');
      },
      setItem: () => {
        throw new Error('QuotaExceeded');
      },
      removeItem: () => {
        throw new Error('QuotaExceeded');
      },
    };
    expect(loadGoogleDriveConfig(throwingStorage)).toEqual(createEmptyGoogleDriveConfig());
    expect(saveGoogleDriveConfig(createEmptyGoogleDriveConfig(), throwingStorage)).toBe(false);
    expect(clearGoogleDriveConfig(throwingStorage)).toBe(false);
  });

  it('prioritizes customClientId over env VITE_GOOGLE_CLIENT_ID', () => {
    expect(
      resolveGoogleClientId({ customClientId: '  custom-client-id  ' }, 'env-client-id'),
    ).toBe('custom-client-id');
    expect(resolveGoogleClientId({ customClientId: '   ' }, '  env-client-id  ')).toBe(
      'env-client-id',
    );
    expect(resolveGoogleClientId(undefined, '')).toBe('');
  });

  it('keeps access token strictly in memory and invalidates when <60s remaining', () => {
    const now = 1_700_000_000_000;
    setInMemoryGoogleToken('ya29.demo_memory_token', now + 120_000);

    expect(isGoogleTokenValid(now)).toBe(true);
    expect(getGoogleAccessToken(now + 59_000)).toBe('ya29.demo_memory_token');
    // At 60s remaining (within buffer), token is treated as expired and cleared.
    expect(getGoogleAccessToken(now + 60_000)).toBeNull();
    expect(isGoogleTokenValid(now + 60_000)).toBe(false);
  });
});

describe('googleDriveSync GIS OAuth helpers', () => {
  it('requests drive.appdata token, supports silent/consent prompts, and revokes cleanly', async () => {
    const requestSpy = vi.fn();
    const revokeSpy = vi.fn((_token: string, done?: () => void) => {
      done?.();
    });

    const mockOAuth2: GisOAuth2Namespace = {
      initTokenClient: vi.fn((config) => ({
        requestAccessToken: (override?: { prompt?: string; hint?: string }) => {
          requestSpy(config.client_id, config.scope, override?.prompt);
          config.callback({
            access_token: 'ya29.gis_synthetic_token',
            expires_in: 3600,
            scope: GOOGLE_DRIVE_APPDATA_SCOPE,
          });
        },
      })),
      revoke: revokeSpy,
    };

    (globalThis as { google?: unknown }).google = { accounts: { oauth2: mockOAuth2 } };

    const nowMs = 1_700_000_000_000;
    const authRes = await requestGoogleAccessToken('demo-client-id.apps.googleusercontent.com', {
      prompt: '',
      nowMs,
    });

    expect(authRes).toEqual({
      ok: true,
      accessToken: 'ya29.gis_synthetic_token',
      expiresAt: nowMs + 3600 * 1000,
    });
    expect(requestSpy).toHaveBeenCalledWith(
      'demo-client-id.apps.googleusercontent.com',
      GOOGLE_DRIVE_APPDATA_SCOPE,
      '',
    );
    expect(getGoogleAccessToken(nowMs)).toBe('ya29.gis_synthetic_token');

    await revokeGoogleAccessToken();
    expect(revokeSpy).toHaveBeenCalledTimes(1);
    expect(revokeSpy.mock.calls[0]?.[0]).toBe('ya29.gis_synthetic_token');
    expect(getGoogleAccessToken(nowMs)).toBeNull();
  });

  it('returns clear Chinese errors when popup is blocked or closed by user', async () => {
    const makePopupErrorOAuth = (type: 'popup_failed_to_open' | 'popup_closed'): GisOAuth2Namespace => ({
      initTokenClient: (config) => ({
        requestAccessToken: () => {
          config.error_callback?.({ type });
        },
      }),
      revoke: vi.fn(),
    });

    (globalThis as { google?: unknown }).google = {
      accounts: { oauth2: makePopupErrorOAuth('popup_failed_to_open') },
    };
    const blockedRes = await requestGoogleAccessToken('demo-client-id');
    expect(blockedRes.ok).toBe(false);
    if (!blockedRes.ok) {
      expect(blockedRes.error).toContain('弹窗');
    }

    (globalThis as { google?: unknown }).google = {
      accounts: { oauth2: makePopupErrorOAuth('popup_closed') },
    };
    const closedRes = await requestGoogleAccessToken('demo-client-id');
    expect(closedRes.ok).toBe(false);
    if (!closedRes.ok) {
      expect(closedRes.error).toContain('关闭');
    }
  });
});

describe('googleDriveSync Drive API v3 operations (mocked fetch)', () => {
  it('1. creates cardperk-data.json via multipart upload when appDataFolder is empty and saves fileId without leaking token', async () => {
    const storage = createMemoryStorage();
    const localData = makeAppData('2026-12-13T10:00:00.000Z', 'Sample Travel Card');
    const secretToken = 'ya29.synthetic_never_persist_me';

    const mockFetch = vi
      .fn<typeof fetch>()
      // List files in appDataFolder -> empty
      .mockResolvedValueOnce(createJsonResponse({ files: [] }))
      // Multipart create -> returns newly created fileId
      .mockResolvedValueOnce(
        createJsonResponse({
          id: 'created-appdata-file-id',
          modifiedTime: '2026-12-13T10:01:00.000Z',
        }),
      );

    const res = await pushToGoogleDrive(
      secretToken,
      createEmptyGoogleDriveConfig(),
      localData,
      {
        fetchImpl: mockFetch,
        storage,
        now: '2026-12-13T10:01:00.000Z',
      },
    );

    expect(res.status).toBe('pushed');
    if (res.status === 'pushed') {
      expect(res.created).toBe(true);
      expect(res.fileId).toBe('created-appdata-file-id');
      expect(res.contentHash).toBe(computeAppDataContentHash(localData));
    }

    expect(mockFetch).toHaveBeenCalledTimes(2);
    const [listUrl, listInit] = mockFetch.mock.calls[0]!;
    expect(String(listUrl)).toContain('spaces=appDataFolder');
    expect(String(listUrl)).toContain(encodeURIComponent(GOOGLE_DRIVE_DATA_FILENAME));
    expect(listInit?.method).toBe('GET');

    const [createUrl, createInit] = mockFetch.mock.calls[1]!;
    expect(String(createUrl)).toBe(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime',
    );
    expect(createInit?.method).toBe('POST');
    const bodyStr = String(createInit?.body);
    expect(bodyStr).toContain('"parents":["appDataFolder"]');
    expect(bodyStr).toContain(`"name":"${GOOGLE_DRIVE_DATA_FILENAME}"`);
    expect(bodyStr).toContain('Sample Travel Card');
    expect(bodyStr).not.toContain(secretToken);

    // Saved config contains fileId and lastSyncedHash, NEVER access_token.
    const savedRaw = storage.getItem(GOOGLE_DRIVE_CONFIG_STORAGE_KEY);
    expect(savedRaw).not.toBeNull();
    expect(savedRaw).not.toContain(secretToken);
    const savedConfig = loadGoogleDriveConfig(storage);
    expect(savedConfig.fileId).toBe('created-appdata-file-id');
    expect(savedConfig.lastSyncedDirection).toBe('create');
    expect(savedConfig.lastSyncedHash).toBe(computeAppDataContentHash(localData));
  });

  it('2. updates existing file via PATCH media upload and recovers automatically when cached fileId returns 404', async () => {
    const storage = createMemoryStorage();
    const remoteOlder = makeAppData('2026-12-10T09:00:00.000Z', 'Older Cloud Card');
    const localNewer = makeAppData('2026-12-13T11:00:00.000Z', 'Newer Local Card');

    // Case A: normal PATCH update using cached fileId
    const patchFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(serializeAppDataForBackup(remoteOlder), { status: 200 }))
      .mockResolvedValueOnce(
        createJsonResponse({
          id: 'existing-file-123',
          modifiedTime: '2026-12-13T11:01:00.000Z',
        }),
      );

    const updated = await pushToGoogleDrive(
      'ya29.demo_token',
      {
        ...createEmptyGoogleDriveConfig(),
        fileId: 'existing-file-123',
        lastSyncedHash: computeAppDataContentHash(remoteOlder),
      },
      localNewer,
      {
        fetchImpl: patchFetch,
        storage,
        now: '2026-12-13T11:01:00.000Z',
      },
    );

    expect(updated.status).toBe('pushed');
    expect(patchFetch).toHaveBeenCalledTimes(2);
    expect(String(patchFetch.mock.calls[0]?.[0])).toBe(
      'https://www.googleapis.com/drive/v3/files/existing-file-123?alt=media',
    );
    expect(String(patchFetch.mock.calls[1]?.[0])).toBe(
      'https://www.googleapis.com/upload/drive/v3/files/existing-file-123?uploadType=media&fields=id,modifiedTime',
    );
    expect(patchFetch.mock.calls[1]?.[1]?.method).toBe('PATCH');

    // Case B: cached fileId returns 404 -> clears fileId, re-queries, and creates new file when missing
    const recoverStorage = createMemoryStorage();
    saveGoogleDriveConfig(
      { ...createEmptyGoogleDriveConfig(), fileId: 'stale-deleted-file-id' },
      recoverStorage,
    );

    const recoverFetch = vi
      .fn<typeof fetch>()
      // Direct GET with stale fileId -> 404
      .mockResolvedValueOnce(createJsonResponse({ error: { message: 'File not found' } }, 404))
      // List query in appDataFolder -> empty
      .mockResolvedValueOnce(createJsonResponse({ files: [] }))
      // Multipart create -> fresh fileId
      .mockResolvedValueOnce(
        createJsonResponse({
          id: 'recovered-new-file-id',
          modifiedTime: '2026-12-13T11:05:00.000Z',
        }),
      );

    const recovered = await pushToGoogleDrive(
      'ya29.demo_token',
      loadGoogleDriveConfig(recoverStorage),
      localNewer,
      {
        fetchImpl: recoverFetch,
        storage: recoverStorage,
        now: '2026-12-13T11:05:00.000Z',
      },
    );

    expect(recovered.status).toBe('pushed');
    if (recovered.status === 'pushed') {
      expect(recovered.created).toBe(true);
      expect(recovered.fileId).toBe('recovered-new-file-id');
    }
    expect(loadGoogleDriveConfig(recoverStorage).fileId).toBe('recovered-new-file-id');
  });

  it('3. pulls remote data with strict Schema validation and clears memory token on 401', async () => {
    const storage = createMemoryStorage();
    const localOlder = makeAppData('2026-12-10T09:00:00.000Z', 'Old Local');
    const remoteNewer = makeAppData('2026-12-13T12:00:00.000Z', 'Fresh Cloud');

    // Valid pull (discovers latest fileId from list query)
    const pullFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        createJsonResponse({
          files: [
            { id: 'latest-drive-file', name: GOOGLE_DRIVE_DATA_FILENAME, modifiedTime: '2026-12-13T12:00:00.000Z' },
            { id: 'older-drive-file', name: GOOGLE_DRIVE_DATA_FILENAME, modifiedTime: '2026-12-10T00:00:00.000Z' },
          ],
        }),
      )
      .mockResolvedValueOnce(new Response(serializeAppDataForBackup(remoteNewer), { status: 200 }));

    const pulled = await pullFromGoogleDrive(
      'ya29.demo_token',
      {
        ...createEmptyGoogleDriveConfig(),
        lastSyncedHash: computeAppDataContentHash(localOlder),
      },
      localOlder,
      {
        fetchImpl: pullFetch,
        storage,
        now: '2026-12-13T12:05:00.000Z',
      },
    );

    expect(pulled.status).toBe('pulled');
    if (pulled.status === 'pulled') {
      expect(pulled.data).toEqual(remoteNewer);
      expect(pulled.fileId).toBe('latest-drive-file');
    }
    expect(loadGoogleDriveConfig(storage).fileId).toBe('latest-drive-file');

    // Invalid JSON / schema violation fails safely
    const invalidJsonFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('{"schemaVersion": 999, "cards": "corrupted"}', { status: 200 }));

    const invalidRes = await pullFromGoogleDrive(
      'ya29.demo_token',
      { ...createEmptyGoogleDriveConfig(), fileId: 'latest-drive-file' },
      localOlder,
      { fetchImpl: invalidJsonFetch, storage },
    );

    expect(invalidRes.status).toBe('error');
    if (invalidRes.status === 'error') {
      expect(invalidRes.error).toContain('校验失败');
    }

    // 401 unauthorized clears in-memory token and returns auth-expired
    const futureMs = Date.now() + 3_600_000;
    setInMemoryGoogleToken('ya29.will_be_revoked', futureMs);
    expect(isGoogleTokenValid()).toBe(true);

    const unauthorizedFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(createJsonResponse({ error: { message: 'Invalid Credentials' } }, 401));

    const authExpiredRes = await pullFromGoogleDrive(
      'ya29.will_be_revoked',
      { ...createEmptyGoogleDriveConfig(), fileId: 'latest-drive-file' },
      localOlder,
      { fetchImpl: unauthorizedFetch, storage },
    );

    expect(authExpiredRes.status).toBe('auth-expired');
    if (authExpiredRes.status === 'auth-expired') {
      expect(authExpiredRes.statusCode).toBe(401);
    }
    expect(isGoogleTokenValid()).toBe(false);
  });

  it('4. detects push/pull conflicts without overwriting and supports explicit force override', async () => {
    const storage = createMemoryStorage();
    const localOlder = makeAppData('2026-12-10T09:00:00.000Z', 'Local Older Card');
    const remoteNewer = makeAppData('2026-12-13T14:00:00.000Z', 'Remote Newer Card');

    // Push blocked when remote is newer -> only 1 GET, zero PATCH/POST
    const pushConflictFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(serializeAppDataForBackup(remoteNewer), { status: 200 }));

    const pushConflict = await pushToGoogleDrive(
      'ya29.demo_token',
      { ...createEmptyGoogleDriveConfig(), fileId: 'file-conflict-1' },
      localOlder,
      { fetchImpl: pushConflictFetch, storage },
    );

    expect(pushConflict.status).toBe('conflict');
    if (pushConflict.status === 'conflict') {
      expect(pushConflict.conflict.reason).toBe('remote-newer');
      expect(pushConflict.remoteData).toEqual(remoteNewer);
    }
    expect(pushConflictFetch).toHaveBeenCalledTimes(1);
    expect(pushConflictFetch.mock.calls[0]?.[1]?.method).toBe('GET');

    // Pull blocked when local is newer
    const pullConflictFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(serializeAppDataForBackup(localOlder), { status: 200 }));

    const pullConflict = await pullFromGoogleDrive(
      'ya29.demo_token',
      { ...createEmptyGoogleDriveConfig(), fileId: 'file-conflict-1' },
      remoteNewer,
      { fetchImpl: pullConflictFetch, storage },
    );

    expect(pullConflict.status).toBe('conflict');
    if (pullConflict.status === 'conflict') {
      expect(pullConflict.conflict.reason).toBe('local-newer');
    }

    // Same timestamp with diverged content triggers conflict
    const divergedA = makeAppData('2026-12-13T15:00:00.000Z', 'Diverged Card A');
    const divergedB = makeAppData('2026-12-13T15:00:00.000Z', 'Diverged Card B');
    const divergedFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(serializeAppDataForBackup(divergedB), { status: 200 }));

    const divergedRes = await pushToGoogleDrive(
      'ya29.demo_token',
      { ...createEmptyGoogleDriveConfig(), fileId: 'file-conflict-1' },
      divergedA,
      { fetchImpl: divergedFetch, storage },
    );

    expect(divergedRes.status).toBe('conflict');
    if (divergedRes.status === 'conflict') {
      expect(divergedRes.conflict.reason).toBe('diverged-same-timestamp');
    }

    // Explicit force push bypasses GET check and issues PATCH directly
    const forceFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(createJsonResponse({ id: 'file-conflict-1' }));

    const forced = await pushToGoogleDrive(
      'ya29.demo_token',
      { ...createEmptyGoogleDriveConfig(), fileId: 'file-conflict-1' },
      localOlder,
      {
        fetchImpl: forceFetch,
        storage,
        force: true,
        now: '2026-12-13T16:00:00.000Z',
      },
    );

    expect(forced.status).toBe('pushed');
    expect(forceFetch).toHaveBeenCalledTimes(1);
    expect(forceFetch.mock.calls[0]?.[1]?.method).toBe('PATCH');
  });

  it('5. blocks empty-portfolio push over non-empty Drive backup and blocks 3-way diverged edits even with newer local lastModified', async () => {
    const storage = createMemoryStorage();
    const baseData = makeAppData('2026-12-10T09:00:00.000Z', 'Synced Base Card');
    const baseHash = computeAppDataContentHash(baseData);

    // 5a. Empty local portfolio pushing over non-empty cloud backup -> forced conflict, zero PATCH
    saveGoogleDriveConfig(
      {
        ...createEmptyGoogleDriveConfig(),
        fileId: 'file-guard-1',
        autoSync: false,
        lastSyncedHash: baseHash,
      },
      storage,
    );
    const emptyPushFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(serializeAppDataForBackup(baseData), { status: 200 }));

    const emptyRes = await pushToGoogleDrive(
      'ya29.demo_token',
      loadGoogleDriveConfig(storage),
      makeAppData('2026-12-14T10:00:00.000Z'),
      { fetchImpl: emptyPushFetch, storage },
    );

    expect(emptyRes.status).toBe('conflict');
    if (emptyRes.status === 'conflict') {
      expect(emptyRes.conflict.reason).toBe('empty-local-overwrite');
    }
    expect(emptyPushFetch).toHaveBeenCalledTimes(1);

    // 5b. Two devices both modified relative to baseHash; local has newer timestamp -> still MUST conflict!
    const deviceBRemote = makeAppData('2026-12-11T10:00:00.000Z', 'Device B Card');
    const deviceALocalNewer = makeAppData('2026-12-14T20:00:00.000Z', 'Device A Newer Card');
    const divergedFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(serializeAppDataForBackup(deviceBRemote), { status: 200 }));

    const divergedRes = await pushToGoogleDrive(
      'ya29.demo_token',
      loadGoogleDriveConfig(storage),
      deviceALocalNewer,
      { fetchImpl: divergedFetch, storage },
    );

    expect(divergedRes.status).toBe('conflict');
    if (divergedRes.status === 'conflict') {
      expect(divergedRes.conflict.reason).toBe('diverged-both-modified');
    }
    expect(divergedFetch).toHaveBeenCalledTimes(1);
  });

  it('6. persistConfigPatch reads latest storage config so concurrent autoSync/customClientId edits are never clobbered', async () => {
    const storage = createMemoryStorage();
    const baseData = makeAppData('2026-12-10T09:00:00.000Z', 'Initial Card');
    const updatedData = makeAppData('2026-12-13T10:00:00.000Z', 'Updated Card');
    const baseHash = computeAppDataContentHash(baseData);

    saveGoogleDriveConfig(
      {
        fileId: 'file-race-1',
        autoSync: true,
        customClientId: 'old-client-id.apps.googleusercontent.com',
        lastSyncedHash: baseHash,
      },
      storage,
    );
    const staleSnapshot = loadGoogleDriveConfig(storage);

    let resolvePatchFetch!: (resp: Response) => void;
    const patchPromise = new Promise<Response>((resolve) => {
      resolvePatchFetch = resolve;
    });

    const raceFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(serializeAppDataForBackup(baseData), { status: 200 }))
      .mockReturnValueOnce(patchPromise);

    const pushPromise = pushToGoogleDrive('ya29.demo_token', staleSnapshot, updatedData, {
      fetchImpl: raceFetch,
      storage,
      now: '2026-12-13T10:05:00.000Z',
    });

    // Wait a tick until GET completes and PATCH is in flight
    await Promise.resolve();
    await Promise.resolve();

    // User concurrently toggles autoSync OFF and updates customClientId mid-request!
    patchGoogleDriveConfig(
      {
        autoSync: false,
        customClientId: 'new-client-id.apps.googleusercontent.com',
      },
      storage,
    );

    resolvePatchFetch(createJsonResponse({ id: 'file-race-1', modifiedTime: '2026-12-13T10:05:00.000Z' }));
    const result = await pushPromise;
    expect(result.status).toBe('pushed');

    const finalConfig = loadGoogleDriveConfig(storage);
    expect(finalConfig.autoSync).toBe(false);
    expect(finalConfig.customClientId).toBe('new-client-id.apps.googleusercontent.com');
    expect(finalConfig.lastSyncedHash).toBe(computeAppDataContentHash(updatedData));
    expect(finalConfig.lastSyncedAt).toBe('2026-12-13T10:05:00.000Z');
  });

  it('7. enforces module-level mutex between manual and auto sync, reschedules dirty edits in finally, and protects mid-flight pull', async () => {
    vi.useFakeTimers();
    const storage = createMemoryStorage();
    const baseData = makeAppData('2026-12-10T09:00:00.000Z', 'Base Card');
    const editAData = makeAppData('2026-12-13T10:00:00.000Z', 'Edit A Card');
    const editBData = makeAppData('2026-12-13T10:01:00.000Z', 'Edit B Card');

    saveGoogleDriveConfig(
      {
        fileId: 'file-auto-1',
        autoSync: true,
        customClientId: '',
        lastSyncedHash: computeAppDataContentHash(baseData),
      },
      storage,
    );
    const nowMs = 1_700_000_000_000;
    setInMemoryGoogleToken('ya29.demo_auto_token', nowMs + 3_600_000);

    let currentData = editAData;
    let resolveFirstPatch!: (resp: Response) => void;
    const firstPatchDeferred = new Promise<Response>((resolve) => {
      resolveFirstPatch = resolve;
    });

    const autoFetch = vi
      .fn<typeof fetch>()
      // Auto-push A: GET remote (baseData) -> PATCH (deferred)
      .mockResolvedValueOnce(new Response(serializeAppDataForBackup(baseData), { status: 200 }))
      .mockReturnValueOnce(firstPatchDeferred)
      // Rescheduled auto-push B: GET remote (editAData) -> PATCH (editBData)
      .mockResolvedValueOnce(new Response(serializeAppDataForBackup(editAData), { status: 200 }))
      .mockResolvedValueOnce(createJsonResponse({ id: 'file-auto-1', modifiedTime: '2026-12-13T10:02:00.000Z' }));

    const controller = createGoogleAutoSyncController({
      debounceMs: 2500,
      getLatestData: () => currentData,
      storage,
      fetchImpl: autoFetch,
      now: () => '2026-12-13T10:02:00.000Z',
      nowMs: () => nowMs,
    });

    // Trigger edit A and advance debounce timer so auto-push A is in flight
    expect(controller.scheduleIfDirty()).toBe(true);
    await vi.advanceTimersByTimeAsync(2500);
    expect(autoFetch).toHaveBeenCalledTimes(2);

    // While auto-push A is in flight, a manual pull/push MUST be blocked by the module-level mutex
    const concurrentManual = await pullFromGoogleDrive(
      'ya29.demo_auto_token',
      loadGoogleDriveConfig(storage),
      currentData,
      { fetchImpl: autoFetch, storage },
    );
    expect(concurrentManual.status).toBe('error');
    if (concurrentManual.status === 'error') {
      expect(concurrentManual.busy).toBe(true);
    }
    expect(autoFetch).toHaveBeenCalledTimes(2);

    // User makes Edit B while auto-push A is still in flight
    currentData = editBData;

    // Resolve auto-push A -> finally sees latest hash (editB) !== lastSyncedHash (editA) and reschedules!
    resolveFirstPatch(createJsonResponse({ id: 'file-auto-1', modifiedTime: '2026-12-13T10:01:30.000Z' }));
    await vi.advanceTimersByTimeAsync(0);

    expect(loadGoogleDriveConfig(storage).lastSyncedHash).toBe(computeAppDataContentHash(editAData));

    // Advance 2500ms for the rescheduled upload of Edit B
    await vi.advanceTimersByTimeAsync(2500);
    expect(autoFetch).toHaveBeenCalledTimes(4);
    expect(loadGoogleDriveConfig(storage).lastSyncedHash).toBe(computeAppDataContentHash(editBData));

    // Resetting local data (CLEAR_ALL_DATA / LOAD_DEMO_DATA) disables autoSync & clears Drive + Gist baselines
    saveGistConfig(
      { token: 'ghp_demo', gistId: 'gist-1', lastSyncedHash: 'abcd1234abcd1234' },
      storage,
    );
    const resetRes = resetSyncBaselinesForLocalReset(storage);
    expect(resetRes.disabledDriveAutoSync).toBe(true);
    expect(loadGoogleDriveConfig(storage).autoSync).toBe(false);
    expect(loadGoogleDriveConfig(storage).lastSyncedHash).toBeUndefined();
    expect(loadGistConfig(storage).lastSyncedHash).toBeUndefined();
    expect(storage.getItem(GIST_CONFIG_STORAGE_KEY)).not.toContain('lastSyncedHash');

    // Controller refuses to schedule after autoSync is disabled
    currentData = makeAppData('2026-12-13T10:05:00.000Z');
    expect(controller.scheduleIfDirty()).toBe(false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(autoFetch).toHaveBeenCalledTimes(4);

    controller.dispose();

    // Mid-flight local mutation during pull returns conflict without overwriting lastSyncedHash
    const pullStorage = createMemoryStorage();
    saveGoogleDriveConfig(
      {
        fileId: 'file-pull-race',
        autoSync: false,
        customClientId: '',
        lastSyncedHash: computeAppDataContentHash(baseData),
      },
      pullStorage,
    );
    let liveLocal = baseData;
    const pullRaceFetch = vi.fn<typeof fetch>().mockImplementation(async () => {
      // Simulate user editing local state while pull download is in flight
      liveLocal = editAData;
      return new Response(serializeAppDataForBackup(editBData), { status: 200 });
    });

    const pullRaceRes = await pullFromGoogleDrive(
      'ya29.demo_auto_token',
      loadGoogleDriveConfig(pullStorage),
      baseData,
      {
        fetchImpl: pullRaceFetch,
        storage: pullStorage,
        getLatestLocalData: () => liveLocal,
      },
    );
    expect(pullRaceRes.status).toBe('conflict');
    if (pullRaceRes.status === 'conflict') {
      expect(pullRaceRes.conflict.reason).toBe('local-changed-during-pull');
    }
    // Baseline must remain untouched because pull was NOT applied
    expect(loadGoogleDriveConfig(pullStorage).lastSyncedHash).toBe(computeAppDataContentHash(baseData));
  });

  it('8. strictly blocks auto-push when loadStatus is recovered or future-version, surfaces paused-recovered, and resumes after recovery is cleared', async () => {
    vi.useFakeTimers();
    const storage = createMemoryStorage();
    const baseData = makeAppData('2026-12-10T09:00:00.000Z', 'Cloud Card');
    const degradedData = makeAppData('2026-12-16T10:00:00.000Z', 'Partial Recovered Card');
    const recoveredFullData = makeAppData('2026-12-16T10:05:00.000Z', 'Confirmed Card');

    saveGoogleDriveConfig(
      {
        fileId: 'file-recovered-1',
        autoSync: true,
        customClientId: '',
        lastSyncedHash: computeAppDataContentHash(baseData),
      },
      storage,
    );
    const nowMs = 1_700_000_000_000;
    setInMemoryGoogleToken('ya29.demo_recovered_token', nowMs + 3_600_000);

    let currentData = degradedData;
    let currentLoadStatus: 'loaded' | 'recovered' | 'future-version' = 'recovered';

    const autoFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(serializeAppDataForBackup(baseData), { status: 200 }))
      .mockResolvedValueOnce(
        createJsonResponse({ id: 'file-recovered-1', modifiedTime: '2026-12-16T10:06:00.000Z' }),
      );

    const controller = createGoogleAutoSyncController({
      debounceMs: 2500,
      getLatestData: () => currentData,
      getLoadStatus: () => currentLoadStatus,
      storage,
      fetchImpl: autoFetch,
      now: () => '2026-12-16T10:06:00.000Z',
      nowMs: () => nowMs,
    });

    // Degraded 'recovered' loadStatus MUST NEVER schedule or push, and must surface paused-recovered
    expect(controller.scheduleIfDirty()).toBe(false);
    expect(controller.hasPending()).toBe(false);
    expect(getGoogleDriveRuntimeSnapshot(nowMs).autoSyncState.status).toBe('paused-recovered');
    await vi.advanceTimersByTimeAsync(5000);
    expect(autoFetch).not.toHaveBeenCalled();

    // Even if a debounce timer was armed while healthy and loadStatus later degrades before firing,
    // executeAutoPush MUST still block the upload.
    currentLoadStatus = 'loaded';
    expect(controller.scheduleIfDirty()).toBe(true);
    expect(controller.hasPending()).toBe(true);
    currentLoadStatus = 'recovered';
    await vi.advanceTimersByTimeAsync(2500);
    expect(autoFetch).not.toHaveBeenCalled();
    expect(getGoogleDriveRuntimeSnapshot(nowMs).autoSyncState.status).toBe('paused-recovered');

    // 'future-version' is likewise strictly blocked
    currentLoadStatus = 'future-version';
    expect(controller.scheduleIfDirty()).toBe(false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(autoFetch).not.toHaveBeenCalled();

    // Once user pulls full backup or explicitly confirms recovery (loadStatus -> 'loaded'),
    // paused-recovered clears and normal auto-sync resumes cleanly.
    currentLoadStatus = 'loaded';
    currentData = recoveredFullData;
    expect(controller.scheduleIfDirty()).toBe(true);
    await vi.advanceTimersByTimeAsync(2500);
    expect(autoFetch).toHaveBeenCalledTimes(2);
    expect(loadGoogleDriveConfig(storage).lastSyncedHash).toBe(
      computeAppDataContentHash(recoveredFullData),
    );
    expect(getGoogleDriveRuntimeSnapshot(nowMs).autoSyncState.status).toBe('synced');

    controller.dispose();
  });

  it('9. transitions autoSyncState to paused-auth-expired when Google token naturally expires, and resumes cleanly after re-auth', async () => {
    vi.useFakeTimers();
    const storage = createMemoryStorage();
    const baseData = makeAppData('2026-12-10T09:00:00.000Z', 'Base Card');
    const editedData = makeAppData('2026-12-16T11:00:00.000Z', 'Edited After Expiry');

    saveGoogleDriveConfig(
      {
        fileId: 'file-expiry-1',
        autoSync: true,
        customClientId: '',
        lastSyncedHash: computeAppDataContentHash(baseData),
      },
      storage,
    );

    let nowMs = 1_700_000_000_000;
    const initialExpiresAt = nowMs + 3_600_000;
    setInMemoryGoogleToken('ya29.demo_expiring_token', initialExpiresAt);

    let currentData = baseData;
    const autoFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(serializeAppDataForBackup(baseData), { status: 200 }))
      .mockResolvedValueOnce(
        createJsonResponse({ id: 'file-expiry-1', modifiedTime: '2026-12-16T12:05:00.000Z' }),
      );

    const controller = createGoogleAutoSyncController({
      debounceMs: 2500,
      getLatestData: () => currentData,
      getLoadStatus: () => 'loaded',
      storage,
      fetchImpl: autoFetch,
      now: () => '2026-12-16T12:05:00.000Z',
      nowMs: () => nowMs,
    });

    // Advance time past the 60s expiry buffer so the in-memory token naturally expires
    nowMs = initialExpiresAt - 30_000;
    currentData = editedData;

    expect(controller.scheduleIfDirty()).toBe(false);
    const expiredSnap = getGoogleDriveRuntimeSnapshot(nowMs);
    expect(expiredSnap.connected).toBe(false);
    expect(expiredSnap.authExpired).toBe(true);
    expect(expiredSnap.autoSyncState.status).toBe('paused-auth-expired');
    expect(autoFetch).not.toHaveBeenCalled();

    // Re-authorizing clears paused-auth-expired and allows scheduling & uploading pending edits
    setInMemoryGoogleToken('ya29.demo_refreshed_token', nowMs + 3_600_000);
    const reconnectedSnap = getGoogleDriveRuntimeSnapshot(nowMs);
    expect(reconnectedSnap.connected).toBe(true);
    expect(reconnectedSnap.authExpired).toBe(false);
    expect(reconnectedSnap.autoSyncState.status).toBe('idle');

    expect(controller.scheduleIfDirty()).toBe(true);
    await vi.advanceTimersByTimeAsync(2500);
    expect(autoFetch).toHaveBeenCalledTimes(2);
    expect(loadGoogleDriveConfig(storage).lastSyncedHash).toBe(
      computeAppDataContentHash(editedData),
    );

    // Explicit disconnect (revoke) must NOT falsely flag authExpired or paused-auth-expired on subsequent edits
    await revokeGoogleAccessToken();
    currentData = makeAppData('2026-12-16T12:10:00.000Z', 'Edited After Manual Disconnect');
    expect(controller.scheduleIfDirty()).toBe(false);
    const disconnectedSnap = getGoogleDriveRuntimeSnapshot(nowMs);
    expect(disconnectedSnap.authExpired).toBe(false);
    expect(disconnectedSnap.autoSyncState.status).toBe('idle');

    controller.dispose();
  });
});
