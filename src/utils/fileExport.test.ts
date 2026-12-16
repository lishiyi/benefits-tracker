import { describe, expect, it, vi } from 'vitest';
import {
  exportTextFile,
  isMobileOrStandaloneTouchEnv,
  type FileExportEnvironment,
} from './fileExport';

function createMockDownloadEnv() {
  const clicked: Array<{ href: string; download: string }> = [];
  const appended: unknown[] = [];
  const removed: unknown[] = [];
  const revoked: string[] = [];

  const env: FileExportEnvironment = {
    navigator: {
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0',
      maxTouchPoints: 0,
    },
    window: {
      matchMedia: () => ({ matches: false }),
      setTimeout: (fn) => {
        fn();
        return 1;
      },
    },
    document: {
      createElement: () => {
        const anchor = {
          href: '',
          download: '',
          click() {
            clicked.push({ href: anchor.href, download: anchor.download });
          },
        };
        return anchor;
      },
      body: {
        appendChild: (node) => {
          appended.push(node);
          return node;
        },
        removeChild: (node) => {
          removed.push(node);
          return node;
        },
      },
    },
    urlApi: {
      createObjectURL: () => 'blob:mock-url',
      revokeObjectURL: (url) => {
        revoked.push(url);
      },
    },
  };

  return { env, clicked, appended, removed, revoked };
}

describe('fileExport — Web Share API & desktop download fallback', () => {
  it('uses navigator.share with a File on iOS standalone / mobile touch when canShare returns true', async () => {
    const shareMock = vi.fn(async () => undefined);
    const canShareMock = vi.fn(() => true);
    const { env, clicked } = createMockDownloadEnv();

    env.navigator = {
      standalone: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15',
      maxTouchPoints: 5,
      share: shareMock,
      canShare: canShareMock,
    };

    const result = await exportTextFile(
      {
        content: 'BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n',
        filename: 'cardperk-reminders-2026-12-16.ics',
        mimeType: 'text/calendar;charset=utf-8',
        title: 'CardPerk Reminders',
      },
      env,
    );

    expect(result).toEqual({ method: 'share' });
    expect(canShareMock).toHaveBeenCalledTimes(1);
    expect(shareMock).toHaveBeenCalledTimes(1);
    const sharePayload = (shareMock.mock.calls as unknown as Array<[ShareData]>)[0]?.[0];
    expect(sharePayload?.title).toBe('CardPerk Reminders');
    expect(sharePayload?.files).toHaveLength(1);
    expect(sharePayload?.files?.[0]?.name).toBe('cardperk-reminders-2026-12-16.ics');
    expect(clicked).toHaveLength(0);
  });

  it('returns cancelled silently on AbortError without triggering fallback download', async () => {
    const abortError = Object.assign(new Error('Share canceled'), { name: 'AbortError' });
    const shareMock = vi.fn(async () => {
      throw abortError;
    });
    const { env, clicked } = createMockDownloadEnv();

    env.navigator = {
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
      maxTouchPoints: 5,
      share: shareMock,
      canShare: () => true,
    };
    env.window = {
      ...env.window,
      matchMedia: (q) => ({ matches: q === '(pointer: coarse)' }),
    };

    const result = await exportTextFile(
      {
        content: '{"schemaVersion":1}',
        filename: 'cardperk-backup-2026-12-16.json',
        mimeType: 'application/json;charset=utf-8',
      },
      env,
    );

    expect(result).toEqual({ method: 'cancelled' });
    expect(shareMock).toHaveBeenCalledTimes(1);
    expect(clicked).toHaveLength(0);
  });

  it('falls back to Blob anchor download on non-abort share errors', async () => {
    const shareMock = vi.fn(async () => {
      throw new Error('NotAllowedError');
    });
    const { env, clicked, revoked } = createMockDownloadEnv();

    env.navigator = {
      standalone: true,
      share: shareMock,
      canShare: () => true,
    };

    const result = await exportTextFile(
      {
        content: '{"schemaVersion":1}',
        filename: 'cardperk-backup-2026-12-16.json',
        mimeType: 'application/json;charset=utf-8',
      },
      env,
    );

    expect(result).toEqual({ method: 'download' });
    expect(clicked).toEqual([
      { href: 'blob:mock-url', download: 'cardperk-backup-2026-12-16.json' },
    ]);
    expect(revoked).toEqual(['blob:mock-url']);
  });

  it('uses Blob anchor download directly on desktop browsers even if navigator.share exists', async () => {
    const shareMock = vi.fn(async () => undefined);
    const { env, clicked, appended, removed, revoked } = createMockDownloadEnv();
    env.navigator = {
      ...env.navigator,
      share: shareMock,
      canShare: () => true,
    };

    const result = await exportTextFile(
      {
        content: 'BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n',
        filename: 'cardperk-reminders-2026-12-16.ics',
        mimeType: 'text/calendar;charset=utf-8',
      },
      env,
    );

    expect(result).toEqual({ method: 'download' });
    expect(shareMock).not.toHaveBeenCalled();
    expect(clicked).toEqual([
      { href: 'blob:mock-url', download: 'cardperk-reminders-2026-12-16.ics' },
    ]);
    expect(appended).toHaveLength(1);
    expect(removed).toHaveLength(1);
    expect(revoked).toEqual(['blob:mock-url']);
  });

  it('detects mobile/standalone touch environments accurately', () => {
    expect(isMobileOrStandaloneTouchEnv({ standalone: true }, undefined)).toBe(true);
    expect(
      isMobileOrStandaloneTouchEnv(
        { userAgent: 'Desktop Chrome', maxTouchPoints: 0 },
        { matchMedia: (q) => ({ matches: q === '(pointer: coarse)' }) },
      ),
    ).toBe(true);
    expect(
      isMobileOrStandaloneTouchEnv(
        { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', maxTouchPoints: 0 },
        { matchMedia: () => ({ matches: false }) },
      ),
    ).toBe(false);
  });
});
