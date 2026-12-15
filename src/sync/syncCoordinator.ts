import type { StorageLike } from '../storage/localStore';
import { clearGistSyncBaseline } from './gistSync';
import { disableGoogleAutoSyncAndClearBaseline } from './googleDriveSync';
import { getDefaultStorage } from './syncCommon';

export type SyncProviderId = 'gdrive' | 'gist';

/**
 * Resets sync baselines across ALL cloud providers and disables Google Drive auto-sync
 * before destructive local mutations (`CLEAR_ALL_DATA` and `LOAD_DEMO_DATA`), ensuring
 * empty or synthetic demo data can never auto-upload and silently clobber cloud backups.
 */
export function resetSyncBaselinesForLocalReset(
  storage: StorageLike | null = getDefaultStorage(),
): { disabledDriveAutoSync: boolean } {
  const disabledDriveAutoSync = disableGoogleAutoSyncAndClearBaseline(storage);
  clearGistSyncBaseline(storage);
  return { disabledDriveAutoSync };
}

/**
 * Cross-provider anti-clobber guard invoked immediately before applying pulled cloud data
 * via `replaceAppData`:
 * - Pulling from GitHub Gist disables Google Drive `autoSync` and clears Drive's `lastSyncedHash`.
 * - Pulling from Google Drive clears GitHub Gist's `lastSyncedHash`.
 */
export function applyCrossProviderPullGuard(
  pulledProvider: SyncProviderId,
  storage: StorageLike | null = getDefaultStorage(),
): { disabledDriveAutoSync: boolean } {
  if (pulledProvider === 'gist') {
    const disabledDriveAutoSync = disableGoogleAutoSyncAndClearBaseline(storage);
    return { disabledDriveAutoSync };
  }

  clearGistSyncBaseline(storage);
  return { disabledDriveAutoSync: false };
}
