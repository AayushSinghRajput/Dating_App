interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const DEFAULT_TTL_MS = 60 * 1000;

const store = new Map<string, CacheEntry<unknown>>();
const inFlight = new Map<string, Promise<unknown>>();

export interface CacheOptions {
  /** Time-to-live in milliseconds before the entry is considered stale. */
  ttlMs?: number;
  /** Bypass cached value and fetch fresh data. */
  forceRefresh?: boolean;
}

/**
 * Returns a cached value if fresh, deduplicates concurrent in-flight requests
 * for the same key, or executes `fetcher` and stores the result.
 */
export async function getOrFetch<T>(
  key: string,
  fetcher: () => Promise<T>,
  options: CacheOptions = {}
): Promise<T> {
  const { ttlMs = DEFAULT_TTL_MS, forceRefresh = false } = options;

  if (!forceRefresh) {
    const existing = store.get(key) as CacheEntry<T> | undefined;
    if (existing && Date.now() < existing.expiresAt) {
      return existing.data;
    }

    const pending = inFlight.get(key) as Promise<T> | undefined;
    if (pending) {
      return pending;
    }
  }

  const request: Promise<T> = fetcher()
    .then((data) => {
      store.set(key, {
        data,
        expiresAt: Date.now() + ttlMs,
      });
      return data;
    })
    .finally(() => {
      if (inFlight.get(key) === request) {
        inFlight.delete(key);
      }
    });

  inFlight.set(key, request);
  return request;
}

/**
 * Reads a cached value synchronously without triggering a network request.
 */
export function getCached<T>(key: string, allowStale = false): T | undefined {
  const entry = store.get(key) as CacheEntry<T> | undefined;
  if (!entry) return undefined;
  if (!allowStale && Date.now() >= entry.expiresAt) return undefined;
  return entry.data;
}

/**
 * Writes or updates a cached value in-place.
 */
export function setCached<T>(
  key: string,
  data: T,
  ttlMs: number = DEFAULT_TTL_MS
): void {
  store.set(key, {
    data,
    expiresAt: Date.now() + ttlMs,
  });
}

/**
 * Invalidates an exact cache key or all keys matching a prefix.
 */
export function invalidateCache(keyOrPrefix: string): void {
  store.delete(keyOrPrefix);
  inFlight.delete(keyOrPrefix);
  for (const key of store.keys()) {
    if (key.startsWith(keyOrPrefix)) {
      store.delete(key);
    }
  }
  for (const key of inFlight.keys()) {
    if (key.startsWith(keyOrPrefix)) {
      inFlight.delete(key);
    }
  }
}

/**
 * Clears all cached entries and in-flight trackers (e.g., on logout).
 */
export function clearAllCache(): void {
  store.clear();
  inFlight.clear();
}
