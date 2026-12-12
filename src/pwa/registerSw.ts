export interface VersionManifest {
  buildId: string;
  builtAt: string;
  assetHashes: Record<string, string>;
}

const BUILD_ID_STORAGE_KEY = 'cardperk:last-build-id';

async function fetchVersionManifest(): Promise<VersionManifest | null> {
  try {
    const response = await fetch('./version.json', { cache: 'no-store' });
    if (!response.ok) {
      return null;
    }
    return (await response.json()) as VersionManifest;
  } catch {
    return null;
  }
}

function sendSyncDelta(worker: ServiceWorker, manifest: VersionManifest, timeoutMs = 1200): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = window.setTimeout(resolve, timeoutMs);
    channel.port1.onmessage = () => {
      window.clearTimeout(timer);
      resolve();
    };
    worker.postMessage({ type: 'SYNC_DELTA', payload: manifest }, [channel.port2]);
  });
}

/**
 * Registers the 3-tier incremental Service Worker in production builds and
 * triggers background delta pre-warming whenever `version.json` changes.
 */
export function registerIncrementalSw(onUpdateReady?: (manifest: VersionManifest) => void): void {
  if (!import.meta.env.PROD || typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }

  window.addEventListener('load', () => {
    void (async () => {
      try {
        const registration = await navigator.serviceWorker.register('./sw.js', { scope: './' });
        const manifest = await fetchVersionManifest();
        if (!manifest) {
          return;
        }

        const previousBuildId = window.localStorage.getItem(BUILD_ID_STORAGE_KEY);
        if (!previousBuildId) {
          window.localStorage.setItem(BUILD_ID_STORAGE_KEY, manifest.buildId);
          return;
        }

        if (previousBuildId !== manifest.buildId) {
          const activeWorker = registration.active ?? navigator.serviceWorker.controller;
          if (activeWorker) {
            await sendSyncDelta(activeWorker, manifest);
          }
          window.localStorage.setItem(BUILD_ID_STORAGE_KEY, manifest.buildId);
          onUpdateReady?.(manifest);
        }
      } catch {
        // Service Worker registration is an enhancement and must never block the app.
      }
    })();
  });
}
