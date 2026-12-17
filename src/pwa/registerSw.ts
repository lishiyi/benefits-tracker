import { isSyncOperationInFlight } from '../sync/syncCommon';

export interface VersionManifest {
  buildId: string;
  builtAt: string;
  assetHashes: Record<string, string>;
}

export type AppUpdateStatus = 'idle' | 'checking' | 'up-to-date' | 'updating' | 'ready';

export interface AppUpdateState {
  status: AppUpdateStatus;
  currentBuildId: string;
  currentBuiltAt: string;
  remoteManifest?: VersionManifest;
  lastCheckedAt?: string;
}

const RELOADED_BUILD_SESSION_KEY = 'cardperk:reloaded-for-build';
const AUTO_CHECK_COOLDOWN_MS = 15_000;
const PERIODIC_CHECK_INTERVAL_MS = 15 * 60_000;

export const CURRENT_BUILD_ID = typeof __APP_BUILD_ID__ === 'string' ? __APP_BUILD_ID__ : 'dev';
export const CURRENT_BUILT_AT = typeof __APP_BUILT_AT__ === 'string' ? __APP_BUILT_AT__ : '';

type UpdateListener = (state: AppUpdateState) => void;
export type AutoReloadBlocker = () => boolean;

const listeners = new Set<UpdateListener>();
const autoReloadBlockers = new Set<AutoReloadBlocker>();
let swRegistration: ServiceWorkerRegistration | null = null;
let initialized = false;
let inFlightCheck: Promise<AppUpdateState> | null = null;
let lastAutoCheckAt = 0;

let state: AppUpdateState = {
  status: 'idle',
  currentBuildId: CURRENT_BUILD_ID,
  currentBuiltAt: CURRENT_BUILT_AT,
};

function setState(patch: Partial<AppUpdateState>): AppUpdateState {
  state = { ...state, ...patch };
  for (const listener of listeners) {
    listener(state);
  }
  return state;
}

export function getAppUpdateState(): AppUpdateState {
  return state;
}

export function subscribeAppUpdateState(listener: UpdateListener): () => void {
  listeners.add(listener);
  listener(state);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Registers a decoupled guard returning `true` when silent auto-reload should be deferred
 * (e.g., pending debounced cloud auto-sync edits). Returns an unsubscribe function.
 */
export function registerAutoReloadBlocker(blocker: AutoReloadBlocker): () => void {
  autoReloadBlockers.add(blocker);
  return () => {
    autoReloadBlockers.delete(blocker);
  };
}

function hasActiveAutoReloadBlocker(): boolean {
  for (const blocker of autoReloadBlockers) {
    try {
      if (blocker()) {
        return true;
      }
    } catch {
      // Conservatively defer silent reload if a guard throws.
      return true;
    }
  }
  return false;
}

/** Resets module-level PWA update state and guards (intended strictly for unit tests). */
export function resetAppUpdateStateForTesting(): void {
  listeners.clear();
  autoReloadBlockers.clear();
  swRegistration = null;
  initialized = false;
  inFlightCheck = null;
  lastAutoCheckAt = 0;
  state = {
    status: 'idle',
    currentBuildId: CURRENT_BUILD_ID,
    currentBuiltAt: CURRENT_BUILT_AT,
  };
}

async function fetchVersionManifest(
  fetchImpl: typeof fetch = fetch,
  nowMs: number = Date.now(),
): Promise<VersionManifest | null> {
  try {
    // Append cache-busting timestamp alongside `no-store` for iOS standalone WebKit reliability.
    const response = await fetchImpl(`./version.json?t=${nowMs}`, { cache: 'no-store' });
    if (!response.ok) {
      return null;
    }
    const parsed = (await response.json()) as Partial<VersionManifest>;
    if (typeof parsed.buildId !== 'string' || !parsed.buildId) {
      return null;
    }
    return {
      buildId: parsed.buildId,
      builtAt: typeof parsed.builtAt === 'string' ? parsed.builtAt : '',
      assetHashes:
        parsed.assetHashes && typeof parsed.assetHashes === 'object' ? parsed.assetHashes : {},
    };
  } catch {
    return null;
  }
}

function sendSyncDelta(
  worker: ServiceWorker,
  manifest: VersionManifest,
  timeoutMs = 1800,
): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = window.setTimeout(resolve, timeoutMs);
    channel.port1.onmessage = () => {
      window.clearTimeout(timer);
      resolve();
    };
    try {
      worker.postMessage({ type: 'SYNC_DELTA', payload: manifest }, [channel.port2]);
    } catch {
      window.clearTimeout(timer);
      resolve();
    }
  });
}

function isUserActivelyEditing(): boolean {
  if (typeof document === 'undefined') {
    return false;
  }
  if (document.querySelector('[role="dialog"]')) {
    return true;
  }
  const active = document.activeElement;
  if (!active) {
    return false;
  }
  const tag = active.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select';
}

function hasReloadedForBuild(buildId: string): boolean {
  try {
    return window.sessionStorage.getItem(RELOADED_BUILD_SESSION_KEY) === buildId;
  } catch {
    return false;
  }
}

function markReloadedForBuild(buildId: string): void {
  try {
    window.sessionStorage.setItem(RELOADED_BUILD_SESSION_KEY, buildId);
  } catch {
    // Ignore storage errors in restricted contexts.
  }
}

async function getActiveWorker(): Promise<ServiceWorker | null> {
  if (swRegistration?.active) {
    return swRegistration.active;
  }
  if ('serviceWorker' in navigator) {
    if (navigator.serviceWorker.controller) {
      return navigator.serviceWorker.controller;
    }
    try {
      const reg = await navigator.serviceWorker.getRegistration('./');
      if (reg) {
        swRegistration = reg;
        return reg.active;
      }
    } catch {
      return null;
    }
  }
  return null;
}

export interface CheckForAppUpdateOptions {
  manual?: boolean;
  allowAutoReload?: boolean;
  /** Optional guard returning true when unpushed debounced auto-sync changes exist. */
  hasPendingAutoSync?: () => boolean;
  /** Internal/test overrides for deterministic verification. */
  isProd?: boolean;
  fetchImpl?: typeof fetch;
  reload?: () => void;
  nowMs?: number;
}

/**
 * Checks `version.json` for a newer deployment, silently pre-warms only changed
 * deltas via Service Worker `SYNC_DELTA`, and either auto-reloads cleanly (when
 * safe on cold launch / iOS PWA resume) or surfaces a ready-to-update prompt.
 */
export function checkForAppUpdate(options?: CheckForAppUpdateOptions): Promise<AppUpdateState> {
  const isProd = options?.isProd ?? import.meta.env.PROD;
  if (!isProd || (typeof window === 'undefined' && !options?.reload)) {
    return Promise.resolve(
      setState({
        status: 'up-to-date',
        lastCheckedAt: new Date(options?.nowMs ?? Date.now()).toISOString(),
      }),
    );
  }

  const manual = options?.manual ?? false;
  const allowAutoReload = options?.allowAutoReload ?? true;
  const nowMs = options?.nowMs ?? Date.now();

  if (!manual) {
    if (nowMs - lastAutoCheckAt < AUTO_CHECK_COOLDOWN_MS) {
      return Promise.resolve(state);
    }
    lastAutoCheckAt = nowMs;
  }

  if (inFlightCheck) {
    return inFlightCheck;
  }

  inFlightCheck = (async () => {
    try {
      setState({ status: 'checking' });

      // Trigger SW script revalidation in parallel so updated sw.js installs promptly.
      if (swRegistration) {
        void swRegistration.update().catch(() => {});
      }

      const manifest = await fetchVersionManifest(options?.fetchImpl, nowMs);
      const checkedAt = new Date(nowMs).toISOString();

      if (!manifest) {
        return setState({ status: state.remoteManifest ? 'ready' : 'idle', lastCheckedAt: checkedAt });
      }

      if (manifest.buildId === CURRENT_BUILD_ID) {
        return setState({
          status: 'up-to-date',
          remoteManifest: undefined,
          lastCheckedAt: checkedAt,
        });
      }

      // Newer deployment detected: silently pre-warm only changed deltas first.
      setState({
        status: 'updating',
        remoteManifest: manifest,
        lastCheckedAt: checkedAt,
      });

      const activeWorker = await getActiveWorker();
      if (activeWorker) {
        await sendSyncDelta(activeWorker, manifest, 1800);
      }

      const canAutoReload =
        allowAutoReload &&
        !manual &&
        !hasReloadedForBuild(manifest.buildId) &&
        !isUserActivelyEditing() &&
        !isSyncOperationInFlight() &&
        !hasActiveAutoReloadBlocker() &&
        !(options?.hasPendingAutoSync?.() ?? false);

      if (canAutoReload) {
        markReloadedForBuild(manifest.buildId);
        if (options?.reload) {
          options.reload();
        } else {
          window.location.reload();
        }
        return state;
      }

      return setState({
        status: 'ready',
        remoteManifest: manifest,
        lastCheckedAt: checkedAt,
      });
    } finally {
      inFlightCheck = null;
    }
  })();

  return inFlightCheck;
}

/**
 * Applies a pre-warmed update immediately with a short delta-sync safety handshake.
 */
export async function applyAppUpdate(): Promise<void> {
  if (typeof window === 'undefined') {
    return;
  }
  const manifest = state.remoteManifest;
  if (manifest) {
    markReloadedForBuild(manifest.buildId);
    const activeWorker = await getActiveWorker();
    if (activeWorker) {
      await sendSyncDelta(activeWorker, manifest, 1200);
    }
  }
  window.location.reload();
}

/**
 * Registers the 3-tier incremental Service Worker in production builds and
 * listens to iOS Home Screen PWA lifecycle events (`visibilitychange`,
 * `pageshow`, `online`) so new deployments automatically pre-warm and apply.
 */
export function registerIncrementalSw(): void {
  if (!import.meta.env.PROD || typeof window === 'undefined' || initialized) {
    return;
  }
  initialized = true;

  const triggerAutoCheck = () => {
    void checkForAppUpdate({ manual: false, allowAutoReload: true });
  };

  window.addEventListener('load', () => {
    void (async () => {
      try {
        if ('serviceWorker' in navigator) {
          swRegistration = await navigator.serviceWorker.register('./sw.js', {
            scope: './',
            updateViaCache: 'none',
          });
        }
      } catch {
        // Service Worker registration is an enhancement and must never block the app.
      }
      triggerAutoCheck();
    })();
  });

  // Crucial for iPhone "Add to Home Screen" standalone PWAs: iOS suspends and
  // resumes the webview without firing `load`, so check on every foreground resume.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      triggerAutoCheck();
    }
  });

  window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
      triggerAutoCheck();
    }
  });

  window.addEventListener('online', () => {
    triggerAutoCheck();
  });

  window.setInterval(() => {
    if (document.visibilityState === 'visible') {
      triggerAutoCheck();
    }
  }, PERIODIC_CHECK_INTERVAL_MS);
}
