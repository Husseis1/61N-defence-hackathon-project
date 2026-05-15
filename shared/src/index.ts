// Shared types for the IPB Automation tool.
// Kept framework-agnostic so both frontend and backend can import.

import type { Feature, Polygon, Point } from "geojson";

/** A user-defined Area of Operations. */
export interface AreaOfOperations {
  id: string;
  name: string;
  polygon: Feature<Polygon>;
  /** AOI buffer distance in kilometers around the AO. */
  aoiBufferKm: number;
  createdAt: string;
}

/** Bounding box: [minLon, minLat, maxLon, maxLat]. */
export type BBox = [number, number, number, number];

/** Predefined Finland target regions for the 61N challenge. */
export type TargetRegion = "archipelago-sea" | "north-karelia" | "lapland";

export interface RegionPreset {
  id: TargetRegion;
  name: string;
  description: string;
  center: [number, number]; // [lon, lat]
  zoom: number;
  bbox: BBox;
}

export const REGION_PRESETS: Record<TargetRegion, RegionPreset> = {
  "archipelago-sea": {
    id: "archipelago-sea",
    name: "Archipelago Sea",
    description: "Littoral environment, island chains, maritime chokepoints",
    center: [21.8, 60.2],
    zoom: 8,
    bbox: [20.5, 59.8, 23.0, 60.8],
  },
  "north-karelia": {
    id: "north-karelia",
    name: "North Karelia",
    description: "Forested terrain, limited road network, river crossings",
    center: [29.8, 62.9],
    zoom: 7,
    bbox: [28.5, 62.0, 31.5, 64.0],
  },
  lapland: {
    id: "lapland",
    name: "Lapland (Käsivarsi)",
    description: "Sub-arctic, sparse infrastructure, extreme terrain",
    center: [21.5, 68.7],
    zoom: 7,
    bbox: [20.0, 68.0, 23.5, 69.5],
  },
};

// ---------- Data source status ----------

export type SourceStatus = "available" | "partial" | "unavailable" | "fallback";

export interface DataSourceStatus {
  id: string;
  name: string;
  category:
    | "terrain"
    | "weather"
    | "infrastructure"
    | "demographics"
    | "maritime"
    | "satellite"
    | "telecom"
    | "basemap";
  status: SourceStatus;
  lastUpdated?: string;
  message?: string;
  fallbackUsed?: string;
}

// ---------- Weather effects ----------

export type OperationalSeverity = "none" | "low" | "medium" | "high" | "critical";

export interface WeatherForecastPoint {
  time: string; // ISO timestamp
  temperatureC: number;
  windSpeedMs: number;
  windGustMs?: number;
  windDirectionDeg?: number;
  precipitationMm: number;
  visibilityKm?: number;
  cloudCoverPct?: number;
  humidityPct?: number;
}

export interface WeatherImpactFlag {
  time: string;
  factor: "wind" | "visibility" | "precipitation" | "temperature" | "cloud";
  value: number;
  unit: string;
  severity: OperationalSeverity;
  impact: string; // human-readable impact description
}

export interface WeatherAnalysis {
  forecast: WeatherForecastPoint[];
  impacts: WeatherImpactFlag[];
  source: string;
  retrievedAt: string;
}

// ---------- Infrastructure / OSM features ----------

export interface OsmFeatureCollection {
  type: "FeatureCollection";
  features: Feature[];
  meta: {
    bbox: BBox;
    retrievedAt: string;
    elementCount: number;
  };
}

// ---------- AIS Maritime ----------

export interface AisVessel {
  mmsi: number;
  shipName?: string;
  shipType?: number;
  position: Feature<Point>;
  speedKnots?: number;
  courseDeg?: number;
  headingDeg?: number;
  navStatus?: number;
  timestamp: string;
}

// ---------- API response envelope ----------

export interface ApiResponse<T> {
  data: T | null;
  source: DataSourceStatus;
  error?: string;
}

// ---------- Light & illumination ----------

export interface LightTableEntry {
  date: string; // ISO date
  sunrise: string;
  sunset: string;
  beginCivilTwilight: string; // BMCT
  endCivilTwilight: string; // EECT
  moonPhase: number; // 0-1
  moonIllumination: number; // 0-1
}

// ---------- Satellite overpass ----------

/** A single satellite pass over an observer/AO. */
export interface SatellitePass {
  satId: number;
  satName: string;
  /** Start of pass — ISO timestamp */
  startUTC: string;
  /** Max-elevation moment — ISO timestamp */
  maxUTC: string;
  /** End of pass — ISO timestamp */
  endUTC: string;
  /** Max elevation during this pass (degrees above horizon) */
  maxElevation: number;
  startAzimuth: number;
  startAzCompass: string;
  maxAzimuth: number;
  maxAzCompass: string;
  endAzimuth: number;
  endAzCompass: string;
  /** Duration in seconds */
  duration: number;
  /** Category label for display (e.g. "Military", "Earth Resources") */
  category: string;
}

/** Ground-track position for map display. */
export interface SatellitePosition {
  satId: number;
  satName: string;
  lat: number;
  lon: number;
  alt: number;
  timestamp: string;
}

/** Full satellite analysis result from the backend. */
export interface SatelliteAnalysis {
  passes: SatellitePass[];
  positions: SatellitePosition[];
  observerLat: number;
  observerLon: number;
  retrievedAt: string;
}

// ---------- Population density ----------

/** A populated place with population data (OSM + estimates). */
export interface PopulatedPlace {
  name: string;
  lat: number;
  lon: number;
  population: number;
  placeType: string;
}

/** Population density analysis for a bounding box. */
export interface PopulationAnalysis {
  places: PopulatedPlace[];
  totalPopulation: number;
  areaKm2: number;
  avgDensityPerKm2: number;
  worldpopTotal?: number;
  source: string;
  retrievedAt: string;
}
