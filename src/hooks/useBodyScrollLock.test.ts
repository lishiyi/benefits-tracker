import { describe, expect, it } from 'vitest';
import {
  acquireBodyScrollLock,
  type ScrollLockDocumentLike,
} from './useBodyScrollLock';

function createMockDocument(initialHtml = '', initialBody = ''): ScrollLockDocumentLike {
  return {
    documentElement: {
      style: {
        overflow: initialHtml,
      },
    },
    body: {
      style: {
        overflow: initialBody,
      },
    },
  };
}

describe('useBodyScrollLock — reference-counted scroll locking', () => {
  it('locks html and body overflow on acquire and restores original values on release', () => {
    const doc = createMockDocument('auto', 'scroll');

    const release = acquireBodyScrollLock(doc);
    expect(doc.documentElement.style.overflow).toBe('hidden');
    expect(doc.body.style.overflow).toBe('hidden');

    release();
    expect(doc.documentElement.style.overflow).toBe('auto');
    expect(doc.body.style.overflow).toBe('scroll');
  });

  it('supports stacked/overlapping modals via reference counting and idempotent releases', () => {
    const doc = createMockDocument('', '');

    const releaseFirst = acquireBodyScrollLock(doc);
    const releaseSecond = acquireBodyScrollLock(doc);
    expect(doc.documentElement.style.overflow).toBe('hidden');
    expect(doc.body.style.overflow).toBe('hidden');

    // Releasing the first modal keeps scroll locked while the second modal is open.
    releaseFirst();
    expect(doc.documentElement.style.overflow).toBe('hidden');
    expect(doc.body.style.overflow).toBe('hidden');

    // Calling releaseFirst again is a no-op and must not underflow the ref count.
    releaseFirst();
    expect(doc.documentElement.style.overflow).toBe('hidden');
    expect(doc.body.style.overflow).toBe('hidden');

    // Releasing the last modal restores original overflow styles.
    releaseSecond();
    expect(doc.documentElement.style.overflow).toBe('');
    expect(doc.body.style.overflow).toBe('');
  });

  it('returns a safe no-op disposer when document is null', () => {
    const release = acquireBodyScrollLock(null);
    expect(() => release()).not.toThrow();
  });
});
