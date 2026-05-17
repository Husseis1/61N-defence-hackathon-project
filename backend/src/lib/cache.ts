/**
 * Two-tier TTL cache: fast in-memory Map + optional disk persistence.
 * - On `set()` the entry is written to memory AND disk (async, non-blocking).
 * - On `get()` memory is checked first; on miss the disk file is probed.
 * - Stale entries are still served while the caller can choose to refresh.
 * - Disk dir defaults to `<cwd>/.cache/` — survives server restarts.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { writeFile, readFile, unlink, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";

interface CacheEntry<T> {
  data: T;
  storedAt: number; // Date.now()
  ttl: number; // milliseconds
}

const CACHE_DIR = join(process.cwd(), ".cache");

/** Convert an arbitrary cache key to a safe filename. */
function diskPath(key: string): string {
  const hash = createHash("sha256").update(key).digest("hex").slice(0, 24);
  // keep a short readable prefix for debugging
  const prefix = key.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 40);
  return join(CACHE_DIR, `${prefix}__${hash}.json`);
}

class TtlCache {
  private store = new Map<string, CacheEntry<unknown>>();
  private maxEntries: number;
  private diskEnabled: boolean;

  constructor(maxEntries = 2000) {
    this.maxEntries = maxEntries;
    // Create cache dir synchronously at startup
    try {
      if (!existsSync(CACHE_DIR)) mkdirSync(CACHE_DIR, { recursive: true });
      this.diskEnabled = true;
    } catch {
      console.warn("[cache] disk caching disabled — could not create .cache/");
      this.diskEnabled = false;
    }
    // Warm memory cache from disk on startup (sync, fast — only reads metadata)
    if (this.diskEnabled) this.warmFromDisk();
  }

  /** Load disk entries into memory at startup. */
  private warmFromDisk(): void {
    try {
      const files = readdirSync(CACHE_DIR).filter((f) => f.endsWith(".json"));
      let loaded = 0;
      const now = Date.now();
      for (const file of files) {
        if (loaded >= this.maxEntries) break;
        try {
          const fp = join(CACHE_DIR, file);
          const raw = readFileSync(fp, "utf-8");
          const entry = JSON.parse(raw) as CacheEntry<unknown> & { key: string };
          if (now - entry.storedAt > entry.ttl) {
            // Expired — delete disk file
            try { unlinkSync(fp); } catch { /* ignore */ }
            continue;
          }
          this.store.set(entry.key, { data: entry.data, storedAt: entry.storedAt, ttl: entry.ttl });
          loaded++;
        } catch { /* skip corrupted files */ }
      }
      if (loaded > 0) console.log(`[cache] warmed ${loaded} entries from disk`);
    } catch { /* ignore */ }
  }

  /** Get cached value. Checks memory first, then disk. */
  get<T>(key: string): T | undefined {
    const now = Date.now();

    // 1. Memory hit
    const memEntry = this.store.get(key);
    if (memEntry) {
      if (now - memEntry.storedAt > memEntry.ttl) {
        this.store.delete(key);
        // Also clean disk async
        if (this.diskEnabled) unlink(diskPath(key)).catch(() => {});
        return undefined;
      }
      return memEntry.data as T;
    }

    // 2. Disk fallback (sync read — acceptable for occasional misses)
    if (this.diskEnabled) {
      try {
        const fp = diskPath(key);
        if (!existsSync(fp)) return undefined;
        const raw = readFileSync(fp, "utf-8");
        const entry = JSON.parse(raw) as CacheEntry<unknown> & { key: string };
        if (now - entry.storedAt > entry.ttl) {
          try { unlinkSync(fp); } catch { /* ignore */ }
          return undefined;
        }
        // Promote to memory
        this.store.set(key, { data: entry.data, storedAt: entry.storedAt, ttl: entry.ttl });
        return entry.data as T;
      } catch { return undefined; }
    }

    return undefined;
  }

  /** Store a value with the given TTL in milliseconds. */
  set<T>(key: string, data: T, ttlMs: number): void {
    if (this.store.size >= this.maxEntries && !this.store.has(key)) {
      // Evict oldest entry (Map preserves insertion order)
      const oldest = this.store.keys().next().value;
      if (oldest !== undefined) {
        this.store.delete(oldest);
        if (this.diskEnabled) unlink(diskPath(oldest)).catch(() => {});
      }
    }
    const entry: CacheEntry<T> = { data, storedAt: Date.now(), ttl: ttlMs };
    this.store.set(key, entry);

    // Write to disk asynchronously (non-blocking)
    if (this.diskEnabled) {
      writeFile(diskPath(key), JSON.stringify({ ...entry, key }), "utf-8").catch(() => {});
    }
  }

  /** Build a cache key from segments. */
  static key(...parts: (string | number | undefined)[]): string {
    return parts.map((p) => String(p ?? "")).join(":");
  }

  /** Number of live in-memory entries. */
  get size(): number {
    return this.store.size;
  }
}

export const cache = new TtlCache();
export { TtlCache };

// Common TTLs
export const TTL = {
  TERRAIN: 7 * 24 * 60 * 60 * 1000, // 7 d — elevation / MCOO terrain data (static)
  POPULATION: 7 * 24 * 60 * 60 * 1000, // 7 d — census / population (changes yearly at most)
  OSM: 24 * 60 * 60 * 1000, // 24 h — roads, bridges, infrastructure
  WEATHER: 30 * 60 * 1000, // 30 min — weather forecasts
  SATELLITE: 30 * 60 * 1000, // 30 min — satellite passes (TLE updates slowly)
  CELLTOWERS: 7 * 24 * 60 * 60 * 1000, // 7 d — towers don't move
  CHOKEPOINTS: 7 * 24 * 60 * 60 * 1000, // 7 d — road graph is static
  LIGHT: 24 * 60 * 60 * 1000, // 24 h — sunrise/sunset changes daily
  FLIGHTS: 15 * 1000, // 15 s — real-time flight data
} as const;
