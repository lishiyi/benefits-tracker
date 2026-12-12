import {
  serializeAppDataForBackup,
  summarizeAppData,
  toCanonicalAppData,
  validateAppDataBackup,
  type AppDataSummary,
} from '../storage/backupValidator';
import type { StorageLike } from '../storage/localStore';
import type { AppData } from '../types/models';

/**
 * Isolated localStorage key for GitHub Gist credentials & sync metadata.
 * Kept strictly separate from `cardperk:app-data` and NEVER included in JSON backups or Gist payloads.
 */
export const GIST_CONFIG_STORAGE_KEY = 'cardperk:gist-sync-config';
export const GIST_DATA_FILENAME = 'cardperk-data.json';
export const GIST_DESCRIPTION = 'CardPerk Personal Backup (Private)';

const GITHUB_API_BASE = 'https://api.github.com';

export type SyncDirection = 'pull' | 'push';

export interface GistSyncConfig {
  token: string;
  gistId: string;
  lastSyncedAt?: string;
  lastSyncedDirection?: 'pull' | 'push' | 'create';
}

export type SyncConflictReason =
  | 'remote-newer'
  | 'local-newer'
  | 'diverged-same-timestamp'
  | 'invalid-timestamp';

export interface SyncConflictEvaluation {
  direction: SyncDirection;
  hasConflict: boolean;
  /** True when both sides have identical timestamps and identical canonical content. */
  inSync: boolean;
  reason?: SyncConflictReason;
  localSummary: AppDataSummary;
  remoteSummary: AppDataSummary;
  isLocalEmpty: boolean;
  isRemoteEmpty: boolean;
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
    }
  | {
      ok: false;
      error: string;
      statusCode?: number;
    };

export type PullFromGistResult =
  | {
      status: 'pulled' | 'in-sync';
      data: AppData;
      summary: AppDataSummary;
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
    };

export type PushToGistResult =
  | {
      status: 'pushed' | 'in-sync';
      data: AppData;
      summary: AppDataSummary;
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
    };

export interface GistFetchOptions {
  fetchImpl?: typeof fetch;
  now?: string;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
    return null;
  } catch {
    return null;
  }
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
    const sanitized: GistSyncConfig = {
      token: config.token.trim(),
      gistId: config.gistId.trim(),
      ...(config.lastSyncedAt ? { lastSyncedAt: config.lastSyncedAt } : {}),
      ...(config.lastSyncedDirection ? { lastSyncedDirection: config.lastSyncedDirection } : {}),
    };
    storage.setItem(GIST_CONFIG_STORAGE_KEY, JSON.stringify(sanitized));
    return true;
  } catch {
    return false;
  }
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

function isEmptyPortfolio(summary: AppDataSummary): boolean {
  return (
    summary.cardCount === 0 &&
    summary.benefitCount === 0 &&
    summary.benefitRecordCount === 0 &&
    summary.voucherCount === 0
  );
}

function serializeDataBodyWithoutTimestamp(data: AppData): string {
  const canonical = toCanonicalAppData(data);
  return JSON.stringify({
    schemaVersion: canonical.schemaVersion,
    cards: canonical.cards,
    benefits: canonical.benefits,
    benefitRecords: canonical.benefitRecords,
    vouchers: canonical.vouchers,
  });
}

/**
 * Pure conflict detection engine comparing local and remote `lastModified` timestamps
 * and canonical payloads before executing a Push or Pull.
 *
 * - On `push`: flags conflict if remote is strictly newer, timestamps match but content differs,
 *   or either timestamp is unparseable.
 * - On `pull`: flags conflict if local is strictly newer, timestamps match but content differs,
 *   or either timestamp is unparseable.
 */
export function evaluateSyncConflict(
  direction: SyncDirection,
  localData: AppData,
  remoteData: AppData,
): SyncConflictEvaluation {
  const localSummary = summarizeAppData(localData);
  const remoteSummary = summarizeAppData(remoteData);
  const isLocalEmpty = isEmptyPortfolio(localSummary);
  const isRemoteEmpty = isEmptyPortfolio(remoteSummary);

  const localMs = Date.parse(localData.lastModified);
  const remoteMs = Date.parse(remoteData.lastModified);

  if (Number.isNaN(localMs) || Number.isNaN(remoteMs)) {
    return {
      direction,
      hasConflict: true,
      inSync: false,
      reason: 'invalid-timestamp',
      localSummary,
      remoteSummary,
      isLocalEmpty,
      isRemoteEmpty,
    };
  }

  const sameBody =
    serializeDataBodyWithoutTimestamp(localData) === serializeDataBodyWithoutTimestamp(remoteData);

  if (localMs === remoteMs) {
    if (sameBody) {
      return {
        direction,
        hasConflict: false,
        inSync: true,
        localSummary,
        remoteSummary,
        isLocalEmpty,
        isRemoteEmpty,
      };
    }
    return {
      direction,
      hasConflict: true,
      inSync: false,
      reason: 'diverged-same-timestamp',
      localSummary,
      remoteSummary,
      isLocalEmpty,
      isRemoteEmpty,
    };
  }

  if (direction === 'push' && remoteMs > localMs) {
    return {
      direction,
      hasConflict: true,
      inSync: false,
      reason: 'remote-newer',
      localSummary,
      remoteSummary,
      isLocalEmpty,
      isRemoteEmpty,
    };
  }

  if (direction === 'pull' && localMs > remoteMs) {
    return {
      direction,
      hasConflict: true,
      inSync: false,
      reason: 'local-newer',
      localSummary,
      remoteSummary,
      isLocalEmpty,
      isRemoteEmpty,
    };
  }

  return {
    direction,
    hasConflict: false,
    inSync: false,
    localSummary,
    remoteSummary,
    isLocalEmpty,
    isRemoteEmpty,
  };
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

  const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
  const syncedAt = options?.now ?? new Date().toISOString();

  try {
    const response = await fetchImpl(`${GITHUB_API_BASE}/gists`, {
      method: 'POST',
      headers: buildGithubHeaders(trimmedToken, true),
      body: JSON.stringify({
        description: GIST_DESCRIPTION,
        public: false,
        files: {
          [GIST_DATA_FILENAME]: {
            content: serializeAppDataForBackup(localData),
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

    return {
      ok: true,
      gistId: payload.id,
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

    const validation = validateAppDataBackup(rawContent);
    if (!validation.ok) {
      return {
        ok: false,
        error: `云端 ${GIST_DATA_FILENAME} 校验失败：${validation.errors[0] ?? '数据格式无效'}`,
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
 * 1. Downloads and validates `cardperk-data.json` from Gist.
 * 2. Compares local vs remote `lastModified` via `evaluateSyncConflict('pull', ...)`.
 * 3. Returns `status: 'conflict'` (without overwriting) when local is newer or diverged, unless `force: true`.
 */
export async function pullFromGist(
  config: Pick<GistSyncConfig, 'token' | 'gistId'>,
  localData: AppData,
  options?: GistFetchOptions & { force?: boolean },
): Promise<PullFromGistResult> {
  const syncedAt = options?.now ?? new Date().toISOString();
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

  const conflict = evaluateSyncConflict('pull', localData, remote.data);
  if (conflict.hasConflict && !options?.force) {
    return {
      status: 'conflict',
      conflict,
      remoteData: remote.data,
      htmlUrl: remote.htmlUrl,
    };
  }

  return {
    status: conflict.inSync ? 'in-sync' : 'pulled',
    data: remote.data,
    summary: remote.summary,
    syncedAt,
    htmlUrl: remote.htmlUrl,
  };
}

/**
 * Safe Push workflow:
 * 1. Unless `force: true`, fetches remote `cardperk-data.json` first and checks `evaluateSyncConflict('push', ...)`.
 * 2. Returns `status: 'conflict'` (without issuing PATCH) when remote is newer or diverged.
 * 3. Uploads canonical, credential-free JSON when safe or forced.
 */
export async function pushToGist(
  config: Pick<GistSyncConfig, 'token' | 'gistId'>,
  localData: AppData,
  options?: GistFetchOptions & { force?: boolean },
): Promise<PushToGistResult> {
  const syncedAt = options?.now ?? new Date().toISOString();
  const canonicalLocal = toCanonicalAppData(localData);
  const localSummary = summarizeAppData(canonicalLocal);

  if (!options?.force) {
    const remote = await fetchRemoteGistData(config.token, config.gistId, options);
    if (!remote.ok) {
      return { status: 'error', error: remote.error, statusCode: remote.statusCode };
    }
    if (remote.hasDataFile) {
      const conflict = evaluateSyncConflict('push', canonicalLocal, remote.data);
      if (conflict.hasConflict) {
        return {
          status: 'conflict',
          conflict,
          remoteData: remote.data,
          htmlUrl: remote.htmlUrl,
        };
      }
      if (conflict.inSync) {
        return {
          status: 'in-sync',
          data: canonicalLocal,
          summary: localSummary,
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

  return {
    status: 'pushed',
    data: canonicalLocal,
    summary: localSummary,
    syncedAt: patched.syncedAt,
    htmlUrl: patched.htmlUrl,
  };
}
