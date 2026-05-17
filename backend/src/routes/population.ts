import type { Hono } from "hono";
import type { BBox, PopulatedPlace, PopulationAnalysis } from "@ipb/shared";
import { sourceTracker } from "../lib/sourceTracker.js";
import { parseBbox } from "../lib/bbox.js";
import { cache, TTL, TtlCache } from "../lib/cache.js";
import { fetchStatFiPopulation, isFinlandBbox } from "../lib/statfi.js";

const OVERPASS_URL = "https://overpass-api.de/api/interpreter";

/** Default population estimates by place type when OSM tags are missing. */
const DEFAULT_POP: Record<string, number> = {
  city: 80_000,
  town: 8_000,
  suburb: 5_000,
  neighbourhood: 2_000,
  village: 800,
  hamlet: 80,
  isolated_dwelling: 10,
};

/** Fetch populated places from OSM via Overpass. */
async function fetchPopulatedPlaces(bbox: BBox): Promise<PopulatedPlace[]> {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  const query = `
[out:json][timeout:30];
(
  node["place"~"^(city|town|village|hamlet|suburb|neighbourhood)$"](${minLat},${minLon},${maxLat},${maxLon});
  way["place"~"^(city|town|village|hamlet|suburb|neighbourhood)$"](${minLat},${minLon},${maxLat},${maxLon});
  relation["place"~"^(city|town|village|hamlet|suburb|neighbourhood)$"](${minLat},${minLon},${maxLat},${maxLon});
);
out center;`;

  const res = await fetch(OVERPASS_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
      "User-Agent": "ipb-automation/0.1",
    },
    body: `data=${encodeURIComponent(query)}`,
    signal: AbortSignal.timeout(35_000),
  });
  if (!res.ok) throw new Error(`Overpass HTTP ${res.status}`);

  const data = (await res.json()) as { elements: any[] };
  const places: PopulatedPlace[] = [];

  for (const el of data.elements) {
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (lat == null || lon == null) continue;

    const tags = el.tags ?? {};
    const placeType: string = tags.place ?? "village";
    const rawPop = parseInt(tags.population, 10);
    const population =
      Number.isFinite(rawPop) && rawPop > 0
        ? rawPop
        : DEFAULT_POP[placeType] ?? 200;

    places.push({
      name: tags.name ?? tags["name:en"] ?? "Unknown",
      lat,
      lon,
      population,
      placeType,
    });
  }
  return places;
}

/** Best-effort WorldPop total population for the bbox. Returns null on any failure. */
async function fetchWorldPopTotal(bbox: BBox): Promise<number | null> {
  try {
    const [minLon, minLat, maxLon, maxLat] = bbox;
    const geojson = JSON.stringify({
      type: "Polygon",
      coordinates: [[
        [minLon, minLat],
        [maxLon, minLat],
        [maxLon, maxLat],
        [minLon, maxLat],
        [minLon, minLat],
      ]],
    });

    const url = new URL("https://api.worldpop.org/v1/services/stats");
    url.searchParams.set("dataset", "wpgppop");
    url.searchParams.set("year", "2020");
    url.searchParams.set("geojson", geojson);

    const submitRes = await fetch(url.toString(), {
      signal: AbortSignal.timeout(10_000),
    });
    if (!submitRes.ok) return null;
    const submitData = (await submitRes.json()) as any;

    // If the API returns immediately with data
    if (submitData.status === "finished" && submitData.data?.total_population != null) {
      return submitData.data.total_population;
    }

    // If it returns a task ID, poll a few times
    const taskId = submitData.taskid;
    if (!taskId) return null;

    for (let i = 0; i < 4; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      const pollRes = await fetch(
        `https://api.worldpop.org/v1/tasks/${taskId}`,
        { signal: AbortSignal.timeout(5000) },
      );
      if (!pollRes.ok) continue;
      const pollData = (await pollRes.json()) as any;
      if (pollData.status === "finished" && pollData.data?.total_population != null) {
        return pollData.data.total_population;
      }
      if (pollData.status === "error") return null;
    }
    return null;
  } catch {
    return null;
  }
}

/** Approximate area of a bbox in km². */
function bboxAreaKm2(bbox: BBox): number {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  const latMid = (minLat + maxLat) / 2;
  const lonKm = (maxLon - minLon) * 111.32 * Math.cos((latMid * Math.PI) / 180);
  const latKm = (maxLat - minLat) * 110.574;
  return lonKm * latKm;
}

export function registerPopulationRoutes(app: Hono) {
  app.get("/api/population", async (c) => {
    const bbox = parseBbox(c.req.query("bbox"));
    if (!bbox) {
      return c.json({ error: "bbox query param required (minLon,minLat,maxLon,maxLat)" }, 400);
    }

    try {
      const cacheKey = TtlCache.key("pop", c.req.query("bbox"));
      const cached = cache.get<PopulationAnalysis>(cacheKey);
      if (cached) {
        sourceTracker.mark("worldpop", "available", `cached · ${cached.places.length} places`);
        return c.json(cached);
      }

      // For Finland, try StatFi first for authoritative municipality-level data
      if (isFinlandBbox(bbox)) {
        try {
          const statfi = await fetchStatFiPopulation(bbox);
          if (statfi && statfi.municipalities.length > 0) {
            // Also fetch OSM places for settlement locations
            const places = await fetchPopulatedPlaces(bbox).catch(() => [] as PopulatedPlace[]);
            const areaKm2 = bboxAreaKm2(bbox);

            sourceTracker.mark(
              "stat-fi",
              "available",
              `${statfi.municipalities.length} municipalities · pop ${statfi.totalPopulation.toLocaleString()}`,
            );

            const analysis: PopulationAnalysis = {
              places: places.length > 0 ? places : statfi.municipalities.map((m) => ({
                name: m.name,
                lat: m.lat,
                lon: m.lon,
                population: m.population,
                placeType: "municipality",
              })),
              totalPopulation: statfi.totalPopulation,
              areaKm2: Math.round(areaKm2),
              avgDensityPerKm2: areaKm2 > 0 ? Math.round(statfi.totalPopulation / areaKm2) : 0,
              worldpopTotal: undefined,
              demographics: {
                municipalities: statfi.municipalities,
                ageGroups: statfi.ageGroups,
                genderSplit: statfi.genderSplit,
              },
              source: "stat-fi+osm",
              retrievedAt: new Date().toISOString(),
            };
            cache.set(cacheKey, analysis, TTL.POPULATION);
            return c.json(analysis);
          }
        } catch (statErr) {
          console.warn("[population] StatFi failed, falling back:", statErr instanceof Error ? statErr.message : statErr);
          sourceTracker.mark("stat-fi", "unavailable", statErr instanceof Error ? statErr.message : String(statErr));
        }
      }

      // Run OSM and WorldPop in parallel; handle partial failures gracefully.
      const [placesResult, wpResult] = await Promise.allSettled([
        fetchPopulatedPlaces(bbox),
        fetchWorldPopTotal(bbox),
      ]);

      const places = placesResult.status === "fulfilled" ? placesResult.value : [];
      const worldpopTotal = wpResult.status === "fulfilled" ? wpResult.value : null;

      // If both sources failed, return the Overpass error.
      if (places.length === 0 && worldpopTotal == null) {
        const msg =
          placesResult.status === "rejected"
            ? placesResult.reason instanceof Error
              ? placesResult.reason.message
              : String(placesResult.reason)
            : "No population data available";
        sourceTracker.mark("worldpop", "unavailable", msg);
        return c.json({ error: msg }, 502);
      }

      const totalPopulation = places.reduce((sum, p) => sum + p.population, 0);
      const areaKm2 = bboxAreaKm2(bbox);

      sourceTracker.mark(
        "worldpop",
        worldpopTotal != null ? "available" : "partial",
        worldpopTotal != null
          ? `WorldPop: ${Math.round(worldpopTotal).toLocaleString()} · ${places.length} OSM places`
          : `${places.length} OSM places (WorldPop timeout)`,
      );

      const analysis: PopulationAnalysis = {
        places,
        totalPopulation,
        areaKm2: Math.round(areaKm2),
        avgDensityPerKm2: areaKm2 > 0 ? Math.round(totalPopulation / areaKm2) : 0,
        worldpopTotal: worldpopTotal ?? undefined,
        source: worldpopTotal != null ? "worldpop+osm" : "osm-populated-places",
        retrievedAt: new Date().toISOString(),
      };
      cache.set(cacheKey, analysis, TTL.POPULATION);
      return c.json(analysis);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      sourceTracker.mark("worldpop", "unavailable", msg);
      return c.json({ error: msg }, 502);
    }
  });
}
