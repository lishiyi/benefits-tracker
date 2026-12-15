import {
  serializeAppDataForBackup,
  summarizeAppData,
  toCanonicalAppData,
  type AppDataSummary,
} from '../storage/backupValidator';
import type { StorageLike } from '../storage/localStore';
import type { AppData } from '../types/models';
import {
  SYNC_BUSY_ERROR_MESSAGE,
  SYNC_DATA_FILENAME,
  acquireSyncLock,
  buildLocalChangedDuringPullConflict,
  computeAppDataContentHash,
  evaluateSyncConflict,
  getDefaultStorage,
  validateRemoteSyncPayload,
  type SyncActionDirection,
  type SyncConflictEvaluation,
  type SyncConflictReason,
  type SyncDirection,
} from './syncCommon';

export { evaluateSyncConflict };
export type { SyncConflictEvaluation, SyncConflictReason, SyncDirection };

/**
 * Isolated localStorage key for GitHub Gist credentials & sync metadata.
 * Kept strictly separate from `cardperk:app-data` and NEVER included in JSON backups or Gist payloads.
 */
export const GIST_CONFIG_STORAGE_KEY = 'cardperk:gist-sync-config';
export const GIST_DATA_FILENAME = SYNC_DATA_FILENAME;
export const GIST_DESCRIPTION = 'CardPerk Personal Backup (Private)';

const GITHUB_API_BASE = 'https://api.github.com';

export interface GistSyncConfig {
  token: string;
  gistId: string;
  lastSyncedAt?: string;
  lastSyncedDirection?: SyncActionDirection;
  lastSyncedHash?: string;
}

export interface RemoteGistFetchSuccess {
  ok: true;
  exists: true;
  hasDataFile: true;
  gistId: string;
  htmlUrl?: string;
  gistUpdatedAt?: string;
  data: AppData;
  summary: AppDataSummary;
  contentHash: string;
}

export interface RemoteGistEmptyFile {
  ok: true;
  exists: true;
  hasDataFile: false;
  gistId: string;
  htmlUrl?: string;
}

export interface RemoteGistFailure {
  ok: false;
  error: string;
  statusCode?: number;
}

export type RemoteGistFetchResult =
  | RemoteGistFetchSuccess
  | RemoteGistEmptyFile
  | RemoteGistFailure;

export type CreateGistResult =
  | {
      ok: true;
      gistId: string;
      htmlUrl?: string;
      syncedAt: string;
      contentHash: string;
    }
  | {
      ok: false;
      error: string;
      statusCode?: number;
      busy?: boolean;
    };

export type PullFromGistResult =
  | {
      status: 'pulled' | 'in-sync';
      data: AppData;
      summary: AppDataSummary;
      contentHash: string;
      syncedAt: string;
      htmlUrl?: string;
    }
  | {
      status: 'conflict';
      conflict: SyncConflictEvaluation;
      remoteData: AppData;
      htmlUrl?: string;
    }
  | {
      status: 'error';
      error: string;
      statusCode?: number;
      busy?: boolean;
    };

export type PushToGistResult =
  | {
      status: 'pushed' | 'in-sync';
      data: AppData;
      summary: AppDataSummary;
      contentHash: string;
      syncedAt: string;
      htmlUrl?: string;
    }
  | {
      status: 'conflict';
      conflict: SyncConflictEvaluation;
      remoteData: AppData;
      htmlUrl?: string;
    }
  | {
      status: 'error';
      error: string;
      statusCode?: number;
      busy?: boolean;
    };

export interface GistFetchOptions {
  fetchImpl?: typeof fetch;
  now?: string;
  storage?: StorageLike | null;
}

export interface GistSyncOptions extends GistFetchOptions {
  force?: boolean;
  /** Optional live local-data reader used to detect mid-flight local edits during pull. */
  getLatestLocalData?: () => AppData;
}

export function loadGistConfig(storage: StorageLike | null = getDefaultStorage()): GistSyncConfig {
  const empty: GistSyncConfig = { token: '', gistId: '' };
  if (!storage) {
    return empty;
  }
  try {
    const raw = storage.getItem(GIST_CONFIG_STORAGE_KEY);
    if (!raw) return empty;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return empty;
    }
    const obj = parsed as Record<string, unknown>;
    const rawHash = typeof obj.lastSyncedHash === 'string' ? obj.lastSyncedHash.trim() : '';
    return {
      token: typeof obj.token === 'string' ? obj.token : '',
      gistId: typeof obj.gistId === 'string' ? obj.gistId : '',
      lastSyncedAt: typeof obj.lastSyncedAt === 'string' ? obj.lastSyncedAt : undefined,
      lastSyncedDirection:
        obj.lastSyncedDirection === 'pull' ||
        obj.lastSyncedDirection === 'push' ||
        obj.lastSyncedDirection === 'create'
          ? obj.lastSyncedDirection
          : undefined,
      ...(rawHash ? { lastSyncedHash: rawHash } : {}),
    };
  } catch {
    return empty;
  }
}

export function saveGistConfig(
  config: GistSyncConfig,
  storage: StorageLike | null = getDefaultStorage(),
): boolean {
  if (!storage) {
    return false;
  }
  try {
    const trimmedHash = config.lastSyncedHash?.trim();
    const sanitized: GistSyncConfig = {
      token: config.token.trim(),
      gistId: config.gistId.trim(),
      ...(config.lastSyncedAt ? { lastSyncedAt: config.lastSyncedAt } : {}),
      ...(config.lastSyncedDirection ? { lastSyncedDirection: config.lastSyncedDirection } : {}),
      ...(trimmedHash ? { lastSyncedHash: trimmedHash } : {}),
    };
    storage.setItem(GIST_CONFIG_STORAGE_KEY, JSON.stringify(sanitized));
    return true;
  } catch {
    return false;
  }
}

function hasStoredGistConfig(storage: StorageLike | null): boolean {
  if (!storage) {
    return false;
  }
  try {
    return storage.getItem(GIST_CONFIG_STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

/** Reads the latest stored Gist config before applying a minimal patch. */
export function patchGistConfig(
  patch: Partial<GistSyncConfig>,
  storage: StorageLike | null = getDefaultStorage(),
): GistSyncConfig {
  const latest = loadGistConfig(storage);
  const next: GistSyncConfig = {
    ...latest,
    ...patch,
  };
  saveGistConfig(next, storage);
  return next;
}

/** Clears `lastSyncedHash` from stored Gist config without touching credentials or creating an empty record. */
export function clearGistSyncBaseline(storage: StorageLike | null = getDefaultStorage()): void {
  if (!hasStoredGistConfig(storage)) {
    return;
  }
  const latest = loadGistConfig(storage);
  if (latest.lastSyncedHash !== undefined) {
    saveGistConfig({ ...latest, lastSyncedHash: undefined }, storage);
  }
}

function resolveGistBaselineHash(
  fallbackConfig: { lastSyncedHash?: string },
  storage: StorageLike | null,
): string | undefined {
  if (hasStoredGistConfig(storage)) {
    return loadGistConfig(storage).lastSyncedHash?.trim() || undefined;
  }
  return fallbackConfig.lastSyncedHash?.trim() || undefined;
}

function persistGistSyncMetadata(
  fallbackConfig: Pick<GistSyncConfig, 'token' | 'gistId'>,
  patch: Pick<GistSyncConfig, 'lastSyncedAt' | 'lastSyncedDirection' | 'lastSyncedHash'> & {
    gistId?: string;
  },
  storage: StorageLike | null,
  explicitStorageProvided: boolean,
): void {
  if (!storage) {
    return;
  }
  const stored = hasStoredGistConfig(storage);
  if (!stored && !explicitStorageProvided) {
    return;
  }
  const latest = stored ? loadGistConfig(storage) : null;
  const next: GistSyncConfig = {
    token: latest?.token || fallbackConfig.token,
    gistId: patch.gistId ?? (latest?.gistId || fallbackConfig.gistId),
    ...(latest?.lastSyncedAt ? { lastSyncedAt: latest.lastSyncedAt } : {}),
    ...(latest?.lastSyncedDirection ? { lastSyncedDirection: latest.lastSyncedDirection } : {}),
    ...(latest?.lastSyncedHash ? { lastSyncedHash: latest.lastSyncedHash } : {}),
    ...patch,
  };
  saveGistConfig(next, storage);
}

export function clearGistConfig(storage: StorageLike | null = getDefaultStorage()): boolean {
  if (!storage) {
    return false;
  }
  try {
    storage.removeItem(GIST_CONFIG_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

function buildGithubHeaders(token: string, hasJsonBody: boolean): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token.trim()}`,
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (hasJsonBody) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

function mapGithubError(status: number, fallbackMessage?: string): string {
  switch (status) {
    case 401:
      return 'GitHub Token 无效或已过期，请检查 Personal Access Token 是否正确。';
    case 403:
      return 'GitHub 拒绝访问（403），请确认 Token 已勾选 gist 权限或未触发速率限制。';
    case 404:
      return '未找到指定的 Gist（404），请检查 Gist ID 是否正确以及 Token 是否有权访问该私有 Gist。';
    case 422:
      return 'GitHub 拒绝了请求参数（422），请检查数据格式或稍后重试。';
    default:
      return fallbackMessage
        ? `GitHub API 请求失败（HTTP ${status}）：${fallbackMessage}`
        : `GitHub API 请求失败（HTTP ${status}）。`;
  }
}

async function readGithubErrorMessage(response: Response): Promise<string | undefined> {
  try {
    const body = (await response.json()) as { message?: unknown };
    return typeof body.message === 'string' ? body.message : undefined;
  } catch {
    return undefined;
  }
}

interface GithubGistFilePayload {
  content?: string;
  truncated?: boolean;
  raw_url?: string;
}

interface GithubGistResponse {
  id?: string;
  html_url?: string;
  updated_at?: string;
  files?: Record<string, GithubGistFilePayload | undefined>;
}

/** Creates a brand-new private (`public: false`) GitHub Gist containing `cardperk-data.json`. */
export async function createPrivateGist(
  token: string,
  localData: AppData,
  options?: GistFetchOptions,
): Promise<CreateGistResult> {
  const trimmedToken = token.trim();
  if (!trimmedToken) {
    return { ok: false, error: '请先填写 GitHub Personal Access Token。' };
  }

  const releaseLock = acquireSyncLock('gist-create');
  if (!releaseLock) {
    return { ok: false, busy: true, error: SYNC_BUSY_ERROR_MESSAGE };
  }

  try {
    const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
    const syncedAt = options?.now ?? new Date().toISOString();
    const canonicalLocal = toCanonicalAppData(localData);
    const contentHash = computeAppDataContentHash(canonicalLocal);
    const storage = options?.storage === undefined ? getDefaultStorage() : options.storage;

    const response = await fetchImpl(`${GITHUB_API_BASE}/gists`, {
      method: 'POST',
      headers: buildGithubHeaders(trimmedToken, true),
      body: JSON.stringify({
        description: GIST_DESCRIPTION,
        public: false,
        files: {
          [GIST_DATA_FILENAME]: {
            content: serializeAppDataForBackup(canonicalLocal),
          },
        },
      }),
    });

    if (!response.ok) {
      const apiMsg = await readGithubErrorMessage(response);
      return {
        ok: false,
        error: mapGithubError(response.status, apiMsg),
        statusCode: response.status,
      };
    }

    const payload = (await response.json()) as GithubGistResponse;
    if (!payload.id) {
      return { ok: false, error: 'GitHub 未返回新创建的 Gist ID。' };
    }

    persistGistSyncMetadata(
      { token: trimmedToken, gistId: payload.id },
      {
        gistId: payload.id,
        lastSyncedAt: syncedAt,
        lastSyncedDirection: 'create',
        lastSyncedHash: contentHash,
      },
      storage,
      options?.storage !== undefined,
    );

    return {
      ok: true,
      gistId: payload.id,
      htmlUrl: payload.html_url,
      syncedAt,
      contentHash,
    };
  } catch (err) {
    return {
      ok: false,
      error: `网络请求失败：${err instanceof Error ? err.message : String(err)}`,
    };
  } finally {
    releaseLock();
  }
}

/** Fetches and strictly validates `cardperk-data.json` from an existing GitHub Gist. */
export async function fetchRemoteGistData(
  token: string,
  gistId: string,
  options?: GistFetchOptions,
): Promise<RemoteGistFetchResult> {
  const trimmedToken = token.trim();
  const trimmedGistId = gistId.trim();

  if (!trimmedToken) {
    return { ok: false, error: '请先填写 GitHub Personal Access Token。' };
  }
  if (!trimmedGistId) {
    return { ok: false, error: '请先填写 Gist ID，或点击「自动创建私有 Gist」。' };
  }

  const fetchImpl = options?.fetchImpl ?? globalThis.fetch;

  try {
    const response = await fetchImpl(
      `${GITHUB_API_BASE}/gists/${encodeURIComponent(trimmedGistId)}`,
      {
        method: 'GET',
        headers: buildGithubHeaders(trimmedToken, false),
        cache: 'no-store',
      },
    );

    if (!response.ok) {
      const apiMsg = await readGithubErrorMessage(response);
      return {
        ok: false,
        error: mapGithubError(response.status, apiMsg),
        statusCode: response.status,
      };
    }

    const payload = (await response.json()) as GithubGistResponse;
    const file = payload.files?.[GIST_DATA_FILENAME];
    if (!file) {
      return {
        ok: true,
        exists: true,
        hasDataFile: false,
        gistId: payload.id ?? trimmedGistId,
        htmlUrl: payload.html_url,
      };
    }

    let rawContent = file.content ?? '';
    if (file.truncated && file.raw_url) {
      const rawResponse = await fetchImpl(file.raw_url, {
        method: 'GET',
        cache: 'no-store',
      });
      if (!rawResponse.ok) {
        return {
          ok: false,
          error: `读取云端完整文件内容失败（HTTP ${rawResponse.status}）。`,
          statusCode: rawResponse.status,
        };
      }
      rawContent = await rawResponse.text();
    }

    const validation = validateRemoteSyncPayload(rawContent, GIST_DATA_FILENAME);
    if (!validation.ok) {
      return {
        ok: false,
        error: validation.error,
      };
    }

    return {
      ok: true,
      exists: true,
      hasDataFile: true,
      gistId: payload.id ?? trimmedGistId,
      htmlUrl: payload.html_url,
      gistUpdatedAt: payload.updated_at,
      data: validation.data,
      summary: validation.summary,
      contentHash: validation.contentHash,
    };
  } catch (err) {
    return {
      ok: false,
      error: `网络请求失败：${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/** Overwrites `cardperk-data.json` inside an existing GitHub Gist via PATCH. */
export async function updateRemoteGistData(
  token: string,
  gistId: string,
  localData: AppData,
  options?: GistFetchOptions,
): Promise<
  | { ok: true; gistId: string; htmlUrl?: string; syncedAt: string }
  | { ok: false; error: string; statusCode?: number }
> {
  const trimmedToken = token.trim();
  const trimmedGistId = gistId.trim();

  if (!trimmedToken) {
    return { ok: false, error: '请先填写 GitHub Personal Access Token。' };
  }
  if (!trimmedGistId) {
    return { ok: false, error: '请先填写 Gist ID，或点击「自动创建私有 Gist」。' };
  }

  const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
  const syncedAt = options?.now ?? new Date().toISOString();

  try {
    const response = await fetchImpl(
      `${GITHUB_API_BASE}/gists/${encodeURIComponent(trimmedGistId)}`,
      {
        method: 'PATCH',
        headers: buildGithubHeaders(trimmedToken, true),
        body: JSON.stringify({
          description: GIST_DESCRIPTION,
          files: {
            [GIST_DATA_FILENAME]: {
              content: serializeAppDataForBackup(localData),
            },
          },
        }),
      },
    );

    if (!response.ok) {
      const apiMsg = await readGithubErrorMessage(response);
      return {
        ok: false,
        error: mapGithubError(response.status, apiMsg),
        statusCode: response.status,
      };
    }

    const payload = (await response.json()) as GithubGistResponse;
    return {
      ok: true,
      gistId: payload.id ?? trimmedGistId,
      htmlUrl: payload.html_url,
      syncedAt,
    };
  } catch (err) {
    return {
      ok: false,
      error: `网络请求失败：${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/**
 * Safe Pull workflow:
 * 1. Acquires the module-level sync mutex lock so auto/manual operations never overlap.
 * 2. Downloads and validates `cardperk-data.json` from Gist.
 * 3. Detects mid-flight local edits and runs 3-way `evaluateSyncConflict('pull', ...)`.
 * 4. Persists `lastSyncedHash` on success and returns `status: 'conflict'` when conflicted, unless `force: true`.
 */
export async function pullFromGist(
  config: Pick<GistSyncConfig, 'token' | 'gistId'> & { lastSyncedHash?: string },
  localData: AppData,
  options?: GistSyncOptions,
): Promise<PullFromGistResult> {
  const releaseLock = acquireSyncLock('gist-pull');
  if (!releaseLock) {
    return { status: 'error', busy: true, error: SYNC_BUSY_ERROR_MESSAGE };
  }

  try {
    const syncedAt = options?.now ?? new Date().toISOString();
    const storage = options?.storage === undefined ? getDefaultStorage() : options.storage;
    const initialLocalHash = computeAppDataContentHash(localData);

    const remote = await fetchRemoteGistData(config.token, config.gistId, options);

    if (!remote.ok) {
      return { status: 'error', error: remote.error, statusCode: remote.statusCode };
    }
    if (!remote.hasDataFile) {
      return {
        status: 'error',
        error: `该 Gist 中尚未包含 ${GIST_DATA_FILENAME}，请先从本地推送一次数据。`,
      };
    }

    const baselineHash = resolveGistBaselineHash(config, storage);
    const latestLocalData = options?.getLatestLocalData ? options.getLatestLocalData() : localData;
    const latestLocalHash = computeAppDataContentHash(latestLocalData);

    if (
      !options?.force &&
      latestLocalHash !== initialLocalHash &&
      latestLocalHash !== remote.contentHash
    ) {
      return {
        status: 'conflict',
        conflict: buildLocalChangedDuringPullConflict(latestLocalData, remote.data, baselineHash),
        remoteData: remote.data,
        htmlUrl: remote.htmlUrl,
      };
    }

    const conflict = evaluateSyncConflict('pull', latestLocalData, remote.data, {
      lastSyncedHash: baselineHash,
    });
    if (conflict.hasConflict && !options?.force) {
      return {
        status: 'conflict',
        conflict,
        remoteData: remote.data,
        htmlUrl: remote.htmlUrl,
      };
    }

    persistGistSyncMetadata(
      config,
      {
        lastSyncedAt: syncedAt,
        lastSyncedDirection: 'pull',
        lastSyncedHash: remote.contentHash,
      },
      storage,
      options?.storage !== undefined,
    );

    return {
      status: conflict.inSync ? 'in-sync' : 'pulled',
      data: remote.data,
      summary: remote.summary,
      contentHash: remote.contentHash,
      syncedAt,
      htmlUrl: remote.htmlUrl,
    };
  } finally {
    releaseLock();
  }
}

/**
 * Safe Push workflow:
 * 1. Acquires the module-level sync mutex lock so auto/manual operations never overlap.
 * 2. Unless `force: true`, fetches remote `cardperk-data.json` first and checks 3-way `evaluateSyncConflict('push', ...)`.
 * 3. Returns `status: 'conflict'` (without issuing PATCH) when conflicted or empty-local-overwrite.
 * 4. Uploads canonical, credential-free JSON and persists `lastSyncedHash` when safe or forced.
 */
export async function pushToGist(
  config: Pick<GistSyncConfig, 'token' | 'gistId'> & { lastSyncedHash?: string },
  localData: AppData,
  options?: GistSyncOptions,
): Promise<PushToGistResult> {
  const releaseLock = acquireSyncLock('gist-push');
  if (!releaseLock) {
    return { status: 'error', busy: true, error: SYNC_BUSY_ERROR_MESSAGE };
  }

  try {
    const syncedAt = options?.now ?? new Date().toISOString();
    const storage = options?.storage === undefined ? getDefaultStorage() : options.storage;
    const canonicalLocal = toCanonicalAppData(localData);
    const localSummary = summarizeAppData(canonicalLocal);
    const localHash = computeAppDataContentHash(canonicalLocal);

    if (!options?.force) {
      const remote = await fetchRemoteGistData(config.token, config.gistId, options);
      if (!remote.ok) {
        return { status: 'error', error: remote.error, statusCode: remote.statusCode };
      }
      if (remote.hasDataFile) {
        const baselineHash = resolveGistBaselineHash(config, storage);
        const conflict = evaluateSyncConflict('push', canonicalLocal, remote.data, {
          lastSyncedHash: baselineHash,
        });
        if (conflict.hasConflict) {
          return {
            status: 'conflict',
            conflict,
            remoteData: remote.data,
            htmlUrl: remote.htmlUrl,
          };
        }
        if (conflict.inSync) {
          persistGistSyncMetadata(
            config,
            {
              lastSyncedAt: syncedAt,
              lastSyncedDirection: 'push',
              lastSyncedHash: localHash,
            },
            storage,
            options?.storage !== undefined,
          );
          return {
            status: 'in-sync',
            data: canonicalLocal,
            summary: localSummary,
            contentHash: localHash,
            syncedAt,
            htmlUrl: remote.htmlUrl,
          };
        }
      }
    }

    const patched = await updateRemoteGistData(config.token, config.gistId, canonicalLocal, {
      fetchImpl: options?.fetchImpl,
      now: syncedAt,
    });
    if (!patched.ok) {
      return { status: 'error', error: patched.error, statusCode: patched.statusCode };
    }

    persistGistSyncMetadata(
      config,
      {
        lastSyncedAt: patched.syncedAt,
        lastSyncedDirection: 'push',
        lastSyncedHash: localHash,
      },
      storage,
      options?.storage !== undefined,
    );

    return {
      status: 'pushed',
      data: canonicalLocal,
      summary: localSummary,
      contentHash: localHash,
      syncedAt: patched.syncedAt,
      htmlUrl: patched.htmlUrl,
    };
  } finally {
    releaseLock();
  }
}
