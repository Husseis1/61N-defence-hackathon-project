import type { Hono } from "hono";
import type { BBox, FlightState, FlightTrackPoint, FlightsResponse } from "@ipb/shared";
import { sourceTracker } from "../lib/sourceTracker.js";
import { parseBbox } from "../lib/bbox.js";
import { cache, TTL, TtlCache } from "../lib/cache.js";

const OPENSKY_API = "https://opensky-network.org/api/states/all";
const MAX_DAILY_CREDITS = 400;
const MAX_TRACK_POINTS = 10;

// Daily credit counter (resets at midnight UTC)
let creditsUsed = 0;
let creditResetDay = new Date().getUTCDate();

function checkAndIncrementCredits(): boolean {
  const today = new Date().getUTCDate();
  if (today !== creditResetDay) {
    creditsUsed = 0;
    creditResetDay = today;
  }
  if (creditsUsed >= MAX_DAILY_CREDITS) return false;
  creditsUsed++;
  return true;
}

function getCreditsRemaining(): number {
  const today = new Date().getUTCDate();
  if (today !== creditResetDay) return MAX_DAILY_CREDITS;
  return Math.max(0, MAX_DAILY_CREDITS - creditsUsed);
}

// In-memory track history keyed by icao24
const trackHistory = new Map<string, FlightTrackPoint[]>();

function updateTrackHistory(flights: FlightState[]): void {
  const now = new Date().toISOString();
  for (const f of flights) {
    if (!f.lon || !f.lat) continue;
    let track = trackHistory.get(f.icao24);
    if (!track) {
      track = [];
      trackHistory.set(f.icao24, track);
    }
    track.push({ lon: f.lon, lat: f.lat, timestamp: now });
    if (track.length > MAX_TRACK_POINTS) {
      track.splice(0, track.length - MAX_TRACK_POINTS);
    }
    f.track = [...track];
  }
  // Prune stale entries (not seen in last 10 minutes)
  const cutoff = Date.now() - 10 * 60 * 1000;
  for (const [icao, track] of trackHistory) {
    if (track.length === 0 || new Date(track[track.length - 1].timestamp).getTime() < cutoff) {
      trackHistory.delete(icao);
    }
  }
}

interface OpenSkyResponse {
  time: number;
  states: (string | number | boolean | null)[][] | null;
}

function parseOpenSkyStates(data: OpenSkyResponse): FlightState[] {
  if (!data.states) return [];
  return data.states
    .map((s): FlightState | null => {
      const lon = s[5] as number | null;
      const lat = s[6] as number | null;
      if (lon == null || lat == null) return null;
      return {
        icao24: s[0] as string,
        callsign: (s[1] as string)?.trim() || undefined,
        originCountry: s[2] as string,
        lon,
        lat,
        baroAltitude: (s[7] as number) ?? undefined,
        velocity: (s[9] as number) ?? undefined,
        trueTrack: (s[10] as number) ?? undefined,
        verticalRate: (s[11] as number) ?? undefined,
        onGround: (s[8] as boolean) ?? false,
        squawk: (s[14] as string) ?? undefined,
        category: (s[17] as number) ?? undefined,
      };
    })
    .filter((f): f is FlightState => f !== null);
}

export function registerFlightRoutes(app: Hono) {
  app.get("/api/flights", async (c) => {
    const bbox = parseBbox(c.req.query("bbox"));
    if (!bbox) {
      return c.json({ error: "bbox query param required (minLon,minLat,maxLon,maxLat)" }, 400);
    }

    try {
      // Check cache first
      const cacheKey = TtlCache.key("flights", c.req.query("bbox"));
      const cached = cache.get<FlightsResponse>(cacheKey);
      if (cached) {
        sourceTracker.mark("opensky", "available", `cached · ${cached.totalCount} aircraft`);
        return c.json(cached);
      }

      // Check credit budget
      const remaining = getCreditsRemaining();
      if (remaining <= 0) {
        sourceTracker.mark("opensky", "unavailable", "Daily credit limit reached (400/400)");
        return c.json({
          flights: [],
          totalCount: 0,
          creditsUsed,
          creditsRemaining: 0,
          source: "opensky-network",
          retrievedAt: new Date().toISOString(),
          warning: "Daily credit limit (400) reached. Flight tracking will resume tomorrow.",
        }, 200);
      }

      if (!checkAndIncrementCredits()) {
        return c.json({
          flights: [],
          totalCount: 0,
          creditsUsed,
          creditsRemaining: 0,
          source: "opensky-network",
          retrievedAt: new Date().toISOString(),
          warning: "Daily credit limit (400) reached.",
        }, 200);
      }

      const url = `${OPENSKY_API}?lamin=${bbox[1]}&lomin=${bbox[0]}&lamax=${bbox[3]}&lomax=${bbox[2]}`;
      const res = await fetch(url, {
        headers: { "User-Agent": "ipb-automation/0.1 (61N hackathon)" },
        signal: AbortSignal.timeout(15_000),
      });

      if (!res.ok) {
        throw new Error(`OpenSky HTTP ${res.status} ${res.statusText}`);
      }

      const data = (await res.json()) as OpenSkyResponse;
      const flights = parseOpenSkyStates(data);
      updateTrackHistory(flights);

      const response: FlightsResponse = {
        flights,
        totalCount: flights.length,
        creditsUsed,
        creditsRemaining: getCreditsRemaining(),
        source: "opensky-network",
        retrievedAt: new Date().toISOString(),
      };

      sourceTracker.mark(
        "opensky",
        flights.length > 0 ? "available" : "partial",
        `${flights.length} aircraft, ${getCreditsRemaining()} credits remaining`,
      );

      cache.set(cacheKey, response, TTL.FLIGHTS);
      return c.json(response);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      sourceTracker.mark("opensky", "unavailable", msg);
      return c.json({ error: msg }, 502);
    }
  });

  app.get("/api/flights/credits", (c) => {
    return c.json({
      creditsUsed,
      creditsRemaining: getCreditsRemaining(),
      maxDaily: MAX_DAILY_CREDITS,
    });
  });
}
