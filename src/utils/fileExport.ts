export type FileExportMethod = 'share' | 'download' | 'cancelled';

export interface FileExportResult {
  method: FileExportMethod;
}

export interface ExportTextFileOptions {
  content: string;
  filename: string;
  mimeType: string;
  title?: string;
}

export interface FileExportEnvironment {
  navigator?: {
    share?: (data: ShareData) => Promise<void>;
    canShare?: (data?: ShareData) => boolean;
    standalone?: boolean;
    maxTouchPoints?: number;
    userAgent?: string;
  };
  window?: {
    matchMedia?: (query: string) => { matches: boolean };
    setTimeout?: (handler: () => void, timeout?: number) => unknown;
  };
  document?: {
    createElement: (tagName: string) => {
      href: string;
      download: string;
      click: () => void;
    };
    body: {
      appendChild: (node: unknown) => unknown;
      removeChild: (node: unknown) => unknown;
    };
  };
  urlApi?: {
    createObjectURL: (obj: Blob) => string;
    revokeObjectURL: (url: string) => void;
  };
  FileCtor?: typeof File;
  BlobCtor?: typeof Blob;
}

const MOBILE_UA_RE = /iPad|iPhone|iPod|Android|Mobile/i;

function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const name = (error as { name?: unknown }).name;
  return name === 'AbortError';
}

export function isMobileOrStandaloneTouchEnv(
  nav: FileExportEnvironment['navigator'],
  win: FileExportEnvironment['window'],
): boolean {
  if (!nav) {
    return false;
  }
  if (nav.standalone === true) {
    return true;
  }
  if (typeof win?.matchMedia === 'function') {
    if (win.matchMedia('(display-mode: standalone)').matches) {
      return true;
    }
    if (win.matchMedia('(pointer: coarse)').matches) {
      return true;
    }
  }
  if (typeof nav.maxTouchPoints === 'number' && nav.maxTouchPoints > 0) {
    return MOBILE_UA_RE.test(nav.userAgent ?? '');
  }
  return MOBILE_UA_RE.test(nav.userAgent ?? '');
}

/**
 * Exports a text file (`.ics`, `.json`, etc.) cleanly across both iOS Standalone PWA
 * and desktop browsers.
 *
 * - On touch/mobile/standalone environments where `navigator.share({ files })` is supported,
 *   invokes the native OS share sheet so iOS users can pick "Add to Calendar" or "Save to Files"
 *   instead of opening a dead-end `blob:` view with no back button.
 * - If the user dismisses the share sheet (`AbortError`), resolves silently with `'cancelled'`
 *   without falling back to a duplicate download.
 * - On desktop browsers (or environments without file-share support), falls back to standard
 *   `Blob` + `<a download>`.
 */
export async function exportTextFile(
  options: ExportTextFileOptions,
  env?: FileExportEnvironment,
): Promise<FileExportResult> {
  const nav =
    env?.navigator ??
    (typeof navigator !== 'undefined'
      ? (navigator as unknown as FileExportEnvironment['navigator'])
      : undefined);
  const win =
    env?.window ??
    (typeof window !== 'undefined'
      ? (window as unknown as FileExportEnvironment['window'])
      : undefined);
  const doc =
    env?.document ??
    (typeof document !== 'undefined'
      ? (document as unknown as FileExportEnvironment['document'])
      : undefined);
  const urlApi = env?.urlApi ?? (typeof URL !== 'undefined' ? URL : undefined);
  const FileCtor = env?.FileCtor ?? (typeof File !== 'undefined' ? File : undefined);
  const BlobCtor = env?.BlobCtor ?? (typeof Blob !== 'undefined' ? Blob : undefined);

  const shouldTryNativeShare =
    Boolean(nav && typeof nav.share === 'function' && typeof FileCtor === 'function') &&
    isMobileOrStandaloneTouchEnv(nav, win);

  if (shouldTryNativeShare && nav && FileCtor) {
    try {
      const file = new FileCtor([options.content], options.filename, {
        type: options.mimeType,
      });
      const shareData: ShareData = {
        files: [file],
        title: options.title ?? options.filename,
      };
      const canShareFiles =
        typeof nav.canShare === 'function' ? nav.canShare(shareData) : false;

      if (canShareFiles) {
        await nav.share!(shareData);
        return { method: 'share' };
      }
    } catch (error) {
      if (isAbortError(error)) {
        return { method: 'cancelled' };
      }
      // Non-abort errors (e.g. NotAllowedError / unsupported MIME type) fall through to Blob download.
    }
  }

  if (!doc || !urlApi || !BlobCtor) {
    return { method: 'download' };
  }

  const blob = new BlobCtor([options.content], { type: options.mimeType });
  const objectUrl = urlApi.createObjectURL(blob);
  const anchor = doc.createElement('a');
  anchor.href = objectUrl;
  anchor.download = options.filename;
  doc.body.appendChild(anchor);
  anchor.click();
  doc.body.removeChild(anchor);

  const scheduleCleanup =
    win?.setTimeout ?? (typeof setTimeout !== 'undefined' ? setTimeout : undefined);
  if (scheduleCleanup) {
    scheduleCleanup(() => urlApi.revokeObjectURL(objectUrl), 1000);
  } else {
    urlApi.revokeObjectURL(objectUrl);
  }

  return { method: 'download' };
}
