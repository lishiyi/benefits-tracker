import { afterEach, describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, type AppData, type Voucher } from '../types/models';
import {
  acquireSyncLock,
  canAutoPush,
  computeAppDataContentHash,
  evaluateSyncConflict,
  getActiveSyncOperation,
  isSyncOperationInFlight,
  resetSyncLockForTesting,
  subscribeSyncLock,
} from './syncCommon';

function makeAppData(
  lastModified: string,
  options?: {
    cardName?: string;
    vouchers?: Voucher[];
  },
): AppData {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    lastModified,
    cards: options?.cardName
      ? [
          {
            id: 'card-demo-1',
            name: options.cardName,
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
    vouchers: options?.vouchers ?? [],
  };
}

afterEach(() => {
  resetSyncLockForTesting();
});

describe('syncCommon 3-way conflict evaluation & empty-portfolio guard', () => {
  it('short-circuits identical canonical content as in-sync regardless of lastModified skew', () => {
    const local = makeAppData('2026-12-10T08:00:00.000Z', { cardName: 'Sample Travel Card' });
    const remote = makeAppData('2026-12-14T20:00:00.000Z', { cardName: 'Sample Travel Card' });

    const pushEval = evaluateSyncConflict('push', local, remote);
    expect(pushEval.hasConflict).toBe(false);
    expect(pushEval.inSync).toBe(true);
    expect(pushEval.localHash).toBe(pushEval.remoteHash);

    const pullEval = evaluateSyncConflict('pull', local, remote);
    expect(pullEval.hasConflict).toBe(false);
    expect(pullEval.inSync).toBe(true);
  });

  it('ALWAYS flags empty-local-overwrite conflict when pushing empty portfolio to non-empty remote', () => {
    const remote = makeAppData('2026-12-10T10:00:00.000Z', { cardName: 'Existing Cloud Card' });
    const emptyNewerLocal = makeAppData('2026-12-14T12:00:00.000Z');
    const remoteHash = computeAppDataContentHash(remote);

    // Even WITHOUT baseline and with newer local timestamp -> MUST conflict
    const withoutBaseline = evaluateSyncConflict('push', emptyNewerLocal, remote);
    expect(withoutBaseline.hasConflict).toBe(true);
    expect(withoutBaseline.reason).toBe('empty-local-overwrite');
    expect(withoutBaseline.isLocalEmpty).toBe(true);
    expect(withoutBaseline.isRemoteEmpty).toBe(false);

    // Even WITH matching baseline (e.g. user deleted all cards locally) -> MUST still conflict
    const withBaseline = evaluateSyncConflict('push', emptyNewerLocal, remote, {
      lastSyncedHash: remoteHash,
    });
    expect(withBaseline.hasConflict).toBe(true);
    expect(withBaseline.reason).toBe('empty-local-overwrite');
  });

  it('allows initial pull onto an empty device without baseline even when empty local lastModified is newer or equal, while preserving push empty-local-overwrite guard', () => {
    const remote = makeAppData('2026-12-10T10:00:00.000Z', { cardName: 'Existing Cloud Card' });
    const emptyNewerLocal = makeAppData('2026-12-16T22:00:00.000Z');
    const emptySameTsLocal = makeAppData('2026-12-10T10:00:00.000Z');

    const pullNewerEval = evaluateSyncConflict('pull', emptyNewerLocal, remote);
    expect(pullNewerEval.hasConflict).toBe(false);
    expect(pullNewerEval.inSync).toBe(false);
    expect(pullNewerEval.reason).toBeUndefined();
    expect(pullNewerEval.isLocalEmpty).toBe(true);
    expect(pullNewerEval.isRemoteEmpty).toBe(false);

    const pullSameTsEval = evaluateSyncConflict('pull', emptySameTsLocal, remote);
    expect(pullSameTsEval.hasConflict).toBe(false);
    expect(pullSameTsEval.inSync).toBe(false);
    expect(pullSameTsEval.reason).toBeUndefined();

    // Push direction must STILL strictly guard against overwriting non-empty cloud data with empty local data
    const pushEval = evaluateSyncConflict('push', emptyNewerLocal, remote);
    expect(pushEval.hasConflict).toBe(true);
    expect(pushEval.reason).toBe('empty-local-overwrite');
  });

  it('enforces unified canAutoPush gate against recovered, future-version, and read-only states', () => {
    expect(canAutoPush({ loadStatus: 'loaded', isReadOnly: false })).toBe(true);
    expect(canAutoPush({ loadStatus: 'empty', isReadOnly: false })).toBe(true);
    expect(canAutoPush({ loadStatus: 'migrated', isReadOnly: false })).toBe(true);

    expect(canAutoPush({ loadStatus: 'recovered', isReadOnly: false })).toBe(false);
    expect(canAutoPush({ loadStatus: 'future-version', isReadOnly: false })).toBe(false);
    expect(canAutoPush({ loadStatus: 'loaded', isReadOnly: true })).toBe(false);
  });

  it('flags diverged-both-modified when two devices modify from the same lastSyncedHash regardless of newer lastModified', () => {
    const base = makeAppData('2026-12-10T10:00:00.000Z', { cardName: 'Base Card' });
    const baseHash = computeAppDataContentHash(base);

    const deviceBRemote = makeAppData('2026-12-11T09:00:00.000Z', { cardName: 'Device B Edit' });
    const deviceALocalNewer = makeAppData('2026-12-14T18:00:00.000Z', { cardName: 'Device A Newer Edit' });

    const pushEval = evaluateSyncConflict('push', deviceALocalNewer, deviceBRemote, {
      lastSyncedHash: baseHash,
    });
    expect(pushEval.hasConflict).toBe(true);
    expect(pushEval.inSync).toBe(false);
    expect(pushEval.reason).toBe('diverged-both-modified');

    const pullEval = evaluateSyncConflict('pull', deviceALocalNewer, deviceBRemote, {
      lastSyncedHash: baseHash,
    });
    expect(pullEval.hasConflict).toBe(true);
    expect(pullEval.inSync).toBe(false);
    expect(pullEval.reason).toBe('diverged-both-modified');
  });

  it('allows fast-forward push when only local changed and fast-forward pull when only remote changed', () => {
    const base = makeAppData('2026-12-10T10:00:00.000Z', { cardName: 'Base Card' });
    const baseHash = computeAppDataContentHash(base);

    // Local edited even with clock skew (earlier timestamp than remote) -> 3-way hash still proves only local changed!
    const localEditedSkewed = makeAppData('2026-12-09T08:00:00.000Z', { cardName: 'Local Edit' });
    const safePush = evaluateSyncConflict('push', localEditedSkewed, base, {
      lastSyncedHash: baseHash,
    });
    expect(safePush.hasConflict).toBe(false);
    expect(safePush.inSync).toBe(false);

    // Pulling older remote when only local changed -> must conflict so local edits aren't lost
    const blockedPull = evaluateSyncConflict('pull', localEditedSkewed, base, {
      lastSyncedHash: baseHash,
    });
    expect(blockedPull.hasConflict).toBe(true);
    expect(blockedPull.reason).toBe('local-newer');

    // Only remote edited -> pull safe, push conflicts
    const remoteEdited = makeAppData('2026-12-12T10:00:00.000Z', { cardName: 'Remote Edit' });
    const safePull = evaluateSyncConflict('pull', base, remoteEdited, {
      lastSyncedHash: baseHash,
    });
    expect(safePull.hasConflict).toBe(false);
    expect(safePull.inSync).toBe(false);

    const blockedPush = evaluateSyncConflict('push', base, remoteEdited, {
      lastSyncedHash: baseHash,
    });
    expect(blockedPush.hasConflict).toBe(true);
    expect(blockedPush.reason).toBe('remote-newer');
  });

  it('refuses silent overwrite when lastSyncedHash is absent and both sides have distinct non-empty data', () => {
    const remote = makeAppData('2026-12-10T10:00:00.000Z', { cardName: 'Real User Card' });
    const localDemoNewer = makeAppData('2026-12-14T15:00:00.000Z', { cardName: 'Demo Card' });

    const pushEval = evaluateSyncConflict('push', localDemoNewer, remote);
    expect(pushEval.hasConflict).toBe(true);
    expect(pushEval.reason).toBe('uninitialized-divergence');

    const pullEval = evaluateSyncConflict('pull', remote, localDemoNewer);
    expect(pullEval.hasConflict).toBe(true);
    expect(pullEval.reason).toBe('uninitialized-divergence');
  });

  it('normalizes passive voucher auto-expiry (active vs expired) in sync hash to avoid false diverged-same-timestamp conflicts', () => {
    const ts = '2026-05-01T12:00:00.000Z';
    const remoteActive = makeAppData(ts, {
      cardName: 'Sample Card',
      vouchers: [
        {
          id: 'vch-1',
          title: 'Demo Hotel Certificate',
          type: 'fnc',
          value: 300,
          currency: 'USD',
          expirationDate: '2026-05-02',
          status: 'active',
        },
      ],
    });
    const localAutoExpired = makeAppData(ts, {
      cardName: 'Sample Card',
      vouchers: [
        {
          id: 'vch-1',
          title: 'Demo Hotel Certificate',
          type: 'fnc',
          value: 300,
          currency: 'USD',
          expirationDate: '2026-05-02',
          status: 'expired',
        },
      ],
    });

    const baseHash = computeAppDataContentHash(remoteActive);
    expect(computeAppDataContentHash(localAutoExpired)).toBe(baseHash);

    const evalRes = evaluateSyncConflict('push', localAutoExpired, remoteActive, {
      lastSyncedHash: baseHash,
    });
    expect(evalRes.hasConflict).toBe(false);
    expect(evalRes.inSync).toBe(true);

    // Explicit user action marking voucher as 'used' MUST change the content hash
    const localUsed = makeAppData('2026-05-03T09:00:00.000Z', {
      cardName: 'Sample Card',
      vouchers: [
        {
          id: 'vch-1',
          title: 'Demo Hotel Certificate',
          type: 'fnc',
          value: 300,
          currency: 'USD',
          expirationDate: '2026-05-02',
          status: 'used',
        },
      ],
    });
    expect(computeAppDataContentHash(localUsed)).not.toBe(baseHash);
  });

  it('enforces mutual exclusion via module-level sync lock and notifies subscribers', () => {
    const events: Array<string | null> = [];
    const unsubscribe = subscribeSyncLock((op) => events.push(op));

    expect(isSyncOperationInFlight()).toBe(false);
    expect(getActiveSyncOperation()).toBeNull();

    const release = acquireSyncLock('gdrive-auto-push');
    expect(release).not.toBeNull();
    expect(isSyncOperationInFlight()).toBe(true);
    expect(getActiveSyncOperation()).toBe('gdrive-auto-push');

    // Concurrent acquisition is rejected
    expect(acquireSyncLock('gdrive-push')).toBeNull();
    expect(acquireSyncLock('gist-pull')).toBeNull();

    release?.();
    expect(isSyncOperationInFlight()).toBe(false);
    expect(getActiveSyncOperation()).toBeNull();
    expect(events).toEqual(['gdrive-auto-push', null]);

    unsubscribe();
  });
});
