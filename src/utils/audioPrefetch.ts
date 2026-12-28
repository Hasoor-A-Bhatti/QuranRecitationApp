const PREFETCH_OBJECT_URL_TTL_MS = 45 * 60 * 1000;
const PREFETCH_MAX_ENTRIES = 8;

interface CachedAudioEntry {
  objectUrl: string;
  sourceUrl: string;
  updatedAt: number;
}

const audioBlobCache = new Map<string, CachedAudioEntry>();
const inFlightPrefetches = new Map<string, Promise<string | null>>();
const pinnedObjectUrls = new Set<string>();
const deferredRevocations = new Set<string>();

function isBrowser(): boolean {
  return typeof window !== 'undefined' && typeof URL !== 'undefined';
}

function canRevokeObjectUrl(objectUrl: string): boolean {
  return !pinnedObjectUrls.has(objectUrl);
}

function revokeObjectUrl(objectUrl: string) {
  if (!canRevokeObjectUrl(objectUrl)) {
    deferredRevocations.add(objectUrl);
    return;
  }
  try {
    URL.revokeObjectURL(objectUrl);
  } catch {
    // Ignore revoke failures for already-released object URLs
  }
}

function revokeEntry(entry: CachedAudioEntry | undefined) {
  if (!entry) return;
  revokeObjectUrl(entry.objectUrl);
}

function evictExpiredEntries(now = Date.now()) {
  for (const [key, entry] of audioBlobCache.entries()) {
    if (now - entry.updatedAt > PREFETCH_OBJECT_URL_TTL_MS) {
      audioBlobCache.delete(key);
      revokeEntry(entry);
    }
  }
}

function touchEntry(key: string, entry: CachedAudioEntry) {
  audioBlobCache.delete(key);
  audioBlobCache.set(key, { ...entry, updatedAt: Date.now() });
}

function trimEntries() {
  while (audioBlobCache.size > PREFETCH_MAX_ENTRIES) {
    const oldestKey = audioBlobCache.keys().next().value as string | undefined;
    if (!oldestKey) break;
    const entry = audioBlobCache.get(oldestKey);
    audioBlobCache.delete(oldestKey);
    revokeEntry(entry);
  }
}

function getAbsoluteUrl(sourceUrl: string): URL | null {
  if (!isBrowser()) return null;
  try {
    return new URL(sourceUrl, window.location.href);
  } catch {
    return null;
  }
}

export function canPrefetchAudioSourceViaFetch(sourceUrl: string): boolean {
  const resolved = getAbsoluteUrl(sourceUrl);
  if (!resolved) return false;
  if (resolved.pathname.startsWith('/api/r2-audio')) return false;
  if (resolved.origin === window.location.origin) return true;
  return resolved.hostname === 'everyayah.com' || resolved.hostname.endsWith('.everyayah.com');
}

export function getCachedAudioSourceUrl(prefetchKey: string): string | null {
  if (!isBrowser()) return null;
  evictExpiredEntries();
  const existing = audioBlobCache.get(prefetchKey);
  if (!existing) return null;
  touchEntry(prefetchKey, existing);
  return existing.objectUrl;
}

export function clearCachedAudioSource(prefetchKey: string) {
  const existing = audioBlobCache.get(prefetchKey);
  if (!existing) return;
  audioBlobCache.delete(prefetchKey);
  revokeEntry(existing);
}

export function pinAudioObjectUrl(objectUrl: string | null | undefined) {
  if (!objectUrl || !objectUrl.startsWith('blob:')) return;
  pinnedObjectUrls.add(objectUrl);
}

export function unpinAudioObjectUrl(objectUrl: string | null | undefined) {
  if (!objectUrl || !objectUrl.startsWith('blob:')) return;
  pinnedObjectUrls.delete(objectUrl);
  if (!deferredRevocations.has(objectUrl)) return;
  deferredRevocations.delete(objectUrl);
  try {
    URL.revokeObjectURL(objectUrl);
  } catch {
    // Ignore revoke failures for already-released object URLs
  }
}

export async function prefetchAudioSource(
  prefetchKey: string,
  sourceUrl: string,
  signal?: AbortSignal
): Promise<string | null> {
  if (!isBrowser()) return null;
  if (!canPrefetchAudioSourceViaFetch(sourceUrl)) return null;

  const cached = getCachedAudioSourceUrl(prefetchKey);
  if (cached) return cached;

  const existingPromise = inFlightPrefetches.get(prefetchKey);
  if (existingPromise) return existingPromise;

  const promise = (async () => {
    try {
      const response = await fetch(sourceUrl, { signal });
      if (!response.ok) return null;

      const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
      if (
        contentType.includes('json') ||
        contentType.includes('html') ||
        contentType.startsWith('text/')
      ) {
        return null;
      }

      const blob = await response.blob();
      if (!blob.size) return null;

      const objectUrl = URL.createObjectURL(blob);
      const nextEntry: CachedAudioEntry = {
        objectUrl,
        sourceUrl,
        updatedAt: Date.now(),
      };
      const previous = audioBlobCache.get(prefetchKey);
      audioBlobCache.set(prefetchKey, nextEntry);
      revokeEntry(previous);
      trimEntries();
      return objectUrl;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return null;
      }
      return null;
    } finally {
      inFlightPrefetches.delete(prefetchKey);
    }
  })();

  inFlightPrefetches.set(prefetchKey, promise);
  return promise;
}

export async function getBestAvailableAudioSourceUrl(
  prefetchKey: string,
  sourceUrl: string,
  waitForInflightMs = 0
): Promise<string> {
  const cached = getCachedAudioSourceUrl(prefetchKey);
  if (cached) return cached;

  const pending = inFlightPrefetches.get(prefetchKey);
  if (pending && waitForInflightMs > 0) {
    const resolved = await Promise.race<string | null>([
      pending,
      new Promise<string | null>((resolve) => {
        window.setTimeout(() => resolve(null), waitForInflightMs);
      }),
    ]);
    if (resolved) return resolved;
  }

  return sourceUrl;
}

export function clearAudioPrefetchCache() {
  for (const entry of audioBlobCache.values()) {
    try {
      URL.revokeObjectURL(entry.objectUrl);
    } catch {
      // Ignore revoke failures for already-released object URLs
    }
  }
  audioBlobCache.clear();
  inFlightPrefetches.clear();
  pinnedObjectUrls.clear();
  deferredRevocations.clear();
}
