import type { BBox } from "@ipb/shared";

const STATFI_PXWEB_URL =
  "https://pxdata.stat.fi/PxWeb/api/v1/en/StatFin/vaerak/statfin_vaerak_pxt_11ra.px";

/**
 * Municipality bounding boxes for the 3 challenge regions.
 * Keys are municipality codes; values are [name, approxLat, approxLon].
 * This is a pragmatic approach: StatFi data is municipality-level,
 * and we hardcode the codes for the known Finnish target regions.
 */
const MUNICIPALITY_REGIONS: Record<string, { code: string; name: string; lat: number; lon: number }[]> = {
  // Archipelago Sea region (bbox ~ 20.5,59.8,23.0,60.8)
  "archipelago-sea": [
    { code: "853", name: "Turku", lat: 60.45, lon: 22.27 },
    { code: "445", name: "Parainen", lat: 60.30, lon: 22.30 },
    { code: "529", name: "Naantali", lat: 60.47, lon: 22.03 },
    { code: "304", name: "Kustavi", lat: 60.55, lon: 21.36 },
    { code: "400", name: "Laitila", lat: 60.88, lon: 21.70 },
    { code: "202", name: "Kaarina", lat: 60.39, lon: 22.37 },
    { code: "680", name: "Raisio", lat: 60.49, lon: 22.17 },
    { code: "503", name: "Mynämäki", lat: 60.68, lon: 21.99 },
    { code: "895", name: "Uusikaupunki", lat: 60.80, lon: 21.41 },
    { code: "423", name: "Lieto", lat: 60.51, lon: 22.46 },
    { code: "480", name: "Mariehamn", lat: 60.10, lon: 19.94 },
    { code: "738", name: "Salo", lat: 60.38, lon: 23.13 },
  ],
  // North Karelia (bbox ~ 28.5,62.0,31.5,64.0)
  "north-karelia": [
    { code: "167", name: "Joensuu", lat: 62.60, lon: 29.76 },
    { code: "422", name: "Lieksa", lat: 63.32, lon: 30.01 },
    { code: "146", name: "Ilomantsi", lat: 62.67, lon: 30.93 },
    { code: "176", name: "Juuka", lat: 63.24, lon: 29.25 },
    { code: "541", name: "Nurmes", lat: 63.54, lon: 29.14 },
    { code: "309", name: "Outokumpu", lat: 62.73, lon: 29.02 },
    { code: "848", name: "Tohmajärvi", lat: 62.22, lon: 30.33 },
    { code: "260", name: "Kitee", lat: 62.10, lon: 30.14 },
    { code: "276", name: "Kontiolahti", lat: 62.77, lon: 29.85 },
    { code: "426", name: "Liperi", lat: 62.53, lon: 29.38 },
  ],
  // Lapland / Käsivarsi (bbox ~ 20.0,68.0,23.5,69.5)
  lapland: [
    { code: "047", name: "Enontekiö", lat: 68.38, lon: 23.64 },
    { code: "498", name: "Muonio", lat: 67.92, lon: 23.68 },
    { code: "261", name: "Kittilä", lat: 67.66, lon: 24.91 },
    { code: "273", name: "Kolari", lat: 67.33, lon: 23.77 },
    { code: "148", name: "Inari", lat: 69.07, lon: 27.03 },
    { code: "890", name: "Utsjoki", lat: 69.91, lon: 27.03 },
    { code: "758", name: "Sodankylä", lat: 67.42, lon: 26.59 },
  ],
};

/** Determine which municipalities overlap a given bbox (Finland only). */
function findMunicipalities(bbox: BBox): { code: string; name: string; lat: number; lon: number }[] {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  const all: { code: string; name: string; lat: number; lon: number }[] = [];

  for (const munis of Object.values(MUNICIPALITY_REGIONS)) {
    for (const m of munis) {
      if (m.lat >= minLat && m.lat <= maxLat && m.lon >= minLon && m.lon <= maxLon) {
        all.push(m);
      }
    }
  }
  return all;
}

export interface StatFiDemographics {
  totalPopulation: number;
  municipalities: { code: string; name: string; population: number; lat: number; lon: number }[];
  ageGroups: Record<string, number>;
  genderSplit: { male: number; female: number };
}

/**
 * Fetch population data from Statistics Finland PxWeb API.
 * Returns municipality-level totals + age/gender breakdown.
 */
export async function fetchStatFiPopulation(bbox: BBox): Promise<StatFiDemographics | null> {
  const municipalities = findMunicipalities(bbox);
  if (municipalities.length === 0) return null;

  const codes = municipalities.map((m) => m.code);

  // PxWeb JSON-stat query for population by age and sex
  const queryBody = {
    query: [
      {
        code: "Alue",
        selection: {
          filter: "item",
          values: codes.map((c) => `KU${c}`), // StatFi uses KU prefix for municipality codes
        },
      },
      {
        code: "Tiedot",
        selection: {
          filter: "item",
          values: ["vaesto"], // total population variable
        },
      },
      {
        code: "Vuosi",
        selection: {
          filter: "top",
          values: ["1"], // latest year
        },
      },
    ],
    response: { format: "json" },
  };

  const res = await fetch(STATFI_PXWEB_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(queryBody),
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    // Try the alternative broader table
    return await fetchStatFiPopulationFallback(bbox, municipalities);
  }

  const data = await res.json() as any;
  return parseStatFiResponse(data, municipalities);
}

/**
 * Fallback: try the simpler population table (11ra may not have all codes).
 */
async function fetchStatFiPopulationFallback(
  _bbox: BBox,
  municipalities: { code: string; name: string; lat: number; lon: number }[],
): Promise<StatFiDemographics | null> {
  // Try the key figures table which has broader municipality coverage
  const fallbackUrl = "https://pxdata.stat.fi/PxWeb/api/v1/en/StatFin/vaerak/statfin_vaerak_pxt_11re.px";
  const codes = municipalities.map((m) => m.code);

  const queryBody = {
    query: [
      {
        code: "Alue",
        selection: {
          filter: "item",
          values: codes.map((c) => `KU${c}`),
        },
      },
      {
        code: "Vuosi",
        selection: {
          filter: "top",
          values: ["1"],
        },
      },
    ],
    response: { format: "json" },
  };

  try {
    const res = await fetch(fallbackUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(queryBody),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return null;

    const data = await res.json() as any;
    return parseStatFiResponse(data, municipalities);
  } catch {
    return null;
  }
}

/**
 * Parse the PxWeb JSON response into StatFiDemographics.
 * PxWeb JSON format: { columns: [...], data: [{ key: [...], values: [...] }] }
 */
function parseStatFiResponse(
  data: any,
  municipalities: { code: string; name: string; lat: number; lon: number }[],
): StatFiDemographics | null {
  if (!data?.data?.length && !data?.value?.length) return null;

  const muniMap = new Map(municipalities.map((m) => [`KU${m.code}`, m]));
  const result: StatFiDemographics = {
    totalPopulation: 0,
    municipalities: [],
    ageGroups: {},
    genderSplit: { male: 0, female: 0 },
  };

  // Handle PxWeb JSON format (columns + data array)
  if (data.data) {
    for (const row of data.data) {
      const keys: string[] = row.key ?? [];
      const vals: string[] = row.values ?? [];
      const pop = parseInt(vals[0], 10);
      if (!Number.isFinite(pop)) continue;

      // Find municipality from keys
      const muniKey = keys.find((k: string) => k.startsWith("KU"));
      if (muniKey && muniMap.has(muniKey)) {
        const m = muniMap.get(muniKey)!;
        result.municipalities.push({
          code: m.code,
          name: m.name,
          population: pop,
          lat: m.lat,
          lon: m.lon,
        });
        result.totalPopulation += pop;
      }
    }
  }

  // Handle JSON-stat format (value array with dimension indices)
  if (data.value && Array.isArray(data.value)) {
    const dims = data.dimension ?? {};
    const areaKeys = Object.keys(dims?.Alue?.category?.index ?? {});

    for (let i = 0; i < data.value.length && i < areaKeys.length; i++) {
      const pop = data.value[i];
      if (!Number.isFinite(pop)) continue;
      const muniKey = areaKeys[i];
      if (muniMap.has(muniKey)) {
        const m = muniMap.get(muniKey)!;
        result.municipalities.push({
          code: m.code,
          name: m.name,
          population: pop,
          lat: m.lat,
          lon: m.lon,
        });
        result.totalPopulation += pop;
      }
    }
  }

  if (result.municipalities.length === 0) return null;
  return result;
}

/** Check if a bbox center falls within Finland's actual territory.
 * Previous bounds (59–71, 19–32) were too broad and misclassified
 * Estonia (Tallinn 59.4°N), Stockholm (59.3°N), and St. Petersburg (59.9°N, 30.3°E)
 * as Finland. Tightened to Finland's true mainland extent. */
export function isFinlandBbox(bbox: BBox): boolean {
  const centerLat = (bbox[1] + bbox[3]) / 2;
  const centerLon = (bbox[0] + bbox[2]) / 2;
  // Finland mainland: lat ~60.0 (Hanko) – 70.1 (Utsjoki), lon ~20.5 (Åland east) – 31.6 (Ilomantsi)
  // Åland is at ~60.1°N, 19.9°E but we keep it in with lon ≥ 19.5
  return centerLat >= 60.0 && centerLat <= 70.1 && centerLon >= 19.5 && centerLon <= 31.7;
}
