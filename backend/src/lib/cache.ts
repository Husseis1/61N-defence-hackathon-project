/**
 * Simple in-memory TTL cache.
 * Keys are strings (typically "endpoint:bbox:resolution").
 * Values are cached with a TTL; stale entries are served while a refresh runs.
 */

interface CacheEntry<T> {
  data: T;
  storedAt: number; // Date.now()
  ttl: number; // milliseconds
}

class TtlCache {
  private store = new Map<string, CacheEntry<unknown>>();

  /** Get cached value if it exists and hasn't expired. */
  get<T>(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() - entry.storedAt > entry.ttl) {
      this.store.delete(key);
      return undefined;
    }
    return entry.data as T;
  }

  /** Store a value with the given TTL in milliseconds. */
  set<T>(key: string, data: T, ttlMs: number): void {
    this.store.set(key, { data, storedAt: Date.now(), ttl: ttlMs });
  }

  /** Build a cache key from segments. */
  static key(...parts: (string | number | undefined)[]): string {
    return parts.map((p) => String(p ?? "")).join(":");
  }

  /** Number of live entries. */
  get size(): number {
    return this.store.size;
  }
}

export const cache = new TtlCache();
export { TtlCache };

// Common TTLs
export const TTL = {
  TERRAIN: 24 * 60 * 60 * 1000, // 24 h — elevation / MCOO terrain data
  POPULATION: 24 * 60 * 60 * 1000, // 24 h — census / population
  OSM: 6 * 60 * 60 * 1000, // 6 h — roads, bridges, infrastructure
  WEATHER: 30 * 60 * 1000, // 30 min — weather forecasts
  SATELLITE: 15 * 60 * 1000, // 15 min — satellite passes
} as const;
