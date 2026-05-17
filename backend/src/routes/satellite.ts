import type { Hono } from "hono";
import type { SatellitePass, SatellitePosition, SatelliteAnalysis } from "@ipb/shared";
import { sourceTracker } from "../lib/sourceTracker.js";
import { parseBbox, bboxCenter } from "../lib/bbox.js";
import { cache, TTL, TtlCache } from "../lib/cache.js";

const N2YO_BASE = "https://api.n2yo.com/rest/v1/satellite";

/**
 * Operationally relevant satellites for IPB surveillance analysis.
 * These are publicly known — no classified NORAD IDs.
 *
 * Rate budget: N2YO allows 100 radio-pass + 1000 position calls/hr.
 * We query a curated set to stay well within limits.
 */
const TRACKED_SATELLITES: { id: number; name: string; category: string }[] = [
  // Reconnaissance / imaging
  { id: 25544, name: "ISS (ZARYA)", category: "Space Station" },
  { id: 49260, name: "Sentinel-2B", category: "Earth Resources" },
  { id: 43613, name: "Sentinel-3B", category: "Earth Resources" },
  { id: 33591, name: "NOAA 19", category: "Weather" },
  { id: 29499, name: "MetOp-A", category: "Weather" },
  { id: 44387, name: "COSMOS 2535", category: "Military" },
  { id: 47951, name: "COSMOS 2556", category: "Military" },
  { id: 39634, name: "COSMOS 2499", category: "Military" },
  { id: 40358, name: "COSMOS 2504", category: "Military" },
  { id: 28654, name: "LACROSSE 5", category: "Military" },
];

interface N2YORadioPassResponse {
  info: { satid: number; satname: string; transactionscount: number; passescount: number };
  passes?: {
    startAz: number;
    startAzCompass: string;
    startUTC: number;
    maxAz: number;
    maxAzCompass: string;
    maxEl: number;
    maxUTC: number;
    endAz: number;
    endAzCompass: string;
    endUTC: number;
  }[];
}

interface N2YOTleResponse {
  info: { satid: number; satname: string; transactionscount: number };
  tle: string;
}

function apiUrl(path: string): string {
  const key = process.env.API_KEY_N2YO;
  return `${N2YO_BASE}${path}&apiKey=${key}`;
}

async function fetchRadioPasses(
  satId: number,
  lat: number,
  lon: number,
  days: number,
  minElevation: number,
): Promise<N2YORadioPassResponse> {
  const url = apiUrl(`/radiopasses/${satId}/${lat}/${lon}/0/${days}/${minElevation}/`);
  const res = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "ipb-automation/0.1" },
  });
  if (!res.ok) throw new Error(`N2YO radiopasses HTTP ${res.status}`);
  return (await res.json()) as N2YORadioPassResponse;
}

async function fetchTle(satId: number): Promise<N2YOTleResponse> {
  const url = apiUrl(`/tle/${satId}`);
  const res = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "ipb-automation/0.1" },
  });
  if (!res.ok) throw new Error(`N2YO TLE HTTP ${res.status}`);
  return (await res.json()) as N2YOTleResponse;
}

function unixToIso(ts: number): string {
  return new Date(ts * 1000).toISOString();
}

export function registerSatelliteRoutes(app: Hono) {
  /**
   * GET /api/satellite/passes?bbox=...&days=3&minEl=10
   *
   * Returns predicted satellite passes over the AO center for the tracked set.
   * Also derives a short TLE-based ground track around now for each satellite
   * so the map can distinguish visited path from projected trajectory.
   */
  app.get("/api/satellite/passes", async (c) => {
    const apiKey = process.env.API_KEY_N2YO;
    if (!apiKey) {
      sourceTracker.mark("n2yo", "unavailable", "API_KEY_N2YO not configured");
      return c.json({ error: "N2YO API key not configured" }, 503);
    }

    const bbox = parseBbox(c.req.query("bbox"));
    const lat = Number(c.req.query("lat"));
    const lon = Number(c.req.query("lon"));
    let center: [number, number] | null = null;
    if (bbox) center = bboxCenter(bbox);
    else if (Number.isFinite(lat) && Number.isFinite(lon)) center = [lon, lat];
    if (!center) {
      return c.json({ error: "bbox or lat/lon required" }, 400);
    }

    const obsLat = center[1];
    const obsLon = center[0];
    const days = Math.max(1, Math.min(10, Number(c.req.query("days") ?? 3)));
    const minEl = Math.max(0, Math.min(90, Number(c.req.query("minEl") ?? 10)));

    const allPasses: SatellitePass[] = [];
    const allPositions: SatellitePosition[] = [];
    let successCount = 0;
    let errorCount = 0;

    // Check cache first
    const cacheKey = TtlCache.key("satellite", obsLat.toFixed(2), obsLon.toFixed(2), days, minEl);
    const cached = cache.get<SatelliteAnalysis>(cacheKey);
    if (cached) {
      sourceTracker.mark("n2yo", "available", `cached · ${cached.passes.length} passes`);
      return c.json(cached);
    }

    // Fetch all satellites in parallel batches of 3 to respect rate limits
    // while being much faster than sequential.
    const CONCURRENCY = 3;
    for (let i = 0; i < TRACKED_SATELLITES.length; i += CONCURRENCY) {
      const batch = TRACKED_SATELLITES.slice(i, i + CONCURRENCY);
      const results = await Promise.allSettled(
        batch.map(async (sat) => {
          const passData = await fetchRadioPasses(sat.id, obsLat, obsLon, days, minEl);
          let positions: SatellitePosition[] = [];
          try {
            const tleData = await fetchTle(sat.id);
            positions = buildGroundTrack(
              sat.id,
              tleData.info.satname || sat.name,
              tleData.tle,
              new Date(),
            );
          } catch {
            // Ground-track fetch is best-effort
          }
          return { sat, passData, positions };
        }),
      );

      for (const result of results) {
        if (result.status === "fulfilled") {
          const { sat, passData, positions } = result.value;
          if (passData.passes) {
            for (const p of passData.passes) {
              allPasses.push({
                satId: sat.id,
                satName: passData.info.satname || sat.name,
                startUTC: unixToIso(p.startUTC),
                maxUTC: unixToIso(p.maxUTC),
                endUTC: unixToIso(p.endUTC),
                maxElevation: p.maxEl,
                startAzimuth: p.startAz,
                startAzCompass: p.startAzCompass,
                maxAzimuth: p.maxAz,
                maxAzCompass: p.maxAzCompass,
                endAzimuth: p.endAz,
                endAzCompass: p.endAzCompass,
                duration: p.endUTC - p.startUTC,
                category: sat.category,
              });
            }
          }
          allPositions.push(...positions);
          successCount++;
        } else {
          console.warn(`[satellite] failed:`, result.reason);
          errorCount++;
        }
      }

      // Small delay between batches to avoid rate-limit
      if (i + CONCURRENCY < TRACKED_SATELLITES.length) {
        await new Promise((r) => setTimeout(r, 300));
      }
    }

    // Sort passes chronologically.
    allPasses.sort((a, b) => a.startUTC.localeCompare(b.startUTC));

    const statusMsg = `${allPasses.length} passes from ${successCount} sats (${errorCount} errors)`;
    sourceTracker.mark(
      "n2yo",
      errorCount === 0 ? "available" : successCount > 0 ? "partial" : "unavailable",
      statusMsg,
    );

    const result: SatelliteAnalysis = {
      passes: allPasses,
      positions: allPositions,
      observerLat: obsLat,
      observerLon: obsLon,
      retrievedAt: new Date().toISOString(),
    };
    cache.set(cacheKey, result, TTL.SATELLITE);
    return c.json(result);
  });

  /**
   * GET /api/satellite/above?lat=...&lon=...&radius=70&category=0
   *
   * Returns all satellites currently above the observer within search radius.
   * Useful for "what's overhead right now?" display.
   */
  app.get("/api/satellite/above", async (c) => {
    const apiKey = process.env.API_KEY_N2YO;
    if (!apiKey) {
      sourceTracker.mark("n2yo", "unavailable", "API_KEY_N2YO not configured");
      return c.json({ error: "N2YO API key not configured" }, 503);
    }

    const lat = Number(c.req.query("lat"));
    const lon = Number(c.req.query("lon"));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return c.json({ error: "lat/lon required" }, 400);
    }
    const radius = Math.max(0, Math.min(90, Number(c.req.query("radius") ?? 70)));
    const category = Number(c.req.query("category") ?? 0);

    try {
      const url = apiUrl(`/above/${lat}/${lon}/0/${radius}/${category}/`);
      const res = await fetch(url, {
        headers: { Accept: "application/json", "User-Agent": "ipb-automation/0.1" },
      });
      if (!res.ok) throw new Error(`N2YO above HTTP ${res.status}`);
      const data = await res.json();
      sourceTracker.mark("n2yo", "available", `${data.info?.satcount ?? 0} sats above`);
      return c.json(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      sourceTracker.mark("n2yo", "unavailable", msg);
      return c.json({ error: msg }, 502);
    }
  });
}

interface TleOrbit {
  epoch: Date;
  inclination: number;
  rightAscension: number;
  eccentricity: number;
  argumentOfPerigee: number;
  meanAnomaly: number;
  meanMotion: number;
}

function buildGroundTrack(
  satId: number,
  satName: string,
  tle: string,
  now: Date,
): SatellitePosition[] {
  const orbit = parseTle(tle);
  const positions: SatellitePosition[] = [];
  for (let offsetSec = -300; offsetSec <= 300; offsetSec++) {
    const timestamp = new Date(now.getTime() + offsetSec * 1000);
    const point = propagateKepler(orbit, timestamp);
    positions.push({
      satId,
      satName,
      lat: point.lat,
      lon: point.lon,
      alt: point.alt,
      timestamp: timestamp.toISOString(),
      phase: offsetSec < 0 ? "past" : offsetSec > 0 ? "future" : "current",
    });
  }
  return positions;
}

function parseTle(tle: string): TleOrbit {
  const [line1, line2] = tle.split(/\r?\n/);
  if (!line1 || !line2) throw new Error("invalid TLE");

  return {
    epoch: tleEpochToDate(line1.slice(18, 32).trim()),
    inclination: degreesToRadians(Number(line2.slice(8, 16))),
    rightAscension: degreesToRadians(Number(line2.slice(17, 25))),
    eccentricity: Number(`0.${line2.slice(26, 33).trim()}`),
    argumentOfPerigee: degreesToRadians(Number(line2.slice(34, 42))),
    meanAnomaly: degreesToRadians(Number(line2.slice(43, 51))),
    meanMotion: Number(line2.slice(52, 63)),
  };
}

function tleEpochToDate(epoch: string): Date {
  const year = Number(epoch.slice(0, 2));
  const fullYear = year >= 57 ? 1900 + year : 2000 + year;
  const dayOfYear = Number(epoch.slice(2));
  const jan1 = Date.UTC(fullYear, 0, 1);
  return new Date(jan1 + (dayOfYear - 1) * 86_400_000);
}

function propagateKepler(
  orbit: TleOrbit,
  at: Date,
): { lat: number; lon: number; alt: number } {
  const mu = 398_600.4418; // km^3 / s^2
  const earthRadiusKm = 6378.137;
  const meanMotionRadSec = (orbit.meanMotion * 2 * Math.PI) / 86_400;
  const semiMajorAxis = (mu / meanMotionRadSec ** 2) ** (1 / 3);
  const elapsedSec = (at.getTime() - orbit.epoch.getTime()) / 1000;
  const meanAnomaly = normalizeRadians(orbit.meanAnomaly + meanMotionRadSec * elapsedSec);
  const eccentricAnomaly = solveKepler(meanAnomaly, orbit.eccentricity);
  const trueAnomaly =
    2 *
    Math.atan2(
      Math.sqrt(1 + orbit.eccentricity) * Math.sin(eccentricAnomaly / 2),
      Math.sqrt(1 - orbit.eccentricity) * Math.cos(eccentricAnomaly / 2),
    );
  const radius = semiMajorAxis * (1 - orbit.eccentricity * Math.cos(eccentricAnomaly));

  const orbitalX = radius * Math.cos(trueAnomaly);
  const orbitalY = radius * Math.sin(trueAnomaly);
  const cosO = Math.cos(orbit.rightAscension);
  const sinO = Math.sin(orbit.rightAscension);
  const cosI = Math.cos(orbit.inclination);
  const sinI = Math.sin(orbit.inclination);
  const cosW = Math.cos(orbit.argumentOfPerigee);
  const sinW = Math.sin(orbit.argumentOfPerigee);

  const eciX =
    (cosO * cosW - sinO * sinW * cosI) * orbitalX +
    (-cosO * sinW - sinO * cosW * cosI) * orbitalY;
  const eciY =
    (sinO * cosW + cosO * sinW * cosI) * orbitalX +
    (-sinO * sinW + cosO * cosW * cosI) * orbitalY;
  const eciZ = sinW * sinI * orbitalX + cosW * sinI * orbitalY;

  const gmst = greenwichMeanSiderealTime(at);
  const ecfX = Math.cos(gmst) * eciX + Math.sin(gmst) * eciY;
  const ecfY = -Math.sin(gmst) * eciX + Math.cos(gmst) * eciY;
  const lon = Math.atan2(ecfY, ecfX);
  const lat = Math.atan2(eciZ, Math.sqrt(ecfX ** 2 + ecfY ** 2));
  const alt = Math.sqrt(ecfX ** 2 + ecfY ** 2 + eciZ ** 2) - earthRadiusKm;

  return {
    lat: radiansToDegrees(lat),
    lon: radiansToDegrees(lon),
    alt: Math.round(alt * 100) / 100,
  };
}

function solveKepler(meanAnomaly: number, eccentricity: number): number {
  let eccentricAnomaly = meanAnomaly;
  for (let i = 0; i < 8; i++) {
    eccentricAnomaly -=
      (eccentricAnomaly - eccentricity * Math.sin(eccentricAnomaly) - meanAnomaly) /
      (1 - eccentricity * Math.cos(eccentricAnomaly));
  }
  return eccentricAnomaly;
}

function greenwichMeanSiderealTime(at: Date): number {
  const julianDate = at.getTime() / 86_400_000 + 2_440_587.5;
  const t = (julianDate - 2_451_545.0) / 36_525;
  const degrees =
    280.46061837 +
    360.98564736629 * (julianDate - 2_451_545.0) +
    0.000387933 * t ** 2 -
    t ** 3 / 38_710_000;
  return normalizeRadians(degreesToRadians(degrees));
}

function normalizeRadians(value: number): number {
  return ((value % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
}

function degreesToRadians(value: number): number {
  return (value * Math.PI) / 180;
}

function radiansToDegrees(value: number): number {
  return (value * 180) / Math.PI;
}
