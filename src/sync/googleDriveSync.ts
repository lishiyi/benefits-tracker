import {
  serializeAppDataForBackup,
  summarizeAppData,
  toCanonicalAppData,
  type AppDataSummary,
} from '../storage/backupValidator';
import type { LoadAppDataResult, StorageLike } from '../storage/localStore';
import type { AppData } from '../types/models';
import {
  SYNC_BUSY_ERROR_MESSAGE,
  SYNC_DATA_FILENAME,
  acquireSyncLock,
  buildLocalChangedDuringPullConflict,
  canAutoPush,
  computeAppDataContentHash,
  evaluateSyncConflict,
  getDefaultStorage,
  isSyncOperationInFlight,
  subscribeSyncLock,
  validateRemoteSyncPayload,
  type AutoPushSafetyContext,
  type SyncActionDirection,
  type SyncConflictEvaluation,
  type SyncOperationKind,
} from './syncCommon';

export { canAutoPush, type AutoPushSafetyContext };

/**
 * Isolated localStorage key for Google Drive sync metadata ONLY.
 * Strictly excludes OAuth `access_token`, which is kept exclusively in memory.
 */
export const GOOGLE_DRIVE_CONFIG_STORAGE_KEY = 'cardperk:gdrive-sync-config';
export const GOOGLE_DRIVE_DATA_FILENAME = SYNC_DATA_FILENAME;
export const GOOGLE_DRIVE_APPDATA_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
export const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';

const GOOGLE_DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const GOOGLE_DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';
const TOKEN_EXPIRY_BUFFER_MS = 60_000;
const GIS_LOAD_TIMEOUT_MS = 15_000;
const MULTIPART_BOUNDARY = 'cardperk_drive_appdata_boundary_v1';

export interface GoogleDriveSyncConfig {
  fileId: string;
  autoSync: boolean;
  lastSyncedAt?: string;
  lastSyncedDirection?: SyncActionDirection;
  lastSyncedHash?: string;
  customClientId: string;
}

export type GoogleAutoSyncState =
  | { status: 'idle'; message?: string; updatedAt?: string }
  | { status: 'syncing'; message: string; updatedAt?: string }
  | { status: 'synced'; message: string; updatedAt: string }
  | { status: 'paused-conflict'; message: string; updatedAt: string }
  | { status: 'paused-auth-expired'; message: string; updatedAt: string }
  | { status: 'paused-recovered'; message: string; updatedAt: string }
  | { status: 'paused-error'; message: string; updatedAt: string };

export interface GoogleDriveRuntimeSnapshot {
  connected: boolean;
  /** True when a previously valid in-memory OAuth token expired or was rejected (401) in this session. */
  authExpired: boolean;
  expiresAt: number | null;
  configVersion: number;
  autoSyncState: GoogleAutoSyncState;
}

export interface GoogleDriveFileMetadata {
  id: string;
  name?: string;
  modifiedTime?: string;
}

export interface GoogleDriveFetchOptions {
  fetchImpl?: typeof fetch;
  now?: string;
}

export interface GoogleDriveSyncOptions extends GoogleDriveFetchOptions {
  force?: boolean;
  storage?: StorageLike | null;
  /** Optional live local-data reader used to detect mid-flight local edits during pull. */
  getLatestLocalData?: () => AppData;
  /** Optional mutex operation tag (defaults to `'gdrive-push'` / `'gdrive-pull'`). */
  operationName?: SyncOperationKind;
}

export type GoogleTokenPromptMode = '' | 'consent' | 'select_account' | 'none';

export interface RequestGoogleTokenOptions {
  prompt?: GoogleTokenPromptMode;
  nowMs?: number;
}

export type RequestGoogleTokenResult =
  | {
      ok: true;
      accessToken: string;
      expiresAt: number;
    }
  | {
      ok: false;
      error: string;
      code?: string;
    };

export type FindDriveFileResult =
  | { ok: true; file: GoogleDriveFileMetadata | null }
  | { ok: false; error: string; statusCode?: number; authExpired?: boolean };

export type DownloadDriveFileResult =
  | {
      ok: true;
      fileId: string;
      data: AppData;
      summary: AppDataSummary;
      contentHash: string;
    }
  | {
      ok: false;
      error: string;
      statusCode?: number;
      notFound?: boolean;
      authExpired?: boolean;
    };

export type WriteDriveFileResult =
  | {
      ok: true;
      fileId: string;
      modifiedTime?: string;
      syncedAt: string;
    }
  | {
      ok: false;
      error: string;
      statusCode?: number;
      notFound?: boolean;
      authExpired?: boolean;
    };

export type PullFromGoogleDriveResult =
  | {
      status: 'pulled' | 'in-sync';
      data: AppData;
      summary: AppDataSummary;
      contentHash: string;
      fileId: string;
      syncedAt: string;
    }
  | {
      status: 'conflict';
      conflict: SyncConflictEvaluation;
      remoteData: AppData;
      fileId: string;
    }
  | {
      status: 'auth-expired';
      error: string;
      statusCode: 401;
    }
  | {
      status: 'error';
      error: string;
      statusCode?: number;
      busy?: boolean;
    };

export type PushToGoogleDriveResult =
  | {
      status: 'pushed' | 'in-sync';
      created?: boolean;
      data: AppData;
      summary: AppDataSummary;
      contentHash: string;
      fileId: string;
      syncedAt: string;
    }
  | {
      status: 'conflict';
      conflict: SyncConflictEvaluation;
      remoteData: AppData;
      fileId: string;
    }
  | {
      status: 'auth-expired';
      error: string;
      statusCode: 401;
    }
  | {
      status: 'error';
      error: string;
      statusCode?: number;
      busy?: boolean;
    };

// --- Minimal Google Identity Services (GIS) Token Model type declarations ---

export interface GisTokenResponse {
  access_token?: string;
  expires_in?: number | string;
  scope?: string;
  token_type?: string;
  error?: string;
  error_description?: string;
}

export interface GisTokenClientError {
  type?: 'popup_closed' | 'popup_failed_to_open' | 'unknown' | string;
  message?: string;
}

export interface GisTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string; hint?: string }) => void;
}

export interface GisOAuth2Namespace {
  initTokenClient: (config: {
    client_id: string;
    scope: string;
    callback: (response: GisTokenResponse) => void;
    error_callback?: (error: GisTokenClientError) => void;
  }) => GisTokenClient;
  revoke: (token: string, done?: () => void) => void;
}

interface GoogleGlobalNamespace {
  accounts?: {
    oauth2?: GisOAuth2Namespace;
  };
}

function getGoogleOAuth2(): GisOAuth2Namespace | null {
  const g = (globalThis as { google?: GoogleGlobalNamespace }).google;
  return g?.accounts?.oauth2 ?? null;
}

// --- Strictly in-memory OAuth token store (NEVER written to storage) ---

interface InMemoryTokenState {
  accessToken: string;
  expiresAt: number;
}

let inMemoryToken: InMemoryTokenState | null = null;
let lastTokenExpiredAt: number | null = null;
let configVersionCounter = 0;
let autoSyncState: GoogleAutoSyncState = { status: 'idle' };
let gisLoadPromise: Promise<GisOAuth2Namespace> | null = null;

const runtimeListeners = new Set<(snapshot: GoogleDriveRuntimeSnapshot) => void>();

function notifyRuntimeListeners(): void {
  const snapshot = getGoogleDriveRuntimeSnapshot();
  for (const listener of runtimeListeners) {
    listener(snapshot);
  }
}

/** Returns the valid in-memory Google OAuth access token, or `null` if missing or expiring within 60s. */
export function getGoogleAccessToken(nowMs: number = Date.now()): string | null {
  if (!inMemoryToken) {
    return null;
  }
  if (inMemoryToken.expiresAt - nowMs <= TOKEN_EXPIRY_BUFFER_MS) {
    lastTokenExpiredAt = inMemoryToken.expiresAt;
    inMemoryToken = null;
    notifyRuntimeListeners();
    return null;
  }
  return inMemoryToken.accessToken;
}

/** Returns whether a non-expiring in-memory Google access token is currently available. */
export function isGoogleTokenValid(nowMs: number = Date.now()): boolean {
  return getGoogleAccessToken(nowMs) !== null;
}

/** Sets the in-memory Google access token (for runtime auth completion and unit testing). */
export function setInMemoryGoogleToken(accessToken: string, expiresAt: number): void {
  const trimmed = accessToken.trim();
  if (!trimmed) {
    clearInMemoryGoogleToken();
    return;
  }
  inMemoryToken = { accessToken: trimmed, expiresAt };
  lastTokenExpiredAt = null;
  if (autoSyncState.status === 'paused-auth-expired') {
    autoSyncState = { status: 'idle' };
  }
  notifyRuntimeListeners();
}

/** Clears the in-memory Google access token without touching localStorage metadata. */
export function clearInMemoryGoogleToken(): void {
  if (inMemoryToken !== null || lastTokenExpiredAt !== null) {
    inMemoryToken = null;
    lastTokenExpiredAt = null;
    notifyRuntimeListeners();
  }
}

export function getGoogleDriveRuntimeSnapshot(nowMs: number = Date.now()): GoogleDriveRuntimeSnapshot {
  const isExpiredInMemory =
    inMemoryToken !== null && inMemoryToken.expiresAt - nowMs <= TOKEN_EXPIRY_BUFFER_MS;
  const valid = inMemoryToken !== null && !isExpiredInMemory;
  const authExpired = isExpiredInMemory || lastTokenExpiredAt !== null;
  return {
    connected: valid,
    authExpired,
    expiresAt: valid && inMemoryToken ? inMemoryToken.expiresAt : null,
    configVersion: configVersionCounter,
    autoSyncState,
  };
}

export function subscribeGoogleDriveRuntime(
  listener: (snapshot: GoogleDriveRuntimeSnapshot) => void,
): () => void {
  runtimeListeners.add(listener);
  return () => {
    runtimeListeners.delete(listener);
  };
}

export function setGoogleAutoSyncState(next: GoogleAutoSyncState): void {
  autoSyncState = next;
  notifyRuntimeListeners();
}

export function resetGoogleAutoSyncState(): void {
  if (autoSyncState.status !== 'idle') {
    autoSyncState = { status: 'idle' };
    notifyRuntimeListeners();
  }
}

// --- Config persistence (strictly non-sensitive metadata only) ---

export function getEnvGoogleClientId(): string {
  try {
    const raw = import.meta.env?.VITE_GOOGLE_CLIENT_ID;
    return typeof raw === 'string' ? raw.trim() : '';
  } catch {
    return '';
  }
}

/** Resolves effective Google OAuth Client ID: user-entered customClientId > VITE_GOOGLE_CLIENT_ID. */
export function resolveGoogleClientId(
  config?: Pick<GoogleDriveSyncConfig, 'customClientId'>,
  envClientId?: string,
): string {
  const custom = config?.customClientId?.trim() ?? '';
  if (custom.length > 0) {
    return custom;
  }
  if (envClientId !== undefined) {
    return envClientId.trim();
  }
  return getEnvGoogleClientId();
}

export function createEmptyGoogleDriveConfig(): GoogleDriveSyncConfig {
  return {
    fileId: '',
    autoSync: false,
    customClientId: '',
  };
}

export function loadGoogleDriveConfig(
  storage: StorageLike | null = getDefaultStorage(),
): GoogleDriveSyncConfig {
  const empty = createEmptyGoogleDriveConfig();
  if (!storage) {
    return empty;
  }
  try {
    const raw = storage.getItem(GOOGLE_DRIVE_CONFIG_STORAGE_KEY);
    if (!raw) {
      return empty;
    }
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return empty;
    }
    const obj = parsed as Record<string, unknown>;
    return {
      fileId: typeof obj.fileId === 'string' ? obj.fileId.trim() : '',
      autoSync: typeof obj.autoSync === 'boolean' ? obj.autoSync : false,
      lastSyncedAt: typeof obj.lastSyncedAt === 'string' ? obj.lastSyncedAt : undefined,
      lastSyncedDirection:
        obj.lastSyncedDirection === 'pull' ||
        obj.lastSyncedDirection === 'push' ||
        obj.lastSyncedDirection === 'create'
          ? obj.lastSyncedDirection
          : undefined,
      lastSyncedHash: typeof obj.lastSyncedHash === 'string' ? obj.lastSyncedHash : undefined,
      customClientId: typeof obj.customClientId === 'string' ? obj.customClientId.trim() : '',
    };
  } catch {
    return empty;
  }
}

/**
 * Persists strictly whitelisted non-sensitive Google Drive sync metadata.
 * Never writes `access_token` or any OAuth secret into `localStorage`.
 */
export function saveGoogleDriveConfig(
  config: GoogleDriveSyncConfig,
  storage: StorageLike | null = getDefaultStorage(),
): boolean {
  if (!storage) {
    return false;
  }
  try {
    const sanitized: GoogleDriveSyncConfig = {
      fileId: config.fileId.trim(),
      autoSync: Boolean(config.autoSync),
      customClientId: config.customClientId.trim(),
      ...(config.lastSyncedAt ? { lastSyncedAt: config.lastSyncedAt } : {}),
      ...(config.lastSyncedDirection ? { lastSyncedDirection: config.lastSyncedDirection } : {}),
      ...(config.lastSyncedHash ? { lastSyncedHash: config.lastSyncedHash } : {}),
    };
    storage.setItem(GOOGLE_DRIVE_CONFIG_STORAGE_KEY, JSON.stringify(sanitized));
    configVersionCounter += 1;
    notifyRuntimeListeners();
    return true;
  } catch {
    return false;
  }
}

function hasStoredGoogleDriveConfig(storage: StorageLike | null): boolean {
  if (!storage) {
    return false;
  }
  try {
    return storage.getItem(GOOGLE_DRIVE_CONFIG_STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

/**
 * Reads the latest persisted Google Drive config before merging a minimal patch,
 * preventing stale pre-request snapshots from overwriting concurrent edits to `autoSync`
 * or `customClientId`.
 */
export function patchGoogleDriveConfig(
  patch: Partial<GoogleDriveSyncConfig>,
  storage: StorageLike | null = getDefaultStorage(),
): GoogleDriveSyncConfig {
  const latest = loadGoogleDriveConfig(storage);
  const next: GoogleDriveSyncConfig = {
    ...latest,
    ...patch,
  };
  saveGoogleDriveConfig(next, storage);
  return next;
}

/**
 * Disables Google Drive `autoSync` and clears `lastSyncedHash` after destructive local resets
 * (`CLEAR_ALL_DATA` / `LOAD_DEMO_DATA`) or pulling data from another cloud provider.
 * Returns `true` if `autoSync` was previously enabled.
 */
export function disableGoogleAutoSyncAndClearBaseline(
  storage: StorageLike | null = getDefaultStorage(),
): boolean {
  const latest = loadGoogleDriveConfig(storage);
  const wasAutoSyncEnabled = latest.autoSync;
  if (hasStoredGoogleDriveConfig(storage) || latest.autoSync || latest.lastSyncedHash) {
    saveGoogleDriveConfig(
      {
        ...latest,
        autoSync: false,
        lastSyncedHash: undefined,
      },
      storage,
    );
  }
  resetGoogleAutoSyncState();
  return wasAutoSyncEnabled;
}

export function clearGoogleDriveConfig(
  storage: StorageLike | null = getDefaultStorage(),
): boolean {
  if (!storage) {
    return false;
  }
  try {
    storage.removeItem(GOOGLE_DRIVE_CONFIG_STORAGE_KEY);
    configVersionCounter += 1;
    notifyRuntimeListeners();
    return true;
  } catch {
    return false;
  }
}

// --- On-demand Google Identity Services (GIS) loader & OAuth helpers ---

/**
 * Lazily injects `https://accounts.google.com/gsi/client` with singleton deduplication.
 * Never blocks initial page load and surfaces clear Chinese errors when offline or blocked.
 */
export function loadGoogleIdentityServices(): Promise<GisOAuth2Namespace> {
  const existingOAuth2 = getGoogleOAuth2();
  if (existingOAuth2 && typeof existingOAuth2.initTokenClient === 'function') {
    return Promise.resolve(existingOAuth2);
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return Promise.reject(
      new Error('当前处于离线状态，无法加载 Google 登录服务，请恢复网络连接后重试。'),
    );
  }

  if (typeof document === 'undefined') {
    return Promise.reject(new Error('当前运行环境不支持加载 Google Identity Services。'));
  }

  if (gisLoadPromise) {
    return gisLoadPromise;
  }

  gisLoadPromise = new Promise<GisOAuth2Namespace>((resolve, reject) => {
    let settled = false;
    const finishError = (message: string) => {
      if (settled) return;
      settled = true;
      gisLoadPromise = null;
      reject(new Error(message));
    };

    const finishSuccess = () => {
      if (settled) return;
      const oauth2 = getGoogleOAuth2();
      if (oauth2 && typeof oauth2.initTokenClient === 'function') {
        settled = true;
        resolve(oauth2);
      } else {
        finishError('Google 登录脚本已加载，但未检测到 OAuth2 接口，请刷新页面后重试。');
      }
    };

    const timer = globalThis.setTimeout(() => {
      finishError('加载 Google 登录服务超时，请检查网络环境或稍后重试。');
    }, GIS_LOAD_TIMEOUT_MS);

    const existingScript = document.querySelector<HTMLScriptElement>(
      `script[src="${GIS_SCRIPT_URL}"]`,
    );

    const script = existingScript ?? document.createElement('script');
    const onLoad = () => {
      globalThis.clearTimeout(timer);
      finishSuccess();
    };
    const onError = () => {
      globalThis.clearTimeout(timer);
      if (!existingScript && script.parentNode) {
        script.parentNode.removeChild(script);
      }
      finishError('无法加载 Google 登录服务（accounts.google.com），请检查网络或代理设置后重试。');
    };

    script.addEventListener('load', onLoad, { once: true });
    script.addEventListener('error', onError, { once: true });

    if (!existingScript) {
      script.src = GIS_SCRIPT_URL;
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
  });

  return gisLoadPromise;
}

function mapGisPopupError(error: GisTokenClientError): { message: string; code: string } {
  const code = error.type ?? 'unknown';
  switch (code) {
    case 'popup_failed_to_open':
      return {
        code,
        message:
          'Google 授权弹窗被浏览器或 PWA 拦截，请允许本站弹出窗口后重试（iOS 主屏幕应用如无法弹窗，请在 Safari 中打开完成授权）。',
      };
    case 'popup_closed':
      return {
        code,
        message: '你关闭了 Google 授权窗口，未完成连接。',
      };
    default:
      return {
        code,
        message: error.message
          ? `Google 授权失败：${error.message}`
          : 'Google 授权弹窗未能完成，请允许弹窗后重试。',
      };
  }
}

function mapGisOAuthResponseError(
  errorCode: string,
  description?: string,
): { message: string; code: string } {
  switch (errorCode) {
    case 'access_denied':
      return {
        code: errorCode,
        message: '你取消或拒绝了 Google Drive 授权请求，未连接账号。',
      };
    case 'interaction_required':
    case 'login_required':
    case 'consent_required':
      return {
        code: errorCode,
        message: '需要交互确认 Google 登录授权，请点击「连接 Google 账号」。',
      };
    case 'invalid_client':
      return {
        code: errorCode,
        message: 'Google OAuth Client ID 无效，或当前站点域名未添加到已授权的 JavaScript 来源。',
      };
    default:
      return {
        code: errorCode,
        message: description
          ? `Google 授权返回错误（${errorCode}）：${description}`
          : `Google 授权返回错误（${errorCode}），请稍后重试。`,
      };
  }
}

/**
 * Requests a short-lived Google OAuth access token scoped exclusively to `drive.appdata`.
 * Stores the token strictly in memory with `expiresAt` tracking.
 */
export async function requestGoogleAccessToken(
  clientId: string,
  options?: RequestGoogleTokenOptions,
): Promise<RequestGoogleTokenResult> {
  const trimmedClientId = clientId.trim();
  if (!trimmedClientId) {
    return {
      ok: false,
      code: 'missing_client_id',
      error: '请先配置 Google OAuth Client ID（环境变量 VITE_GOOGLE_CLIENT_ID 或展开「高级设置」填写）。',
    };
  }

  let oauth2: GisOAuth2Namespace;
  try {
    oauth2 = await loadGoogleIdentityServices();
  } catch (err) {
    return {
      ok: false,
      code: 'gis_load_failed',
      error: err instanceof Error ? err.message : '加载 Google 登录服务失败。',
    };
  }

  const prompt: GoogleTokenPromptMode = options?.prompt ?? 'consent';

  return new Promise<RequestGoogleTokenResult>((resolve) => {
    let settled = false;
    const settle = (result: RequestGoogleTokenResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    try {
      const tokenClient = oauth2.initTokenClient({
        client_id: trimmedClientId,
        scope: GOOGLE_DRIVE_APPDATA_SCOPE,
        callback: (response: GisTokenResponse) => {
          if (response.error) {
            const mapped = mapGisOAuthResponseError(response.error, response.error_description);
            settle({ ok: false, error: mapped.message, code: mapped.code });
            return;
          }
          if (!response.access_token) {
            settle({
              ok: false,
              code: 'empty_token',
              error: 'Google 授权未返回有效的访问令牌，请重试。',
            });
            return;
          }
          const expiresInSeconds = Number(response.expires_in);
          const validDurationSec =
            Number.isFinite(expiresInSeconds) && expiresInSeconds > 0 ? expiresInSeconds : 3600;
          const nowMs = options?.nowMs ?? Date.now();
          const expiresAt = nowMs + validDurationSec * 1000;
          setInMemoryGoogleToken(response.access_token, expiresAt);
          resetGoogleAutoSyncState();
          settle({ ok: true, accessToken: response.access_token, expiresAt });
        },
        error_callback: (error: GisTokenClientError) => {
          const mapped = mapGisPopupError(error);
          settle({ ok: false, error: mapped.message, code: mapped.code });
        },
      });

      tokenClient.requestAccessToken({ prompt });
    } catch (err) {
      settle({
        ok: false,
        code: 'init_failed',
        error: `启动 Google 授权失败：${err instanceof Error ? err.message : String(err)}`,
      });
    }
  });
}

/** Revokes the Google OAuth access token via GIS (if loaded) and clears in-memory credentials. */
export async function revokeGoogleAccessToken(token?: string): Promise<void> {
  const targetToken = (token ?? inMemoryToken?.accessToken ?? '').trim();
  clearInMemoryGoogleToken();
  resetGoogleAutoSyncState();

  if (!targetToken) {
    return;
  }

  const oauth2 = getGoogleOAuth2();
  if (!oauth2 || typeof oauth2.revoke !== 'function') {
    return;
  }

  await new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const timer = globalThis.setTimeout(done, 3000);
    try {
      oauth2.revoke(targetToken, () => {
        globalThis.clearTimeout(timer);
        done();
      });
    } catch {
      globalThis.clearTimeout(timer);
      done();
    }
  });
}

// --- Google Drive REST API v3 (appDataFolder) operations ---

function buildDriveAuthHeaders(accessToken: string, contentType?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken.trim()}`,
  };
  if (contentType) {
    headers['Content-Type'] = contentType;
  }
  return headers;
}

async function readDriveErrorMessage(response: Response): Promise<string | undefined> {
  try {
    const body = (await response.json()) as {
      error?: { message?: unknown } | string;
    };
    if (typeof body.error === 'string') {
      return body.error;
    }
    if (body.error && typeof body.error.message === 'string') {
      return body.error.message;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function mapDriveHttpError(status: number, apiMessage?: string): string {
  switch (status) {
    case 401:
      return 'Google 授权已过期或被撤销，请重新连接 Google 账号。';
    case 403:
      return apiMessage
        ? `Google Drive 拒绝访问（403）：${apiMessage}`
        : 'Google Drive 拒绝访问（403），请确认已启用 Google Drive API 且配额充足。';
    case 404:
      return '云端同步文件不存在或已被移除（404）。';
    case 429:
      return 'Google Drive 请求过于频繁（429），请稍后再试。';
    default:
      return apiMessage
        ? `Google Drive API 请求失败（HTTP ${status}）：${apiMessage}`
        : `Google Drive API 请求失败（HTTP ${status}）。`;
  }
}

function handleUnauthorized(): void {
  lastTokenExpiredAt = inMemoryToken?.expiresAt ?? Date.now();
  inMemoryToken = null;
  notifyRuntimeListeners();
}

/** Searches `appDataFolder` for `cardperk-data.json`, preferring the most recently modified file. */
export async function findGoogleDriveDataFile(
  accessToken: string,
  options?: GoogleDriveFetchOptions,
): Promise<FindDriveFileResult> {
  const trimmedToken = accessToken.trim();
  if (!trimmedToken) {
    return {
      ok: false,
      authExpired: true,
      statusCode: 401,
      error: '尚未连接 Google 账号，请先授权登录。',
    };
  }

  const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
  const params = new URLSearchParams({
    spaces: 'appDataFolder',
    q: `name='${GOOGLE_DRIVE_DATA_FILENAME}' and trashed=false`,
    fields: 'files(id,name,modifiedTime)',
    orderBy: 'modifiedTime desc',
  });

  try {
    const response = await fetchImpl(`${GOOGLE_DRIVE_FILES_API}?${params.toString()}`, {
      method: 'GET',
      headers: buildDriveAuthHeaders(trimmedToken),
      cache: 'no-store',
    });

    if (response.status === 401) {
      handleUnauthorized();
      return {
        ok: false,
        authExpired: true,
        statusCode: 401,
        error: mapDriveHttpError(401),
      };
    }

    if (!response.ok) {
      const apiMsg = await readDriveErrorMessage(response);
      return {
        ok: false,
        statusCode: response.status,
        error: mapDriveHttpError(response.status, apiMsg),
      };
    }

    const payload = (await response.json()) as { files?: GoogleDriveFileMetadata[] };
    const firstFile = Array.isArray(payload.files)
      ? payload.files.find((item) => typeof item?.id === 'string' && item.id.trim().length > 0) ??
        null
      : null;

    return { ok: true, file: firstFile };
  } catch (err) {
    return {
      ok: false,
      error: `网络请求失败：${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/** Downloads `cardperk-data.json` by `fileId` and strictly validates it via `backupValidator.ts`. */
export async function downloadGoogleDriveFile(
  accessToken: string,
  fileId: string,
  options?: GoogleDriveFetchOptions,
): Promise<DownloadDriveFileResult> {
  const trimmedToken = accessToken.trim();
  const trimmedFileId = fileId.trim();
  if (!trimmedToken) {
    return {
      ok: false,
      authExpired: true,
      statusCode: 401,
      error: '尚未连接 Google 账号，请先授权登录。',
    };
  }
  if (!trimmedFileId) {
    return { ok: false, notFound: true, statusCode: 404, error: '未指定云端文件 ID。' };
  }

  const fetchImpl = options?.fetchImpl ?? globalThis.fetch;

  try {
    const response = await fetchImpl(
      `${GOOGLE_DRIVE_FILES_API}/${encodeURIComponent(trimmedFileId)}?alt=media`,
      {
        method: 'GET',
        headers: buildDriveAuthHeaders(trimmedToken),
        cache: 'no-store',
      },
    );

    if (response.status === 401) {
      handleUnauthorized();
      return {
        ok: false,
        authExpired: true,
        statusCode: 401,
        error: mapDriveHttpError(401),
      };
    }

    if (response.status === 404) {
      return {
        ok: false,
        notFound: true,
        statusCode: 404,
        error: mapDriveHttpError(404),
      };
    }

    if (!response.ok) {
      const apiMsg = await readDriveErrorMessage(response);
      return {
        ok: false,
        statusCode: response.status,
        error: mapDriveHttpError(response.status, apiMsg),
      };
    }

    const rawContent = await response.text();
    const validation = validateRemoteSyncPayload(rawContent, GOOGLE_DRIVE_DATA_FILENAME);
    if (!validation.ok) {
      return {
        ok: false,
        error: validation.error,
      };
    }

    return {
      ok: true,
      fileId: trimmedFileId,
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

/** Creates a new `cardperk-data.json` file inside `appDataFolder` via multipart upload. */
export async function createGoogleDriveFile(
  accessToken: string,
  localData: AppData,
  options?: GoogleDriveFetchOptions,
): Promise<WriteDriveFileResult> {
  const trimmedToken = accessToken.trim();
  if (!trimmedToken) {
    return {
      ok: false,
      authExpired: true,
      statusCode: 401,
      error: '尚未连接 Google 账号，请先授权登录。',
    };
  }

  const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
  const syncedAt = options?.now ?? new Date().toISOString();

  const metadata = JSON.stringify({
    name: GOOGLE_DRIVE_DATA_FILENAME,
    parents: ['appDataFolder'],
    mimeType: 'application/json',
  });
  const mediaBody = serializeAppDataForBackup(localData);

  const multipartBody = [
    `--${MULTIPART_BOUNDARY}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    metadata,
    `--${MULTIPART_BOUNDARY}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    mediaBody,
    `--${MULTIPART_BOUNDARY}--`,
  ].join('\r\n');

  try {
    const response = await fetchImpl(
      `${GOOGLE_DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,modifiedTime`,
      {
        method: 'POST',
        headers: buildDriveAuthHeaders(
          trimmedToken,
          `multipart/related; boundary=${MULTIPART_BOUNDARY}`,
        ),
        body: multipartBody,
      },
    );

    if (response.status === 401) {
      handleUnauthorized();
      return {
        ok: false,
        authExpired: true,
        statusCode: 401,
        error: mapDriveHttpError(401),
      };
    }

    if (!response.ok) {
      const apiMsg = await readDriveErrorMessage(response);
      return {
        ok: false,
        statusCode: response.status,
        error: mapDriveHttpError(response.status, apiMsg),
      };
    }

    const payload = (await response.json()) as { id?: string; modifiedTime?: string };
    if (!payload.id) {
      return { ok: false, error: 'Google Drive 未返回新创建的文件 ID。' };
    }

    return {
      ok: true,
      fileId: payload.id,
      modifiedTime: payload.modifiedTime,
      syncedAt,
    };
  } catch (err) {
    return {
      ok: false,
      error: `网络请求失败：${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/** Updates an existing `cardperk-data.json` file via PATCH media upload. */
export async function updateGoogleDriveFile(
  accessToken: string,
  fileId: string,
  localData: AppData,
  options?: GoogleDriveFetchOptions,
): Promise<WriteDriveFileResult> {
  const trimmedToken = accessToken.trim();
  const trimmedFileId = fileId.trim();
  if (!trimmedToken) {
    return {
      ok: false,
      authExpired: true,
      statusCode: 401,
      error: '尚未连接 Google 账号，请先授权登录。',
    };
  }
  if (!trimmedFileId) {
    return { ok: false, notFound: true, statusCode: 404, error: '未指定云端文件 ID。' };
  }

  const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
  const syncedAt = options?.now ?? new Date().toISOString();

  try {
    const response = await fetchImpl(
      `${GOOGLE_DRIVE_UPLOAD_API}/${encodeURIComponent(trimmedFileId)}?uploadType=media&fields=id,modifiedTime`,
      {
        method: 'PATCH',
        headers: buildDriveAuthHeaders(trimmedToken, 'application/json; charset=UTF-8'),
        body: serializeAppDataForBackup(localData),
      },
    );

    if (response.status === 401) {
      handleUnauthorized();
      return {
        ok: false,
        authExpired: true,
        statusCode: 401,
        error: mapDriveHttpError(401),
      };
    }

    if (response.status === 404) {
      return {
        ok: false,
        notFound: true,
        statusCode: 404,
        error: mapDriveHttpError(404),
      };
    }

    if (!response.ok) {
      const apiMsg = await readDriveErrorMessage(response);
      return {
        ok: false,
        statusCode: response.status,
        error: mapDriveHttpError(response.status, apiMsg),
      };
    }

    const payload = (await response.json()) as { id?: string; modifiedTime?: string };
    return {
      ok: true,
      fileId: payload.id ?? trimmedFileId,
      modifiedTime: payload.modifiedTime,
      syncedAt,
    };
  } catch (err) {
    return {
      ok: false,
      error: `网络请求失败：${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

// --- High-level Bidirectional Sync Workflows ---

type ResolvedRemoteDriveState =
  | {
      status: 'found';
      fileId: string;
      data: AppData;
      summary: AppDataSummary;
      contentHash: string;
    }
  | { status: 'missing' }
  | { status: 'auth-expired'; error: string; statusCode: 401 }
  | { status: 'error'; error: string; statusCode?: number };

function resolveGoogleDriveBaselineHash(
  fallbackConfig: GoogleDriveSyncConfig,
  storage: StorageLike | null,
  hadStoredConfigAtStart: boolean,
): string | undefined {
  if (hasStoredGoogleDriveConfig(storage)) {
    const storedHash = loadGoogleDriveConfig(storage).lastSyncedHash?.trim() || undefined;
    if (hadStoredConfigAtStart || storedHash) {
      return storedHash;
    }
  }
  return fallbackConfig.lastSyncedHash?.trim() || undefined;
}

function persistConfigPatch(
  patch: Partial<GoogleDriveSyncConfig>,
  storage: StorageLike | null,
): GoogleDriveSyncConfig {
  return patchGoogleDriveConfig(patch, storage);
}

/**
 * Resolves and downloads the remote `cardperk-data.json`, automatically recovering from stale `fileId` (404).
 */
async function resolveAndDownloadRemoteFile(
  accessToken: string,
  config: GoogleDriveSyncConfig,
  storage: StorageLike | null,
  options?: GoogleDriveFetchOptions,
): Promise<ResolvedRemoteDriveState> {
  const cachedFileId = config.fileId.trim();

  if (cachedFileId) {
    const direct = await downloadGoogleDriveFile(accessToken, cachedFileId, options);
    if (direct.ok) {
      return {
        status: 'found',
        fileId: direct.fileId,
        data: direct.data,
        summary: direct.summary,
        contentHash: direct.contentHash,
      };
    }
    if (direct.authExpired) {
      return { status: 'auth-expired', error: direct.error, statusCode: 401 };
    }
    if (!direct.notFound) {
      return { status: 'error', error: direct.error, statusCode: direct.statusCode };
    }
    // Cached fileId returned 404: clear stale fileId and rediscover via list query.
    persistConfigPatch({ fileId: '' }, storage);
  }

  const found = await findGoogleDriveDataFile(accessToken, options);
  if (!found.ok) {
    if (found.authExpired) {
      return { status: 'auth-expired', error: found.error, statusCode: 401 };
    }
    return { status: 'error', error: found.error, statusCode: found.statusCode };
  }

  if (!found.file) {
    return { status: 'missing' };
  }

  const downloaded = await downloadGoogleDriveFile(accessToken, found.file.id, options);
  if (!downloaded.ok) {
    if (downloaded.authExpired) {
      return { status: 'auth-expired', error: downloaded.error, statusCode: 401 };
    }
    if (downloaded.notFound) {
      return { status: 'missing' };
    }
    return { status: 'error', error: downloaded.error, statusCode: downloaded.statusCode };
  }

  // Cache newly discovered fileId immediately.
  if (downloaded.fileId !== cachedFileId) {
    persistConfigPatch({ fileId: downloaded.fileId }, storage);
  }

  return {
    status: 'found',
    fileId: downloaded.fileId,
    data: downloaded.data,
    summary: downloaded.summary,
    contentHash: downloaded.contentHash,
  };
}

/**
 * Safe Pull from Google Drive `appDataFolder`:
 * 1. Acquires the module-level sync mutex lock so auto/manual operations never run concurrently.
 * 2. Resolves `cardperk-data.json` (auto-recovering on stale 404 `fileId`) and validates schema strictly.
 * 3. Detects mid-flight local edits and evaluates 3-way conflict via `evaluateSyncConflict('pull', ...)`.
 * 4. Returns `status: 'conflict'` without overwriting when conflicted, unless `force: true`.
 */
export async function pullFromGoogleDrive(
  accessToken: string,
  config: GoogleDriveSyncConfig,
  localData: AppData,
  options?: GoogleDriveSyncOptions,
): Promise<PullFromGoogleDriveResult> {
  const releaseLock = acquireSyncLock(options?.operationName ?? 'gdrive-pull');
  if (!releaseLock) {
    return { status: 'error', busy: true, error: SYNC_BUSY_ERROR_MESSAGE };
  }

  try {
    const syncedAt = options?.now ?? new Date().toISOString();
    const storage = options?.storage === undefined ? getDefaultStorage() : options.storage;
    const hadStoredConfigAtStart = hasStoredGoogleDriveConfig(storage);
    const initialLocalHash = computeAppDataContentHash(localData);

    const remote = await resolveAndDownloadRemoteFile(accessToken, config, storage, options);
    if (remote.status === 'auth-expired') {
      return remote;
    }
    if (remote.status === 'error') {
      return remote;
    }
    if (remote.status === 'missing') {
      return {
        status: 'error',
        error: `Google Drive 应用专属空间中尚未找到 ${GOOGLE_DRIVE_DATA_FILENAME}，请先点击「上传到云端」。`,
      };
    }

    const baselineHash = resolveGoogleDriveBaselineHash(config, storage, hadStoredConfigAtStart);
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
        fileId: remote.fileId,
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
        fileId: remote.fileId,
      };
    }

    persistConfigPatch(
      {
        fileId: remote.fileId,
        lastSyncedAt: syncedAt,
        lastSyncedDirection: 'pull',
        lastSyncedHash: remote.contentHash,
      },
      storage,
    );

    return {
      status: conflict.inSync ? 'in-sync' : 'pulled',
      data: remote.data,
      summary: remote.summary,
      contentHash: remote.contentHash,
      fileId: remote.fileId,
      syncedAt,
    };
  } finally {
    releaseLock();
  }
}

/**
 * Safe Push to Google Drive `appDataFolder`:
 * 1. Acquires the module-level sync mutex lock so auto/manual operations never run concurrently.
 * 2. Unless `force: true`, checks remote `cardperk-data.json` first and runs 3-way `evaluateSyncConflict('push', ...)`.
 * 3. Returns `status: 'conflict'` (without issuing PATCH/POST) when conflicted or empty-local-overwrite.
 * 4. Creates the file via multipart upload if absent, or updates via PATCH media upload (recovering from 404).
 */
export async function pushToGoogleDrive(
  accessToken: string,
  config: GoogleDriveSyncConfig,
  localData: AppData,
  options?: GoogleDriveSyncOptions,
): Promise<PushToGoogleDriveResult> {
  const releaseLock = acquireSyncLock(options?.operationName ?? 'gdrive-push');
  if (!releaseLock) {
    return { status: 'error', busy: true, error: SYNC_BUSY_ERROR_MESSAGE };
  }

  try {
    const syncedAt = options?.now ?? new Date().toISOString();
    const storage = options?.storage === undefined ? getDefaultStorage() : options.storage;
    const hadStoredConfigAtStart = hasStoredGoogleDriveConfig(storage);
    const canonicalLocal = toCanonicalAppData(localData);
    const localSummary = summarizeAppData(canonicalLocal);
    const localHash = computeAppDataContentHash(canonicalLocal);

    let targetFileId = config.fileId.trim();

    if (!options?.force) {
      const remote = await resolveAndDownloadRemoteFile(accessToken, config, storage, options);
      if (remote.status === 'auth-expired') {
        return remote;
      }
      if (remote.status === 'error') {
        return remote;
      }

      if (remote.status === 'found') {
        targetFileId = remote.fileId;
        const baselineHash = resolveGoogleDriveBaselineHash(
          config,
          storage,
          hadStoredConfigAtStart,
        );
        const conflict = evaluateSyncConflict('push', canonicalLocal, remote.data, {
          lastSyncedHash: baselineHash,
        });
        if (conflict.hasConflict) {
          return {
            status: 'conflict',
            conflict,
            remoteData: remote.data,
            fileId: remote.fileId,
          };
        }
        if (conflict.inSync) {
          persistConfigPatch(
            {
              fileId: remote.fileId,
              lastSyncedAt: syncedAt,
              lastSyncedDirection: 'push',
              lastSyncedHash: localHash,
            },
            storage,
          );
          return {
            status: 'in-sync',
            data: canonicalLocal,
            summary: localSummary,
            contentHash: localHash,
            fileId: remote.fileId,
            syncedAt,
          };
        }
      } else {
        targetFileId = '';
      }
    }

    // If we have a fileId, attempt PATCH first; recover cleanly on 404.
    if (targetFileId) {
      const patched = await updateGoogleDriveFile(accessToken, targetFileId, canonicalLocal, {
        fetchImpl: options?.fetchImpl,
        now: syncedAt,
      });

      if (patched.ok) {
        persistConfigPatch(
          {
            fileId: patched.fileId,
            lastSyncedAt: patched.syncedAt,
            lastSyncedDirection: 'push',
            lastSyncedHash: localHash,
          },
          storage,
        );
        return {
          status: 'pushed',
          data: canonicalLocal,
          summary: localSummary,
          contentHash: localHash,
          fileId: patched.fileId,
          syncedAt: patched.syncedAt,
        };
      }

      if (patched.authExpired) {
        return { status: 'auth-expired', error: patched.error, statusCode: 401 };
      }

      if (!patched.notFound) {
        return { status: 'error', error: patched.error, statusCode: patched.statusCode };
      }

      // Stale fileId (404): clear it and fall through to rediscover or create.
      persistConfigPatch({ fileId: '' }, storage);
      targetFileId = '';
    }

    // When forcing without a valid cached fileId, check if a file already exists to avoid duplicates.
    if (options?.force) {
      const existing = await findGoogleDriveDataFile(accessToken, options);
      if (!existing.ok) {
        if (existing.authExpired) {
          return { status: 'auth-expired', error: existing.error, statusCode: 401 };
        }
        return { status: 'error', error: existing.error, statusCode: existing.statusCode };
      }
      if (existing.file) {
        const patched = await updateGoogleDriveFile(accessToken, existing.file.id, canonicalLocal, {
          fetchImpl: options?.fetchImpl,
          now: syncedAt,
        });
        if (patched.ok) {
          persistConfigPatch(
            {
              fileId: patched.fileId,
              lastSyncedAt: patched.syncedAt,
              lastSyncedDirection: 'push',
              lastSyncedHash: localHash,
            },
            storage,
          );
          return {
            status: 'pushed',
            data: canonicalLocal,
            summary: localSummary,
            contentHash: localHash,
            fileId: patched.fileId,
            syncedAt: patched.syncedAt,
          };
        }
        if (patched.authExpired) {
          return { status: 'auth-expired', error: patched.error, statusCode: 401 };
        }
        if (!patched.notFound) {
          return { status: 'error', error: patched.error, statusCode: patched.statusCode };
        }
      }
    }

    // Create brand-new file in appDataFolder via multipart upload.
    const created = await createGoogleDriveFile(accessToken, canonicalLocal, {
      fetchImpl: options?.fetchImpl,
      now: syncedAt,
    });
    if (!created.ok) {
      if (created.authExpired) {
        return { status: 'auth-expired', error: created.error, statusCode: 401 };
      }
      return { status: 'error', error: created.error, statusCode: created.statusCode };
    }

    persistConfigPatch(
      {
        fileId: created.fileId,
        lastSyncedAt: created.syncedAt,
        lastSyncedDirection: 'create',
        lastSyncedHash: localHash,
      },
      storage,
    );

    return {
      status: 'pushed',
      created: true,
      data: canonicalLocal,
      summary: localSummary,
      contentHash: localHash,
      fileId: created.fileId,
      syncedAt: created.syncedAt,
    };
  } finally {
    releaseLock();
  }
}

// --- Debounced Auto-Sync Controller (mutex-safe + dirty-reschedule on finally) ---

export const DEFAULT_GOOGLE_AUTO_SYNC_DEBOUNCE_MS = 2500;

export interface GoogleAutoSyncControllerOptions {
  getLatestData: () => AppData;
  getLoadStatus?: () => LoadAppDataResult['status'];
  isReadOnly?: () => boolean;
  debounceMs?: number;
  storage?: StorageLike | null;
  fetchImpl?: typeof fetch;
  now?: () => string;
  nowMs?: () => number;
}

export interface GoogleAutoSyncController {
  /** Evaluates current state and schedules a debounced auto-upload when dirty and eligible. */
  scheduleIfDirty: () => boolean;
  /** Returns true when a debounced auto-push is queued or unpushed dirty edits await auto-sync. */
  hasPending: () => boolean;
  /** Cancels any pending debounce timer without disposing subscriptions. */
  cancel: () => void;
  /** Disposes timers and runtime/mutex subscriptions. */
  dispose: () => void;
}

const RECOVERED_AUTO_SYNC_PAUSED_MESSAGE =
  '本地数据处于降级恢复状态，已暂停自动上传以防覆盖云端备份；请先从云端拉取完整备份，或手动确认本地数据正常后再恢复同步。';

/**
 * Framework-agnostic debounced auto-upload controller for Google Drive AppData:
 * - Strictly enforces `canAutoPush` (`'recovered'` / `'future-version'` / read-only never auto-push).
 * - Strictly mutually exclusive with manual Drive/Gist operations via the module-level sync mutex.
 * - On `finally`, if `autoSync` remains enabled, no conflict/auth/error pause occurred, and the latest
 *   local content hash still differs from `lastSyncedHash`, automatically reschedules another upload
 *   so edits made while a request was in flight are never dropped.
 */
export function createGoogleAutoSyncController(
  options: GoogleAutoSyncControllerOptions,
): GoogleAutoSyncController {
  const debounceMs = options.debounceMs ?? DEFAULT_GOOGLE_AUTO_SYNC_DEBOUNCE_MS;
  const resolveStorage = () =>
    options.storage === undefined ? getDefaultStorage() : options.storage;
  const resolveNow = () => options.now?.() ?? new Date().toISOString();
  const resolveNowMs = () => options.nowMs?.() ?? Date.now();

  let timerId: ReturnType<typeof globalThis.setTimeout> | null = null;
  let pausedForHash: string | null = null;
  let pendingRescheduleOnUnlock = false;
  let disposed = false;

  const clearTimer = () => {
    if (timerId !== null) {
      globalThis.clearTimeout(timerId);
      timerId = null;
    }
  };

  const getLoadStatus = (): LoadAppDataResult['status'] | undefined => options.getLoadStatus?.();

  const isAutoPushAllowed = (): boolean =>
    canAutoPush({
      loadStatus: getLoadStatus(),
      isReadOnly: options.isReadOnly?.(),
    });

  const surfaceRecoveredPauseIfNeeded = (storage: StorageLike | null, nowMs: number): void => {
    if (getLoadStatus() !== 'recovered') {
      return;
    }
    const config = loadGoogleDriveConfig(storage);
    if (!config.autoSync) {
      return;
    }
    const runtime = getGoogleDriveRuntimeSnapshot(nowMs);
    if (runtime.autoSyncState.status !== 'paused-recovered') {
      setGoogleAutoSyncState({
        status: 'paused-recovered',
        message: RECOVERED_AUTO_SYNC_PAUSED_MESSAGE,
        updatedAt: resolveNow(),
      });
    }
  };

  const executeAutoPush = (): void => {
    timerId = null;
    if (disposed) {
      return;
    }

    const nowMs = resolveNowMs();
    const storage = resolveStorage();
    if (!isAutoPushAllowed()) {
      pendingRescheduleOnUnlock = false;
      surfaceRecoveredPauseIfNeeded(storage, nowMs);
      return;
    }

    const latestConfig = loadGoogleDriveConfig(storage);
    if (!latestConfig.autoSync) {
      return;
    }

    const runtime = getGoogleDriveRuntimeSnapshot(nowMs);
    if (
      runtime.autoSyncState.status === 'paused-conflict' ||
      runtime.autoSyncState.status === 'paused-auth-expired' ||
      runtime.autoSyncState.status === 'paused-recovered'
    ) {
      return;
    }

    if (isSyncOperationInFlight()) {
      pendingRescheduleOnUnlock = true;
      return;
    }

    const snapshotData = options.getLatestData();
    const snapshotHash = computeAppDataContentHash(snapshotData);
    if (latestConfig.lastSyncedHash && snapshotHash === latestConfig.lastSyncedHash) {
      return;
    }
    if (pausedForHash === snapshotHash) {
      return;
    }

    const token = getGoogleAccessToken(nowMs);
    if (!token) {
      pausedForHash = snapshotHash;
      setGoogleAutoSyncState({
        status: 'paused-auth-expired',
        message: 'Google 授权已过期，自动上传已停止，请前往「设置」重新连接。',
        updatedAt: resolveNow(),
      });
      return;
    }

    setGoogleAutoSyncState({
      status: 'syncing',
      message: '正在自动上传至 Google Drive...',
    });

    void pushToGoogleDrive(token, latestConfig, snapshotData, {
      storage,
      fetchImpl: options.fetchImpl,
      now: resolveNow(),
      operationName: 'gdrive-auto-push',
    })
      .then((result) => {
        if (disposed) {
          return;
        }
        if (result.status === 'pushed' || result.status === 'in-sync') {
          pausedForHash = null;
          setGoogleAutoSyncState({
            status: 'synced',
            message:
              result.status === 'in-sync'
                ? '本地与 Google Drive 已保持一致'
                : '已自动上传至 Google Drive',
            updatedAt: result.syncedAt,
          });
          return;
        }

        if (result.status === 'conflict') {
          pausedForHash = snapshotHash;
          setGoogleAutoSyncState({
            status: 'paused-conflict',
            message: '检测到云端数据冲突，已暂停自动上传，请前往「设置」手动处理。',
            updatedAt: resolveNow(),
          });
          return;
        }

        if (result.status === 'auth-expired') {
          pausedForHash = snapshotHash;
          setGoogleAutoSyncState({
            status: 'paused-auth-expired',
            message: 'Google 授权已过期，自动上传已停止，请前往「设置」重新连接。',
            updatedAt: resolveNow(),
          });
          return;
        }

        if (result.status === 'error') {
          if (result.busy) {
            pendingRescheduleOnUnlock = true;
            resetGoogleAutoSyncState();
            return;
          }
          pausedForHash = snapshotHash;
          setGoogleAutoSyncState({
            status: 'paused-error',
            message: `自动上传未完成：${result.error}`,
            updatedAt: resolveNow(),
          });
        }
      })
      .finally(() => {
        if (disposed || !isAutoPushAllowed()) {
          return;
        }
        const postStorage = resolveStorage();
        const postConfig = loadGoogleDriveConfig(postStorage);
        const postRuntime = getGoogleDriveRuntimeSnapshot(resolveNowMs());
        const postStatus = postRuntime.autoSyncState.status;
        if (
          !postConfig.autoSync ||
          postStatus === 'paused-conflict' ||
          postStatus === 'paused-auth-expired' ||
          postStatus === 'paused-recovered' ||
          postStatus === 'paused-error'
        ) {
          return;
        }
        const latestHash = computeAppDataContentHash(options.getLatestData());
        if (postConfig.lastSyncedHash !== latestHash && pausedForHash !== latestHash) {
          scheduleIfDirty();
        }
      });
  };

  const scheduleIfDirty = (): boolean => {
    if (disposed) {
      clearTimer();
      return false;
    }

    const nowMs = resolveNowMs();
    const storage = resolveStorage();
    if (!isAutoPushAllowed()) {
      clearTimer();
      pendingRescheduleOnUnlock = false;
      surfaceRecoveredPauseIfNeeded(storage, nowMs);
      return false;
    }

    const config = loadGoogleDriveConfig(storage);
    if (!config.autoSync) {
      clearTimer();
      pendingRescheduleOnUnlock = false;
      return false;
    }

    const runtime = getGoogleDriveRuntimeSnapshot(nowMs);
    if (runtime.autoSyncState.status === 'paused-recovered') {
      // Load status is now healthy again (after full data replacement or explicit user confirmation).
      resetGoogleAutoSyncState();
    }

    const effectiveRuntime = getGoogleDriveRuntimeSnapshot(nowMs);
    const pauseStatus = effectiveRuntime.autoSyncState.status;
    if (pauseStatus === 'paused-conflict' || pauseStatus === 'paused-auth-expired') {
      clearTimer();
      return false;
    }

    const currentHash = computeAppDataContentHash(options.getLatestData());
    if (config.lastSyncedHash && currentHash === config.lastSyncedHash) {
      clearTimer();
      return false;
    }
    if (pausedForHash === currentHash) {
      clearTimer();
      return false;
    }

    const token = getGoogleAccessToken(nowMs);
    if (!token) {
      clearTimer();
      const postTokenRuntime = getGoogleDriveRuntimeSnapshot(nowMs);
      if (effectiveRuntime.connected || effectiveRuntime.authExpired || postTokenRuntime.authExpired) {
        pausedForHash = currentHash;
        setGoogleAutoSyncState({
          status: 'paused-auth-expired',
          message: 'Google 授权已过期，自动上传已停止，请前往「设置」重新连接。',
          updatedAt: resolveNow(),
        });
      }
      return false;
    }

    if (isSyncOperationInFlight()) {
      clearTimer();
      pendingRescheduleOnUnlock = true;
      return false;
    }

    clearTimer();
    timerId = globalThis.setTimeout(executeAutoPush, debounceMs);
    return true;
  };

  const hasPending = (): boolean => {
    if (disposed) {
      return false;
    }
    if (timerId !== null || pendingRescheduleOnUnlock) {
      return true;
    }
    if (!isAutoPushAllowed()) {
      return false;
    }
    const config = loadGoogleDriveConfig(resolveStorage());
    if (!config.autoSync) {
      return false;
    }
    const runtime = getGoogleDriveRuntimeSnapshot(resolveNowMs());
    const status = runtime.autoSyncState.status;
    if (
      !runtime.connected ||
      status === 'paused-conflict' ||
      status === 'paused-auth-expired' ||
      status === 'paused-recovered' ||
      status === 'paused-error'
    ) {
      return false;
    }
    const currentHash = computeAppDataContentHash(options.getLatestData());
    if (pausedForHash === currentHash) {
      return false;
    }
    return currentHash !== config.lastSyncedHash;
  };

  const unsubscribeRuntime = subscribeGoogleDriveRuntime((snapshot) => {
    if (disposed) {
      return;
    }
    if (snapshot.autoSyncState.status === 'idle') {
      pausedForHash = null;
    }
    const latestConfig = loadGoogleDriveConfig(resolveStorage());
    if (!latestConfig.autoSync) {
      clearTimer();
      pendingRescheduleOnUnlock = false;
    }
  });

  const unsubscribeLock = subscribeSyncLock((activeOperation) => {
    if (disposed || activeOperation !== null) {
      return;
    }
    if (pendingRescheduleOnUnlock) {
      pendingRescheduleOnUnlock = false;
      scheduleIfDirty();
    }
  });

  return {
    scheduleIfDirty,
    hasPending,
    cancel: () => {
      clearTimer();
      pendingRescheduleOnUnlock = false;
    },
    dispose: () => {
      disposed = true;
      clearTimer();
      pendingRescheduleOnUnlock = false;
      unsubscribeRuntime();
      unsubscribeLock();
    },
  };
}
