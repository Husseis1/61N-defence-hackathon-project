/**
 * Shared Overpass API client with:
 * - 3 fallback endpoints
 * - Global concurrency limiter (max 2 concurrent requests)
 * - Automatic 429/5xx retry with endpoint rotation
 * - Timeout per request
 *
 * All backend routes should use `overpassQuery()` instead of calling Overpass directly.
 */

const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
];

// ── Concurrency limiter ──────────────────────────────────────────
// Public Overpass APIs allow ~2 concurrent slots per IP.
const MAX_CONCURRENT = 2;
let running = 0;
const queue: Array<{ resolve: () => void }> = [];

function acquireSlot(): Promise<void> {
  if (running < MAX_CONCURRENT) {
    running++;
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    queue.push({ resolve });
  });
}

function releaseSlot(): void {
  running--;
  const next = queue.shift();
  if (next) {
    running++;
    next.resolve();
  }
}

// ── Public API ───────────────────────────────────────────────────

export interface OverpassResponse {
  elements: OverpassElement[];
}

export interface OverpassElement {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  tags?: Record<string, string>;
  center?: { lat: number; lon: number };
  geometry?: { lat: number; lon: number }[];
  members?: { type: string; ref: number; role: string; lat?: number; lon?: number; geometry?: { lat: number; lon: number }[] }[];
}

/**
 * Execute an Overpass QL query with concurrency limiting and endpoint fallback.
 * @param query  The Overpass QL query string
 * @param timeoutMs  AbortSignal timeout per single endpoint attempt (default 60s)
 * @returns Parsed Overpass JSON response
 */
export async function overpassQuery(
  query: string,
  timeoutMs = 60_000,
): Promise<OverpassResponse> {
  await acquireSlot();
  try {
    return await _fetchWithFallback(query, timeoutMs);
  } finally {
    releaseSlot();
  }
}

async function _fetchWithFallback(
  query: string,
  timeoutMs: number,
): Promise<OverpassResponse> {
  let lastErr: Error | null = null;

  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
          "User-Agent": "ipb-automation/0.1 (61N hackathon)",
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (res.status === 429) {
        // Rate limited — wait 2s and retry same endpoint once
        await new Promise((r) => setTimeout(r, 2000));
        const retry = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
            "User-Agent": "ipb-automation/0.1 (61N hackathon)",
          },
          body: `data=${encodeURIComponent(query)}`,
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (retry.ok) return (await retry.json()) as OverpassResponse;
        lastErr = new Error(`Overpass HTTP ${retry.status} (after 429 retry) from ${endpoint}`);
        continue;
      }

      if (res.status === 502 || res.status === 504) {
        lastErr = new Error(`Overpass HTTP ${res.status} from ${endpoint}`);
        continue;
      }

      if (!res.ok) throw new Error(`Overpass HTTP ${res.status}`);
      return (await res.json()) as OverpassResponse;
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
    }
  }

  throw lastErr ?? new Error("Overpass fetch failed (all endpoints exhausted)");
}
