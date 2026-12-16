import { useEffect } from 'react';

export interface ScrollLockDocumentLike {
  documentElement: {
    style: {
      overflow: string;
    };
  };
  body: {
    style: {
      overflow: string;
    };
  };
}

interface LockState {
  count: number;
  prevHtmlOverflow: string;
  prevBodyOverflow: string;
}

const lockStateMap = new WeakMap<ScrollLockDocumentLike, LockState>();

function resolveDefaultDocument(): ScrollLockDocumentLike | null {
  if (typeof document === 'undefined' || !document.body || !document.documentElement) {
    return null;
  }
  return document;
}

/**
 * Reference-counted page scroll lock for modals and bottom-sheet drawers.
 * Returns an idempotent release function that restores the original overflow styles
 * once the last active lock is released.
 */
export function acquireBodyScrollLock(doc?: ScrollLockDocumentLike | null): () => void {
  const target = doc === undefined ? resolveDefaultDocument() : doc;
  if (!target) {
    return () => {};
  }

  let state = lockStateMap.get(target);
  if (!state) {
    state = {
      count: 0,
      prevHtmlOverflow: target.documentElement.style.overflow,
      prevBodyOverflow: target.body.style.overflow,
    };
    lockStateMap.set(target, state);
  }

  if (state.count === 0) {
    state.prevHtmlOverflow = target.documentElement.style.overflow;
    state.prevBodyOverflow = target.body.style.overflow;
    target.documentElement.style.overflow = 'hidden';
    target.body.style.overflow = 'hidden';
  }
  state.count += 1;

  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;

    const current = lockStateMap.get(target);
    if (!current || current.count <= 0) {
      return;
    }

    current.count -= 1;
    if (current.count === 0) {
      target.documentElement.style.overflow = current.prevHtmlOverflow;
      target.body.style.overflow = current.prevBodyOverflow;
    }
  };
}

/**
 * Returns true only on fine-pointer (mouse/trackpad) devices so mobile touch
 * sheets do not trigger an immediate soft keyboard jump on open.
 */
export function shouldAutoFocusModalInput(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(pointer: fine)').matches;
}

/**
 * Locks underlying page scrolling while `locked` is true.
 * Safe across stacked or rapidly switching modals via reference counting.
 */
export function useBodyScrollLock(locked: boolean): void {
  useEffect(() => {
    if (!locked) {
      return;
    }
    return acquireBodyScrollLock();
  }, [locked]);
}
