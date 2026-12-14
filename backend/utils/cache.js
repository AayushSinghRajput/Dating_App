const DEFAULT_TTL_MS = 60 * 1000;
const MAX_ENTRIES = 2000;

const store = new Map();
const inFlight = new Map();

function pruneIfNeeded() {
  if (store.size <= MAX_ENTRIES) return;
  const now = Date.now();
  for (const [k, v] of store.entries()) {
    if (now >= v.expiresAt) {
      store.delete(k);
    }
  }
  while (store.size > MAX_ENTRIES) {
    const oldestKey = store.keys().next().value;
    if (oldestKey === undefined) break;
    store.delete(oldestKey);
  }
}

/**
 * Returns a cached value if fresh, deduplicates concurrent in-flight requests
 * for the same key, or executes `fetcher` and stores the result.
 */
export function getOrFetch(key, fetcher, options = {}) {
  const { ttlMs = DEFAULT_TTL_MS, forceRefresh = false } = options;

  if (!forceRefresh) {
    const existing = store.get(key);
    if (existing && Date.now() < existing.expiresAt) {
      return Promise.resolve(existing.data);
    }

    const pending = inFlight.get(key);
    if (pending) {
      return pending;
    }
  }

  const request = Promise.resolve()
    .then(() => fetcher())
    .then((data) => {
      store.set(key, {
        data,
        expiresAt: Date.now() + ttlMs,
      });
      pruneIfNeeded();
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

export function getCached(key) {
  const existing = store.get(key);
  if (!existing) return undefined;
  if (Date.now() >= existing.expiresAt) {
    store.delete(key);
    return undefined;
  }
  return existing.data;
}

export function setCached(key, data, ttlMs = DEFAULT_TTL_MS) {
  store.set(key, {
    data,
    expiresAt: Date.now() + ttlMs,
  });
  pruneIfNeeded();
}

/**
 * Invalidates an exact cache key or all keys matching a prefix.
 */
export function invalidateCache(keyOrPrefix) {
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

export function clearAllCache() {
  store.clear();
  inFlight.clear();
}
